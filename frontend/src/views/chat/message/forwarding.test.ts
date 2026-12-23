import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel, type Message } from "@/discord/types";
import { sendMessage as echoMessage } from "@/platform/mock/discord";
import { on } from "@/platform/mock/emitter";
import { ME } from "@/platform/mock/fixtures/users";
import { mockState } from "@/platform/mock/state";
import { emit, getChannel, getChannelMessages, getMessages, getSelectedChannelId } from "@/stores";
import { retrySend, sendMessage } from "@/stores/actions/messages";
import { Permissions } from "@/utils/permissions";
import { parseCheckpointCard } from "@/views/checkpoint/card";
import { planCheckpointShare, sendNote } from "@/views/checkpoint/messages";
import { planThemeShare } from "@/views/settings/themeShare";
import { sendCardShare } from "./cardDelivery";
import { MessageFlags, snapshotMessage } from "../constants";
import { messageStickers } from "@/utils/stickers";
import { mediaForward } from "../accessories/gallery";
import { planForwards, sendForwards } from "./forwardBatch";
import { canForward, forwardDestinations, forwardIssue, forwardMessage, searchDestinations } from "./forwarding";

const transport = vi.hoisted(() => vi.fn<typeof echoMessage>());
const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({
  DiscordService: { sendMessage: transport, request },
  AppService: { setLocation: vi.fn(), notify: vi.fn(), setBadge: vi.fn() },
  proxied: (url: string) => url,
}));

const author = { id: "10", username: "nova", global_name: "Avery", discriminator: "0", avatar: null };
const source: Channel = { id: "101", name: "general", type: ChannelType.GUILD_TEXT, guild_id: "100" };
const dm: Channel = { id: "200", type: ChannelType.DM, recipients: [author] };
const reference = { type: 1, channel_id: source.id, message_id: "500", guild_id: source.guild_id } as const;
const message: Message = {
  id: "500", type: 0, author, channel_id: source.id, content: "", timestamp: "2026-04-04T00:00:00.000Z",
  attachments: [{ id: "3", filename: "photo.png", size: 15, url: "data:,", proxy_url: "data:," }],
  edited_timestamp: null, tts: false, pinned: false, mentions: [], mention_roles: [], mention_everyone: false, embeds: [],
};

beforeEach(() => {
  vi.useFakeTimers();
  transport.mockReset().mockImplementation(echoMessage);
  request.mockReset();
  const deny = (permission: bigint) => [{ id: "100", type: 0, allow: "0", deny: String(permission) }];
  emit("READY", {
    user: ME, users: [author],
    guilds: [{ id: "100", name: "The Lounge", roles: [{ id: "100", permissions: String(
      Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY | Permissions.SEND_MESSAGES | Permissions.SEND_MESSAGES_IN_THREADS,
    ) }], channels: [
      source,
      { id: "102", name: "hidden", type: 0, permission_overwrites: deny(Permissions.VIEW_CHANNEL) },
      { id: "103", name: "read-only", type: 5, permission_overwrites: deny(Permissions.SEND_MESSAGES) },
      { id: "104", name: "forum", type: 15 }, { id: "105", name: "voice", type: 2 }, { id: "106", name: "category", type: 4 },
    ], threads: [
      { id: "107", parent_id: "101", name: "active", type: 11 },
      { id: "108", parent_id: "101", name: "locked", type: 11, thread_metadata: { locked: true } },
      { id: "109", parent_id: "101", name: "archived", type: 11, thread_metadata: { archived: true } },
    ] }],
    private_channels: [dm, { ...dm, id: "201", is_message_request: true }, { ...dm, id: "202", is_spam: true },
      { ...dm, id: "203", type: 3, name: "Weekend" }],
  });
  const state = mockState();
  state.channels.set(dm.id, { ...dm });
  state.channels.set("203", { ...dm, id: "203", type: ChannelType.GROUP_DM });
  state.messages.set(source.id, [structuredClone(message)]);
});

afterEach(() => {
  const state = mockState();
  emit("LOGOUT", null);
  for (const id of [source.id, dm.id, "203", "204", "205"]) {
    state.channels.delete(id);
    state.messages.delete(id);
  }
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("search finds guild channels, threads and private conversations without exposing unsendable targets", () => {
  const destinations = forwardDestinations(source);
  const ids = (query: string) => searchDestinations(destinations, query).map((row) => row.id).sort();
  expect(ids("")).toEqual(["101", "105", "107", "200", "203"]);
  expect(ids("!voice")).toEqual(["105"]);
  expect(ids("#voice")).toEqual([]);
  expect(ids("#LOUNGE general")).toEqual(["101"]);
  expect(ids("@NoVa")).toEqual(["200", "203"]);
  expect(ids("avery")).toEqual(["200", "203"]);
  expect(ids("weekend")).toEqual(["203"]);
  expect(ids("no-match")).toEqual([]);
});

test("send rechecks blocks and channel permission changes after selection", async () => {
  emit("RELATIONSHIP_ADD", { type: 2, id: author.id, user: author });
  emit("CHANNEL_UPDATE", { ...source, permission_overwrites: [{ id: "100", type: 0, allow: "0", deny: String(Permissions.SEND_MESSAGES) }] });
  await expect(forwardMessage(message, dm.id, "1")).resolves.toBeNull();
  await expect(forwardMessage(message, source.id, "2")).resolves.toBeNull();
  expect(transport).not.toHaveBeenCalled();
});

test("a region restriction invalidates the source and every destination in that server", async () => {
  emit("GUILD_UPDATE", { id: "100", geo_restricted: true });
  expect(forwardDestinations(source)).toEqual([]);
  expect(forwardDestinations(dm).map((row) => row.id).sort()).toEqual(["200", "203"]);
  await expect(forwardMessage(message, dm.id, "1")).resolves.toBeNull();
  expect(transport).not.toHaveBeenCalled();
});

test("ephemeral, system and local messages cannot be forwarded", () => {
  expect(canForward({ ...message, flags: MessageFlags.EPHEMERAL })).toBe(false);
  expect(canForward({ ...message, type: 7 })).toBe(false);
  expect(canForward({ ...message, state: "SENDING" })).toBe(false);
  expect(canForward({ ...message, state: "SEND_FAILED" })).toBe(false);
});

test("moderator reports, disabled servers and unsupported source flags block forwarding", () => {
  expect(canForward({ ...message, flags: MessageFlags.IS_GUILD_OFFICIAL })).toBe(true);
  expect(canForward({ ...message, flags: 2 ** 32 })).toBe(false);
  emit("CHANNEL_UPDATE", { ...source, flags: 524288 });
  expect(canForward(message)).toBe(false);
  emit("CHANNEL_UPDATE", { ...source, flags: 0 });
  emit("GUILD_UPDATE", { id: "100", features: ["FORWARDING_DISABLED"] });
  expect(canForward(message)).toBe(false);
});

test("restricted content, files, embeds and voice messages use the destination's permissions", async () => {
  expect(forwardIssue({ ...source, nsfw: true }, message, dm)).toBe("KgPx1D");
  expect(forwardIssue(source, message, source)).toBe("P7yvbm");
  expect(forwardIssue(source, { embeds: [{ title: "notice" }] }, source)).toBe("Wr4RIX");
  expect(forwardIssue(source, { flags: MessageFlags.IS_VOICE_MESSAGE }, source)).toBe("quj4DY");
  await expect(forwardMessage(message, source.id, "25")).resolves.toBeNull();
  expect(transport).not.toHaveBeenCalled();
});

test("legacy stickers stay in forwards, never bleed into a different snapshot, and follow external sticker permissions", async () => {
  const stickers = [{ id: "551", name: "Wave", format_type: 1 }];
  emit("GUILD_CREATE", { id: "900", name: "Sticker home", roles: [], stickers, channels: [] });
  const original = { ...message, attachments: [], stickers, sticker_items: [] };
  mockState().messages.set(source.id, [original]);
  expect(forwardIssue(source, original, source)).toBe("0Yyrua");
  expect(forwardIssue(source, { ...original, sticker_items: [{ id: "552", name: "Hi", format_type: 2 }] }, source)).toBeUndefined();
  await expect(forwardMessage(original, source.id, "95")).resolves.toBeNull();
  expect(transport).not.toHaveBeenCalled();
  const pending = forwardMessage(original, dm.id, "96");
  await vi.advanceTimersByTimeAsync(300);
  const snapshot = (await pending)?.message_snapshots?.[0];
  assert.isDefined(snapshot);
  expect(messageStickers(snapshotMessage(message, snapshot.message))).toEqual(stickers);
  expect(messageStickers(snapshotMessage(original, { content: "Text only" }))).toBeUndefined();
});

test("a single gallery attachment omits other files, message text, embeds and mentions", async () => {
  const second = { ...message.attachments[0], id: "4", filename: "next.png", url: "data:,next" };
  const full = { ...message, content: "private caption", mentions: [author], attachments: [...message.attachments, second], embeds: [{ title: "other" }] };
  mockState().messages.set(source.id, [full]);
  const only = mediaForward(full, second);
  expect(only).toEqual({ attachment_ids: ["4"] });
  const result = forwardMessage(full, dm.id, "26", only);
  await vi.advanceTimersByTimeAsync(300);
  const sent = await result;
  expect(sent?.message_reference?.forward_only).toEqual(only);
  const snapshot = sent?.message_snapshots?.[0].message;
  expect(snapshot).toMatchObject({ content: "", attachments: [second], embeds: [] });
  expect(snapshot?.mentions).toBeUndefined();
  expect(mediaForward(full, { ...second, url: "data:,changed" })).toBeUndefined();
  await expect(forwardMessage(full, dm.id, "27", { attachment_ids: ["8"] })).resolves.toBeNull();
  expect(mockState().messages.get(dm.id)).toHaveLength(1);
});

test("gallery navigation maps an album image to its original embed, not its visible position", async () => {
  const url = "https://example.com/album";
  const first = { url: "https://example.com/hidden", flags: 16 };
  const last = { url: "https://example.com/visible" };
  const embeds = [{ url, image: first }, { url, image: last }];
  const album = { ...message, content: "private caption", embeds };
  mockState().messages.set(source.id, [album]);
  const only = mediaForward(album, last);
  expect(only).toEqual({ embed_indices: [1] });
  const result = forwardMessage(album, dm.id, "28", only);
  await vi.advanceTimersByTimeAsync(300);
  expect((await result)?.message_snapshots?.[0].message).toMatchObject({ content: url, attachments: [], embeds: [embeds[1]] });
  expect(mediaForward({ ...album, embeds: [{ url, images: [first, last] }] }, last)).toBeUndefined();
  expect(mediaForward({ ...album, embeds: [embeds[1], embeds[1]] }, last)).toBeUndefined();
  emit("LOAD_MESSAGES_SUCCESS", { channelId: source.id, kind: "initial", limit: 50, messages: [{ ...album, embeds: embeds.toReversed() }] });
  await expect(forwardMessage(album, dm.id, "29", only)).resolves.toBeNull();
  expect(mockState().messages.get(dm.id)).toHaveLength(1);
});

function destinations(...ids: string[]) {
  const rows = forwardDestinations(source);
  return ids.map((id) => {
    const row = rows.find((item) => item.id === id);
    assert(row);
    return row;
  });
}

function recapSession() {
  const controller = new AbortController();
  return { account: ME.id, sessionId: "recap", current: () => !controller.signal.aborted, signal: controller.signal, revoke: () => controller.abort() };
}

test.each([0, 1, 2] as const)("a Checkpoint format %i is server-composed only after a deliberate share", async format => {
  vi.stubGlobal("location", new URL("http://localhost/?mock&stage=connected&checkpoint=saved"));
  const session = recapSession();
  const batch = planCheckpointShare(session, format, destinations(dm.id, "203"), "", () => false);
  assert(batch);
  expect(transport).not.toHaveBeenCalled();
  transport.mockRejectedValueOnce(new Error("offline"));
  const pending = sendCardShare(batch);
  await vi.advanceTimersByTimeAsync(500);
  await pending;
  expect(batch.pending.map(job => job.channelId)).toEqual([dm.id]);
  expect(transport.mock.calls.map(([id]) => id)).toEqual([dm.id, "203"]);
  const input = transport.mock.calls[0][1];
  expect(input).toMatchObject({ account_id: ME.id, session_id: session.sessionId, content: "", checkpoint_card_type: format,
    checkpoint_audience: { type: ChannelType.DM, recipientIds: [author.id] } });
  expect(input).not.toHaveProperty("checkpoint_data");
  const retry = sendCardShare(batch);
  await vi.advanceTimersByTimeAsync(500);
  await retry;
  expect(batch.pending).toEqual([]);
  expect(transport.mock.calls[2]).toEqual([dm.id, input]);
  const card = mockState().messages.get(dm.id)?.[0].components?.[0];
  expect(card?.type).toBe(20);
  const selected = parseCheckpointCard(card?.checkpoint_data, true);
  assert(selected?.version === 1);
  expect(!!selected.character).toBe(format !== 2);
  expect(!!selected.stats).toBe(format !== 1);
});

test("recap sharing refuses a newly added group recipient or a replaced session", async () => {
  const session = recapSession();
  const batch = planCheckpointShare(session, 0, destinations("203"), "reviewed", () => false);
  assert(batch);
  emit("CHANNEL_UPDATE", { id: "203", type: 3, recipients: [author, { ...author, id: "11" }], recipient_ids: [author.id, "11"] });
  await sendCardShare(batch);
  expect(batch.pending.map(job => job.channelId)).toEqual(["203"]);
  session.revoke();
  expect(planCheckpointShare(session, 1, destinations(dm.id), "", () => false)).toBeUndefined();
  expect(transport).not.toHaveBeenCalled();
});

test("the sidekick composer requires a current friendship and sends only a short note", async () => {
  const session = recapSession();
  const send = (text: string) => sendNote(session, author.id, text, session.current);
  expect(await send("not friends")).toBe(false);
  emit("RELATIONSHIP_ADD", { id: author.id, type: 1, user: author });
  expect(await send("x".repeat(251))).toBe(false);
  expect(await send(" ")).toBe(false);
  expect(transport).not.toHaveBeenCalled();
  const sending = send(" hi ");
  await vi.advanceTimersByTimeAsync(500);
  expect(await sending).toBe(true);
  expect(transport).toHaveBeenCalledExactlyOnceWith(dm.id, expect.objectContaining({ content: "hi", checkpoint_card_type: undefined,
    checkpoint_audience: { type: ChannelType.DM, recipientIds: [author.id] } }));
  emit("RELATIONSHIP_ADD", { id: author.id, type: 2, user: author });
  expect(await send("blocked")).toBe(false);
  expect(request).not.toHaveBeenCalled();
});

const palette = { theme: "darker" as const, colors: ["#114477", "#FF77CC"], gradientAngle: 180, baseMix: 0 };

test("a theme and its optional caption are one silent message; retries preserve the nonce and skip successes", async () => {
  const batch = planThemeShare(palette, destinations(dm.id, "203"), "@silent try it", () => false);
  assert(batch);
  transport.mockImplementationOnce(echoMessage).mockRejectedValueOnce(new Error("offline"));
  const sending = sendCardShare(batch);
  await sendCardShare(batch);
  await vi.advanceTimersByTimeAsync(300);
  await sending;
  expect(batch.pending.map((job) => job.channelId)).toEqual(["203"]);
  const retry = sendCardShare(batch);
  await vi.advanceTimersByTimeAsync(300);
  await retry;
  expect(batch.pending).toEqual([]);
  expect(transport.mock.calls.map(([id]) => id)).toEqual([dm.id, "203", "203"]);
  expect(transport.mock.calls[2][1].nonce).toBe(transport.mock.calls[1][1].nonce);
  for (const id of [dm.id, "203"]) {
    const sent = mockState().messages.get(id);
    expect(sent).toMatchObject([{ content: "try it", flags: MessageFlags.SUPPRESS_NOTIFICATIONS,
      shared_client_theme: { colors: ["114477", "FF77CC"], gradient_angle: 180, base_mix: 0, base_theme: 0 } }]);
    assert(sent);
    expect(canForward(sent[0])).toBe(false);
    expect(sent[0]).not.toHaveProperty("account_id");
    expect(getChannelMessages(id).ready).toBe(false);
  }
});

test("a light theme needs no caption or new DM until the user sends", async () => {
  const friend = { ...author, id: "11", username: "sam" };
  emit("RELATIONSHIP_ADD", { id: friend.id, type: 1, user: friend });
  const channel = { ...dm, id: "205", recipients: [friend] };
  request.mockResolvedValueOnce({ status: 200, body: channel });
  mockState().channels.set(channel.id, channel);
  const batch = planThemeShare({ ...palette, theme: "light" }, destinations(friend.id), "", () => false);
  assert(batch);
  expect(request).not.toHaveBeenCalled();
  const sending = sendCardShare(batch);
  await vi.advanceTimersByTimeAsync(300);
  await sending;
  expect(transport).toHaveBeenCalledExactlyOnceWith(channel.id, expect.objectContaining({ account_id: ME.id, content: "",
    shared_client_theme: expect.objectContaining({ base_theme: 2 }) }));
  expect(mockState().messages.get(channel.id)).toMatchObject([{ content: "", shared_client_theme: { base_theme: 2 } }]);
});

test.each(["blocked", "login", "cancel", "permission"])("a change during theme delivery (%s) stops the next send and retry", async (reason) => {
  let cancelled = false;
  const batch = planThemeShare(palette, destinations("203", reason === "permission" ? source.id : dm.id), "hi", () => cancelled);
  assert(batch);
  const pending = sendCardShare(batch);
  if (reason === "blocked") emit("RELATIONSHIP_ADD", { type: 2, id: author.id, user: author });
  if (reason === "login") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different" });
  if (reason === "cancel") cancelled = true;
  if (reason === "permission") emit("CHANNEL_UPDATE", { ...source,
    permission_overwrites: [{ id: "100", type: 0, allow: "0", deny: String(Permissions.SEND_MESSAGES) }] });
  await vi.advanceTimersByTimeAsync(600);
  await pending;
  await sendCardShare(batch);
  expect(transport).toHaveBeenCalledExactlyOnceWith("203", expect.objectContaining({ content: "hi" }));
});

test("rejects malformed, oversized, duplicate or non-Nitro shares before resolving any recipient", () => {
  const rows = destinations(dm.id);
  expect(planThemeShare({ ...palette, colors: ["aabbcc"] }, rows, "", () => false)).toBeUndefined();
  expect(planThemeShare(palette, rows, "x".repeat(4001), () => false)).toBeUndefined();
  expect(planThemeShare(palette, [...rows, ...rows], "", () => false)).toBeUndefined();
  expect(planThemeShare(palette, destinations("101", "105", "107", "200", "203", "200"), "", () => false)).toBeUndefined();
  emit("READY", { user: { ...ME, premium_type: 1 }, guilds: [], users: [author], private_channels: [dm] });
  expect(planThemeShare(palette, rows, "", () => false)).toBeUndefined();
  expect(transport).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

test("retry sends only the failed comment and failed forward, retaining their individual nonces", async () => {
  let failing = true;
  transport.mockImplementation((id, input) => {
    if (failing && (id === "203" || input.content)) return Promise.reject(new Error("offline"));
    return echoMessage(id, input);
  });
  const batch = planForwards(message, destinations(dm.id, "203"), "@silent note");
  const pending = sendForwards(batch);
  await sendForwards(batch);
  await vi.advanceTimersByTimeAsync(600);
  await expect(pending).resolves.toBeUndefined();
  const failed = transport.mock.calls.filter(([id, input]) => id === "203" || input.content).map(([, input]) => input.nonce);
  expect(failed).toHaveLength(2);
  expect(mockState().messages.get(dm.id)).toHaveLength(1);
  failing = false;
  const retry = sendForwards(batch);
  await vi.advanceTimersByTimeAsync(600);
  await expect(retry).resolves.toBeUndefined();
  expect(batch.pending).toEqual([]);
  const delivered = [dm.id, "203"].map((id) => mockState().messages.get(id));
  for (const messages of delivered) {
    expect(messages).toMatchObject([
      { content: "", message_reference: reference, flags: MessageFlags.HAS_SNAPSHOT | MessageFlags.SUPPRESS_NOTIFICATIONS },
      { content: "note", flags: MessageFlags.SUPPRESS_NOTIFICATIONS },
    ]);
  }
  expect(delivered[0]?.[1].nonce).toBe(failed[1]);
  expect(delivered[1]?.[0].nonce).toBe(failed[0]);
});

test("slowmode skips just that channel's comment and retry never duplicates the completed DM", async () => {
  const slow = { ...source, id: "204", name: "slow", rate_limit_per_user: 10 };
  emit("CHANNEL_CREATE", slow);
  mockState().channels.set(slow.id, slow);
  const batch = planForwards(message, destinations(dm.id, slow.id), "context");
  const pending = sendForwards(batch);
  await vi.advanceTimersByTimeAsync(600);
  await pending;
  expect(mockState().messages.get(dm.id)?.map((item) => item.content)).toEqual(["", "context"]);
  expect(mockState().messages.has(slow.id)).toBe(false);
  emit("CHANNEL_UPDATE", { ...slow, permission_overwrites: [{ id: "100", type: 0, allow: String(Permissions.ATTACH_FILES), deny: "0" }] });
  const retry = sendForwards(batch);
  await vi.advanceTimersByTimeAsync(600);
  await expect(retry).resolves.toBeUndefined();
  expect(mockState().messages.get(slow.id)).toMatchObject([{ content: "", message_reference: reference }]);
  expect(mockState().messages.get(dm.id)).toHaveLength(2);
  expect(batch.pending).toEqual([]);
});

test("a friend without a DM gets a conversation only on send", async () => {
  const friend = { ...author, id: "11", username: "sam", global_name: "Sam" };
  emit("RELATIONSHIP_ADD", { id: friend.id, type: 1, user: friend });
  const channel = { ...dm, id: "205", recipients: [friend] };
  request.mockResolvedValueOnce({ status: 200, body: channel });
  mockState().channels.set(channel.id, channel);
  const before = getSelectedChannelId();
  const batch = planForwards(message, destinations(friend.id), "");
  expect(getChannel(channel.id)).toBeUndefined();
  const pending = sendForwards(batch);
  await vi.advanceTimersByTimeAsync(300);
  await expect(pending).resolves.toBe(channel.id);
  expect(getSelectedChannelId()).toBe(before);
  expect(mockState().messages.get(channel.id)).toMatchObject([{ message_reference: reference }]);
});

test.each(["source", "recipient", "session", "deletion"])("a change to the %s during delivery stops the comment and retry", async (change) => {
  emit("LOAD_MESSAGES_SUCCESS", { channelId: source.id, kind: "initial", limit: 50, messages: [message] });
  const batch = planForwards(message, destinations(dm.id), "do not send");
  const pending = sendForwards(batch);
  if (change === "source") emit("GUILD_UPDATE", { id: "100", features: ["FORWARDING_DISABLED"] });
  if (change === "recipient") emit("RELATIONSHIP_ADD", { type: 2, id: author.id, user: author });
  if (change === "session") emit("READY", { user: ME, users: [author], guilds: [], private_channels: [dm] });
  if (change === "deletion") emit("MESSAGE_DELETE", { channel_id: source.id, id: message.id });
  await vi.advanceTimersByTimeAsync(300);
  await pending;
  await sendForwards(batch);
  expect(transport).toHaveBeenCalledTimes(1);
  expect(mockState().messages.get(dm.id)).toMatchObject([{ content: "", message_reference: reference }]);
});

test("an oversized batch never starts delivery", async () => {
  const batch = planForwards(message, destinations("101", "105", "107", "200", "203", "200"), "");
  await sendForwards(batch);
  expect(transport).not.toHaveBeenCalled();
});

test("attachment-only forwards echo a frozen snapshot without a reply, source author or false history readiness", async () => {
  const events: unknown[] = [];
  const off = on("discord:dispatch", (event) => events.push(event));
  try {
    const pending = forwardMessage(message, dm.id, "55");
    expect(getChannelMessages(dm.id).ready).toBe(false);
    const original = mockState().messages.get(source.id)?.[0];
    if (!original) throw new Error("Missing source message");
    original.attachments[0].filename = "changed.png";
    await vi.advanceTimersByTimeAsync(300);
    const sent = await pending;
    expect(sent).toMatchObject({ channel_id: dm.id, content: "", nonce: "55", type: 0, flags: MessageFlags.HAS_SNAPSHOT, message_reference: reference });
    expect(sent?.referenced_message).toBeUndefined();
    expect(sent?.message_snapshots?.[0].message).toMatchObject({ content: "", attachments: [{ filename: "photo.png" }] });
    expect(sent?.message_snapshots?.[0].message).not.toHaveProperty("author");
    expect(events).toMatchObject([{ t: "MESSAGE_CREATE", d: sent }]);
    expect(getChannelMessages(dm.id).ready).toBe(false);
  } finally { off(); }
});

test("a missing source or network failure leaves no blank destination row and the picker can retry", async () => {
  await expect(forwardMessage({ ...message, id: "missing" }, dm.id, "57")).resolves.toBeNull();
  transport.mockRejectedValueOnce(new Error("offline"));
  await expect(forwardMessage(message, dm.id, "58")).rejects.toThrow("offline");
  expect(getMessages(dm.id)).toEqual([]);
  expect(mockState().messages.has(dm.id)).toBe(false);
  const retry = forwardMessage(message, dm.id, "58");
  await vi.advanceTimersByTimeAsync(300);
  await expect(retry).resolves.toMatchObject({ nonce: "58", message_reference: reference });
  expect(mockState().messages.get(dm.id)).toHaveLength(1);
});

test("retry preserves the original reference and nonce, but empty replies still do not send", async () => {
  await expect(sendMessage(dm.id, "", { messageReference: { ...reference, type: 0 } })).resolves.toBeNull();
  expect(transport).not.toHaveBeenCalled();
  transport.mockResolvedValueOnce({ status: 403, body: { code: 50013, message: "Missing Permissions" } });
  await expect(sendMessage(dm.id, "", { messageReference: reference, nonce: "60" })).resolves.toBeNull();
  const [failed] = getMessages(dm.id);
  expect(failed).toMatchObject({ type: 0, state: "SEND_FAILED", failureCode: 50013 });
  const retry = retrySend(failed);
  await vi.advanceTimersByTimeAsync(300);
  const sent = await retry;
  expect(sent).toMatchObject({ nonce: "60", message_reference: reference, message_snapshots: [{ message: { attachments: message.attachments } }] });
  expect(getMessages(dm.id)).toEqual([sent]);
});

test("a pending forward cannot populate another session's loaded conversation", async () => {
  const pending = forwardMessage(message, dm.id, "61");
  emit("LOGOUT", null);
  emit("LOAD_MESSAGES_SUCCESS", { channelId: dm.id, kind: "initial", limit: 50, messages: [] });
  await vi.advanceTimersByTimeAsync(300);
  await expect(pending).resolves.toBeNull();
  expect(getMessages(dm.id)).toEqual([]);
});
