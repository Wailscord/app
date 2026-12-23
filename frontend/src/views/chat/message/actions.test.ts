import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel, type Message } from "@/discord/types";
import { image, Writer } from "@/platform/mock/fixtures/kit";
import { patchAttachment } from "./attachmentEdits";
import { ME, U } from "@/platform/mock/fixtures/users";
import { emit, getChannel, getMessage, getReadState, setDraft } from "@/stores";
import { getStickers } from "@/stores/guild";
import { createPoll } from "@/stores/actions/creation";
import { retrySend, sendMessage, sendThemeMessage } from "@/stores/actions/messages";
import { createScheduledMessage } from "@/stores/actions/scheduledMessages";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { submitDraft } from "@/views/composer/submit";
import { useUIState } from "@/views/uiState";
import { MessageFlags, MessageType } from "../constants";
import { canChangeOfficialMessage, canDeleteMessage, canPinMessage, canSuppressEmbeds, markMessageUnread, replyToMessage, suppressEmbeds, toggleOfficialMessage } from "./actions";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn(), sendMessage: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const room: Channel = { id: "101", type: ChannelType.GUILD_TEXT, guild_id: "100" };
const dm: Channel = { id: "201", type: ChannelType.DM, recipient_ids: [U.ada.id] };
const thread = { id: "102", type: ChannelType.PUBLIC_THREAD, guild_id: "100", parent_id: room.id };
const pending = () => useUIState.getState().replies[room.id];

function load(channel: Channel, messages: Message[]) {
  emit("LOAD_MESSAGES_SUCCESS", { channelId: channel.id, messages, kind: "initial", limit: 50 });
}

beforeEach(() => {
  const permissions = Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES | Permissions.READ_MESSAGE_HISTORY | Permissions.SEND_MESSAGES_IN_THREADS;
  emit("READY", { user: ME, users: [U.ada], guilds: [{ id: "100", roles: [{ id: "100", permissions: String(permissions) }],
    channels: [room], threads: [{ ...thread, thread_metadata: { archived: true } }], members: [{ user: ME, roles: [] }] }], private_channels: [dm] });
});

afterEach(() => {
  emit("LOGOUT", null);
  vi.useRealTimers();
  vi.resetAllMocks();
});

test("Shift+Reply suppresses only the author ping and preserves the message reference", async () => {
  const writer = new Writer(room.id, null);
  const target = writer.say(3, "ada", "Hello");
  const own = writer.say(2, ME, "Hi");
  load(room, [own, target]);
  replyToMessage(own, false);
  expect(pending()).toMatchObject({ messageId: own.id, mention: false });
  replyToMessage(target, false);
  expect(pending()).toMatchObject({ messageId: target.id, mention: true });
  replyToMessage(target, true);
  setDraft(room.id, "Good morning");
  service.sendMessage.mockResolvedValue({ status: 200, body: writer.say(1, ME, "Good morning") });
  await submitDraft(room);
  expect(service.sendMessage).toHaveBeenCalledWith(room.id, expect.objectContaining({
    message_reference: { guild_id: room.guild_id, channel_id: room.id, message_id: target.id },
    allowed_mentions: { parse: ["users", "roles", "everyone"], replied_user: false },
  }));
  expect(pending()).toBeUndefined();
});

test("jumping clears history but keeps the webhook author until the target is deleted", () => {
  const target = new Writer(room.id, null).say(3, { ...U.ada, id: "404", username: "Weather" }, "Forecast", { webhook_id: "404" });
  load(room, [target]);
  replyToMessage(target, true);
  load(room, []);
  emit("MESSAGE_DELETE", { channel_id: room.id, id: "other" });
  expect(pending()?.author.username).toBe("Weather");
  emit("MESSAGE_DELETE_BULK", { channel_id: room.id, ids: [target.id] });
  expect(pending()).toBeUndefined();
  expect(replyToMessage(target, false)).toBe(false);
});

test("a stale menu cannot reply to a system DM, a request or a blocked user", () => {
  const target = new Writer(dm.id, null).say(2, "ada", "Hello");
  load(dm, [target]);
  emit("CHANNEL_UPDATE", { id: dm.id, is_message_request: true });
  expect(replyToMessage(target, false)).toBe(false);
  emit("CHANNEL_UPDATE", { id: dm.id, is_message_request: false });
  emit("RELATIONSHIP_ADD", { id: U.ada.id, type: 2 });
  expect(replyToMessage(target, false)).toBe(false);
  emit("RELATIONSHIP_REMOVE", { id: U.ada.id });
  expect(replyToMessage(target, false)).toBe(true);
  emit("MESSAGE_DELETE", { channel_id: dm.id, id: target.id });
  expect(useUIState.getState().replies[dm.id]).toBeUndefined();
  load(dm, [target]);
  emit("USER_UPDATE_PROFILE", { user: { ...U.ada, system: true } });
  expect(replyToMessage(target, false)).toBe(false);
});

test("history and send permissions are both required to reply", () => {
  const target = new Writer(room.id, null).say(2, "ada", "Hello");
  for (const right of [Permissions.SEND_MESSAGES, Permissions.READ_MESSAGE_HISTORY]) {
    emit("CHANNEL_UPDATE", { id: room.id, permission_overwrites: [{ id: "100", type: 0, allow: "0", deny: String(right) }] });
    load(room, [target]);
    expect(replyToMessage(target, true)).toBe(false);
  }
  expect(pending()).toBeUndefined();
});

test("an uncached search hit uses the previous millisecond without adding a message to history", async () => {
  const hit = new Writer(dm.id, null).say(3, "ada", "First", { id: "419430400000000001" });
  const previous = "419430399995805696";
  service.request.mockResolvedValue({ status: 204 });
  await markMessageUnread(dm, hit.id, () => hit);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("POST", `/channels/${dm.id}/messages/${previous}/ack`, null, { manual: true, mention_count: 0 });
  expect(getReadState(dm.id).ackMessageId).toBe(previous);
  expect(getMessage(dm.id, hit.id)).toBeUndefined();
});

test("marking a search hit unread uses the cached predecessor and counts later mentions", async () => {
  const writer = new Writer(dm.id, null);
  const before = writer.say(5, "ada", "Earlier");
  const hit = writer.say(4, "ada", "Match");
  const later = writer.say(3, "ada", "Later");
  load(dm, [later, before]);
  service.request.mockResolvedValue({ status: 204 });
  await markMessageUnread(dm, hit.id, () => hit);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("POST", `/channels/${dm.id}/messages/${before.id}/ack`, null, { manual: true, mention_count: 1 });
});

test("a removed search hit cannot join a reopened thread or mark it unread", async () => {
  const channel = getChannel(thread.id);
  assert(channel);
  let hit: Message | undefined = new Writer(channel.id, null).say(2, "ada", "Hello");
  service.request.mockImplementationOnce(async () => {
    hit = undefined;
    return { status: 200, body: { ...thread, thread_metadata: { archived: false } } };
  });
  await markMessageUnread(channel, hit.id, () => hit);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("PATCH", `/channels/${thread.id}`, null, { archived: false });
});

test("pinning and deleting respect DM authorship, system messages, moderation rights and withdrawn access", async () => {
  const direct = new Writer(dm.id, null).say(2, "ada", "Hello");
  expect(canPinMessage(direct)).toBe(true);
  expect(canDeleteMessage(direct)).toBe(false);
  emit("USER_UPDATE_PROFILE", { user: { ...U.ada, system: true } });
  expect(canPinMessage(direct)).toBe(false);
  const writer = new Writer(room.id, null);
  const other = writer.say(2, "ada", "Member message");
  const own = writer.say(1, ME, "My message");
  expect(canDeleteMessage(own)).toBe(true);
  expect(canPinMessage(own)).toBe(false);
  expect(canDeleteMessage(other)).toBe(false);
  emit("CHANNEL_UPDATE", { id: room.id, permission_overwrites: [{ id: "100", type: 0, allow: String(Permissions.MANAGE_MESSAGES | Permissions.PIN_MESSAGES), deny: "0" }] });
  expect(canDeleteMessage(other)).toBe(true);
  expect(canPinMessage(other)).toBe(true);
  expect(canPinMessage({ ...other, type: 7 })).toBe(false);
  emit("CHANNEL_UPDATE", { id: room.id, permission_overwrites: [{ id: "100", type: 0, allow: String(Permissions.MANAGE_MESSAGES | Permissions.PIN_MESSAGES), deny: String(Permissions.READ_MESSAGE_HISTORY) }] });
  expect(canPinMessage(other)).toBe(false);
  expect(canDeleteMessage(own)).toBe(false);
  await markMessageUnread(room, own.id, () => own);
  expect(service.request).not.toHaveBeenCalled();
});

const embeds = [{ type: "link", title: "One" }, { type: "rich", title: "Two" }];

function officialServer({ verified = true, bucket = 1, permission = Permissions.MANAGE_OFFICIAL_MESSAGES, user = ME } = {}) {
  const hash = murmurhash3("2026-03_guild_official_messages");
  const rights = permission | Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY | Permissions.SEND_MESSAGES_IN_THREADS;
  emit("READY", { user, private_channels: [dm], apex_experiments: { assignments: { 1: { [user.id]: { assignments: [[hash, 0, 8]] } } } },
    guilds: [{ id: "100", features: verified ? ["VERIFIED"] : [], experiments: { assignments: [[hash, bucket]] },
      roles: [{ id: "100", permissions: String(rights) }], members: [{ user, roles: [] }],
      channels: [room, { id: "103", type: ChannelType.GUILD_VOICE }, { id: "104", type: ChannelType.GUILD_STAGE_VOICE }],
      threads: [{ ...thread, thread_metadata: { archived: true } }] }] });
}

const publisher = Permissions.MANAGE_OFFICIAL_MESSAGES | Permissions.SEND_MESSAGES;

test("a publisher's silent reply has the official bit during send and retries without losing the reply or nonce", async () => {
  officialServer({ permission: publisher });
  const post = new Writer(room.id, null).say(1, "ada", "When?");
  load(room, [post]);
  expect(replyToMessage(post, true)).toBe(true);
  setDraft(room.id, "@silent Friday");
  service.sendMessage.mockResolvedValueOnce({ status: 503, body: {} }).mockResolvedValueOnce({ status: 503, body: {} });
  const sending = submitDraft(room);
  const flags = MessageFlags.SUPPRESS_NOTIFICATIONS + MessageFlags.IS_GUILD_OFFICIAL;
  const body = service.sendMessage.mock.calls[0][1];
  expect(body).toMatchObject({ content: "Friday", flags, message_reference: { message_id: post.id }, allowed_mentions: { replied_user: false } });
  expect(getMessage(room.id, body.nonce)).toMatchObject({ flags, state: "SENDING" });
  await sending;
  const failed = getMessage(room.id, body.nonce);
  assert(failed);
  await retrySend(failed);
  expect(service.sendMessage.mock.calls[1]).toEqual([room.id, body]);
  emit("CHANNEL_UPDATE", { ...room, permission_overwrites: [{ id: "100", type: 0, allow: "0", deny: String(Permissions.MANAGE_OFFICIAL_MESSAGES) }] });
  const again = getMessage(room.id, body.nonce);
  assert(again);
  await expect(retrySend(again)).rejects.toThrow(/permission/i);
  expect(service.sendMessage).toHaveBeenCalledTimes(2);
  expect(getMessage(room.id, body.nonce)?.state).toBe("SEND_FAILED");
});

test("the destination determines official status, including forwards, themes and writable archives", async () => {
  officialServer({ permission: publisher, user: { ...ME, premium_type: 2 } });
  service.sendMessage.mockResolvedValue({ status: 403, body: {} });
  const send = (channelId: string) => sendMessage(channelId, "@silent post", { flags: 2 ** 34, optimistic: false });
  for (const id of [room.id, thread.id, dm.id, "103", "104"]) await send(id);
  emit("THREAD_UPDATE", { ...thread, thread_metadata: { archived: true, locked: true } });
  await send(thread.id);
  await sendThemeMessage(room.id, "", "321", { colors: ["aa00bb", "ffeecc"], gradient_angle: 10, base_mix: 25, base_theme: 2 });
  await sendMessage(room.id, "", { messageReference: { channel_id: dm.id, message_id: "77", type: 1 }, optimistic: false });
  const silent = 2 ** 34 + MessageFlags.SUPPRESS_NOTIFICATIONS;
  const flag = MessageFlags.IS_GUILD_OFFICIAL;
  expect(service.sendMessage.mock.calls.map(([, body]) => body.flags)).toEqual([
    silent + flag, silent + flag, silent, silent, silent, silent, flag, flag,
  ]);
});

test("verification, rollout and channel permission are required for new official sends", async () => {
  service.sendMessage.mockResolvedValue({ status: 403, body: {} });
  for (const options of [{ verified: false }, { bucket: 0 }, { permission: Permissions.SEND_MESSAGES | Permissions.MANAGE_MESSAGES }]) {
    officialServer({ permission: publisher, ...options });
    await sendMessage(room.id, "", { stickers: [{ id: "111", name: "Wave", format_type: 3 }], optimistic: false });
  }
  expect(service.sendMessage.mock.calls.map(([, body]) => body.flags)).toEqual([0, 0, 0]);
});

test("a sticker-only send keeps its preview after failure and on retry without sending picker metadata", async () => {
  officialServer({ permission: publisher });
  emit("GUILD_STICKERS_UPDATE", { guild_id: "100", stickers: [
    { id: "111", name: "Welcome", type: 2, guild_id: "100", tags: "wave", format_type: 3, user: U.nova, available: true },
  ] });
  const sticker = getStickers("100")[0];
  const expected = { id: sticker.id, name: sticker.name, format_type: 3 };
  service.sendMessage.mockResolvedValue({ status: 403, body: {} });
  await submitDraft(room, { sticker });
  const body = service.sendMessage.mock.calls[0][1];
  expect(body.sticker_ids).toEqual(["111"]);
  expect(JSON.stringify(body)).not.toContain("Welcome");
  const failed = getMessage(room.id, body.nonce);
  assert(failed);
  expect(failed.sticker_items).toEqual([expected]);
  const retry = retrySend(failed);
  expect(getMessage(room.id, body.nonce)).toMatchObject({ state: "SENDING", sticker_items: [expected] });
  await retry;
  const again = getMessage(room.id, body.nonce);
  assert(again);
  expect(again.state).toBe("SEND_FAILED");
  emit("GUILD_STICKERS_UPDATE", { guild_id: "100", stickers: [] });
  expect(await retrySend(again)).toBeNull();
  expect(service.sendMessage).toHaveBeenCalledTimes(2);
  expect(getMessage(room.id, body.nonce)?.sticker_items).toEqual([expected]);
});

test("immediate polls and scheduled sends share publishing rules without an early chat echo", async () => {
  vi.useFakeTimers({ now: Date.UTC(2035, 1, 21, 12) });
  officialServer({ permission: publisher | Permissions.SEND_POLLS });
  const poll = { question: "When?", answers: [{ text: "Today" }, { text: "Tomorrow" }], allowMultiSelect: false, duration: 24 };
  const message = new Writer(room.id, null).say(1, ME, "", { flags: MessageFlags.IS_GUILD_OFFICIAL });
  service.requestWithOptions.mockResolvedValueOnce({ status: 200, body: message });
  await createPoll(room.id, poll);
  expect(service.requestWithOptions).toHaveBeenCalledWith("POST", `/channels/${room.id}/messages`, null,
    expect.objectContaining({ flags: MessageFlags.IS_GUILD_OFFICIAL, poll: expect.anything() }), expect.anything());
  const stamp = new Date(Date.now() + 3600000).toISOString();
  service.request.mockImplementation(async (_method, _path, _query, args) => ({ status: 200, body: {
    scheduled_message_id: "345", user_id: ME.id, create_args: args, send_at_timestamp: stamp,
  } }));
  await createScheduledMessage(room.id, stamp, { content: "@silent caption" });
  expect(service.request.mock.calls[0][3]).toMatchObject({ content: "caption", flags: MessageFlags.IS_GUILD_OFFICIAL | MessageFlags.SUPPRESS_NOTIFICATIONS });
  await createPoll(room.id, poll, stamp);
  expect(service.request.mock.calls[1][3]).toMatchObject({ flags: MessageFlags.IS_GUILD_OFFICIAL, poll: { question: { text: "When?" } } });
  expect(service.sendMessage).not.toHaveBeenCalled();
});
test("server verification, rollout and the dedicated official permission are all required", async () => {
  const post = new Writer(room.id, null).say(1, ME, "Release");
  for (const options of [{ verified: false }, { bucket: 0 }, { permission: Permissions.MANAGE_MESSAGES }]) {
    officialServer(options);
    load(room, [post]);
    expect(canChangeOfficialMessage(post)).toBe(false);
    await toggleOfficialMessage(post);
  }
  officialServer();
  expect(canChangeOfficialMessage(post)).toBe(true);
  for (const override of [{ type: MessageType.USER_JOIN }, { guild_id: "555" }, { state: "SENDING" as const },
    { flags: MessageFlags.EPHEMERAL }, { channel_id: dm.id, flags: MessageFlags.IS_GUILD_OFFICIAL }]) {
    expect(canChangeOfficialMessage({ ...post, ...override })).toBe(false);
  }
  load(room, [post]);
  emit("CHANNEL_UPDATE", { id: room.id, permission_overwrites: [{ id: "100", type: 0, allow: "0", deny: String(Permissions.READ_MESSAGE_HISTORY) }] });
  expect(canChangeOfficialMessage(post)).toBe(false);
  await toggleOfficialMessage(post);
  expect(service.request).not.toHaveBeenCalled();
});

test.each(["103", "104"])("voice and stage chat only allow unmarking an existing official message (%s)", async (id) => {
  officialServer();
  const channel = getChannel(id);
  assert(channel);
  const post = new Writer(id, null).say(1, "ada", "Notice", { flags: MessageFlags.IS_GUILD_OFFICIAL | MessageFlags.HAS_THREAD });
  load(channel, [post]);
  expect(canChangeOfficialMessage(post)).toBe(true);
  service.request.mockResolvedValue({ status: 200, body: { ...post, flags: MessageFlags.HAS_THREAD } });
  await toggleOfficialMessage(post);
  const current = getMessage(id, post.id);
  assert(current);
  expect(current.flags).toBe(MessageFlags.HAS_THREAD);
  expect(canChangeOfficialMessage(current)).toBe(false);
  await toggleOfficialMessage(current);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("PATCH", `/channels/${id}/messages/${post.id}`, null, { flags: MessageFlags.HAS_THREAD });
});

test("official status and embed suppression serialize without clobbering wider flags or fresh gateway updates", async () => {
  officialServer({ permission: Permissions.MANAGE_OFFICIAL_MESSAGES | Permissions.MANAGE_MESSAGES });
  const post = new Writer(room.id, null).say(1, "ada", "News", { embeds });
  const path = `/channels/${room.id}/messages/${post.id}`;
  const flags = 2 ** 34 + MessageFlags.SUPPRESS_NOTIFICATIONS;
  const marked = flags + MessageFlags.IS_GUILD_OFFICIAL;
  const hidden = marked + MessageFlags.HAS_THREAD + MessageFlags.SUPPRESS_EMBEDS;
  load(room, [post]);
  emit("MESSAGE_UPDATE", { channel_id: room.id, id: post.id, flags });
  service.request.mockImplementationOnce(async () => {
    emit("MESSAGE_UPDATE", { channel_id: room.id, id: post.id, flags: flags + MessageFlags.HAS_THREAD });
    return { status: 200, body: { ...post, flags: marked } };
  }).mockResolvedValueOnce({ status: 200, body: { ...post, flags: hidden } });
  await Promise.all([toggleOfficialMessage(post), toggleOfficialMessage(post), suppressEmbeds(post)]);
  expect(service.request.mock.calls).toEqual([["PATCH", path, null, { flags: marked }], ["PATCH", path, null, { flags: hidden }]]);
  const official = getMessage(room.id, post.id);
  assert(official);
  expect(official.flags).toBe(hidden);
  service.request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  await expect(toggleOfficialMessage(official)).rejects.toThrow("Denied");
  expect(getMessage(room.id, post.id)?.flags).toBe(hidden);
  service.request.mockResolvedValueOnce({ status: 200, body: { ...post, flags: hidden - MessageFlags.IS_GUILD_OFFICIAL } });
  await toggleOfficialMessage(official);
  expect(getMessage(room.id, post.id)?.flags).toBe(hidden - MessageFlags.IS_GUILD_OFFICIAL);
});

test.each(["active", "edited", "denied", "locked", "deleted"])("official status rechecks an archived thread after opening: %s", async (state) => {
  officialServer();
  const channel = getChannel(thread.id);
  assert(channel);
  const post = new Writer(thread.id, null).say(1, "ada", "Notes");
  load(channel, [post]);
  expect(canChangeOfficialMessage(post)).toBe(true);
  service.request.mockImplementationOnce(async () => {
    if (state === "edited") emit("MESSAGE_UPDATE", { id: post.id, channel_id: thread.id, content: "Replacement" });
    if (state === "denied") emit("CHANNEL_UPDATE", { id: room.id, permission_overwrites: [{ id: "100", type: 0, allow: "0", deny: String(Permissions.MANAGE_OFFICIAL_MESSAGES) }] });
    if (state === "locked") emit("THREAD_UPDATE", { ...thread, thread_metadata: { archived: true, locked: true } });
    if (state === "deleted") emit("MESSAGE_DELETE", { id: post.id, channel_id: thread.id });
    return { status: 200, body: { ...thread, thread_metadata: { archived: false } } };
  }).mockResolvedValueOnce({ status: 200, body: { ...post, flags: MessageFlags.IS_GUILD_OFFICIAL } });
  await toggleOfficialMessage(post);
  expect(service.request.mock.calls).toEqual([
    ["PATCH", `/channels/${thread.id}`, null, { archived: false }],
    ...(state === "active" ? [["PATCH", `/channels/${thread.id}/messages/${post.id}`, null, { flags: MessageFlags.IS_GUILD_OFFICIAL }]] : []),
  ]);
});

test("a queued official action never follows a message across sign-ins", async () => {
  officialServer();
  const post = new Writer(room.id, null).say(1, ME, "News", { embeds });
  load(room, [post]);
  service.request.mockResolvedValueOnce({ status: 200, body: { ...post, flags: MessageFlags.SUPPRESS_EMBEDS } });
  const first = suppressEmbeds(post);
  const queued = toggleOfficialMessage(post);
  officialServer({ user: U.ada });
  load(room, [post]);
  await expect(first).rejects.toMatchObject({ name: "AbortError" });
  await queued;
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(getMessage(room.id, post.id)?.flags).toBe(post.flags);
});

test("removing all embeds preserves current flags, text and newer gateway changes, with a single request", async () => {
  const own = new Writer(room.id, null).say(2, ME, "A link", { embeds });
  load(room, [own]);
  emit("MESSAGE_UPDATE", { channel_id: room.id, id: own.id, flags: MessageFlags.SUPPRESS_NOTIFICATIONS });
  service.request.mockImplementationOnce(async () => {
    emit("MESSAGE_UPDATE", { channel_id: room.id, id: own.id, flags: MessageFlags.HAS_THREAD, content: "newer" });
    return { status: 200, body: { ...own, flags: 4100 } };
  });
  await Promise.all([suppressEmbeds(own), suppressEmbeds(own)]);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("PATCH", `/channels/${room.id}/messages/${own.id}`, null, { flags: 4100 });
  expect(getMessage(room.id, own.id)).toMatchObject({ content: "newer", flags: MessageFlags.HAS_THREAD | MessageFlags.SUPPRESS_EMBEDS });
});

test("only the author or a current moderator can clear cards, and another message body must remain", async () => {
  const w = new Writer(room.id, null);
  const own = w.say(2, ME, "", { embeds });
  const other = w.say(1, "ada", "news", { embeds });
  load(room, [own, other]);
  expect(canSuppressEmbeds(own)).toBe(false);
  expect(canSuppressEmbeds({ ...own, attachments: [{ id: "9", filename: "f", url: "f", proxy_url: "f", size: 2 }] })).toBe(false);
  expect(canSuppressEmbeds({ ...own, components: [{ type: 1 }] })).toBe(true);
  expect(canSuppressEmbeds(other)).toBe(false);
  const manage = { id: "100", type: 0, allow: String(Permissions.MANAGE_MESSAGES), deny: "0" };
  emit("CHANNEL_UPDATE", { id: room.id, permission_overwrites: [manage] });
  expect(canSuppressEmbeds(other)).toBe(true);
  for (const flags of [MessageFlags.EPHEMERAL, MessageFlags.SUPPRESS_EMBEDS, MessageFlags.IS_COMPONENTS_V2]) {
    expect(canSuppressEmbeds({ ...other, flags })).toBe(false);
  }
  expect(canSuppressEmbeds({ ...other, author: { ...U.ada, id: "1" } })).toBe(false);
  emit("CHANNEL_UPDATE", { id: room.id, permission_overwrites: [] });
  await suppressEmbeds(other);
  emit("CHANNEL_UPDATE", { id: room.id, permission_overwrites: [{ ...manage, deny: String(Permissions.READ_MESSAGE_HISTORY) }] });
  await suppressEmbeds(other);
  expect(service.request).not.toHaveBeenCalled();
  emit("CHANNEL_UPDATE", { id: room.id, permission_overwrites: [manage] });
  load(room, [other]);
  service.request.mockResolvedValueOnce({ status: 403, body: { message: "no longer allowed" } });
  await expect(suppressEmbeds(other)).rejects.toThrow("no longer allowed");
  const retained = getMessage(room.id, other.id);
  assert(retained);
  expect(canSuppressEmbeds(retained)).toBe(true);
  service.request.mockResolvedValueOnce({ status: 200, body: { ...other, flags: 4 } });
  await suppressEmbeds(other);
  expect(getMessage(room.id, other.id)?.flags).toBe(4);
});

test("an edited, deleted or account-switched target is never cleared from an old confirmation", async () => {
  const other = new Writer(dm.id, null).say(1, "ada", "other", { embeds });
  expect(canSuppressEmbeds(other)).toBe(false);
  const own = { ...other, author: ME };
  load(dm, [own]);
  expect(canSuppressEmbeds(own)).toBe(true);
  emit("MESSAGE_UPDATE", { id: own.id, channel_id: dm.id, content: "replacement" });
  await suppressEmbeds(own);
  emit("MESSAGE_DELETE", { id: own.id, channel_id: dm.id });
  await suppressEmbeds(own);
  emit("READY", { user: U.ada, guilds: [], private_channels: [dm] });
  load(dm, [own]);
  await suppressEmbeds(own);
  expect(service.request).not.toHaveBeenCalled();
});

test.each(["active", "relocked", "deleted"])("reopening a thread rechecks the target before removing embeds: %s", async (state) => {
  const channel = getChannel(thread.id);
  assert(channel);
  const own = new Writer(thread.id, null).say(1, ME, "link", { embeds });
  load(channel, [own]);
  service.request.mockImplementationOnce(async () => {
    if (state === "deleted") emit("MESSAGE_DELETE", { channel_id: thread.id, id: own.id });
    if (state === "relocked") emit("THREAD_UPDATE", { ...thread, thread_metadata: { archived: true, locked: true } });
    return { status: 200, body: { ...thread, thread_metadata: { archived: false } } };
  }).mockResolvedValueOnce({ status: 200, body: { ...own, flags: 4 } });
  await suppressEmbeds(own);
  expect(service.request.mock.calls).toEqual([
    ["PATCH", `/channels/${thread.id}`, null, { archived: false }],
    ...(state === "active" ? [["PATCH", `/channels/${thread.id}/messages/${own.id}`, null, { flags: 4 }]] : []),
  ]);
});

test("deleting the last visible file requires a caption, even with a hidden thumbnail or an embed", async () => {
  const photo = image("lake.jpg", 480, 270);
  const poster = image("poster.png", 88, 88, { flags: 2 });
  const w = new Writer(room.id, null);
  const own = w.say(1, ME, "", { attachments: [photo, poster], embeds });
  load(room, [own]);
  await expect(patchAttachment(own, photo, null)).rejects.toThrow();
  await expect(patchAttachment(own, poster, null)).rejects.toThrow();
  emit("CHANNEL_UPDATE", { id: room.id, permission_overwrites: [{ id: "100", type: 0, allow: String(Permissions.MANAGE_MESSAGES), deny: "0" }] });
  const other = w.say(2, "ada", "hello", { attachments: [photo] });
  load(room, [other]);
  await expect(patchAttachment(other, photo, null)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  const caption = w.say(3, ME, "hello", { attachments: [photo] });
  load(room, [caption]);
  service.request.mockResolvedValueOnce({ status: 403, body: { message: "Access denied" } });
  await expect(patchAttachment(caption, photo, null)).rejects.toThrow("Access denied");
  expect(getMessage(room.id, caption.id)?.attachments).toEqual([photo]);
  service.request.mockResolvedValueOnce({ status: 200, body: { ...caption, attachments: [] } });
  await patchAttachment(caption, photo, null);
  expect(service.request).toHaveBeenLastCalledWith("PATCH", `/channels/${room.id}/messages/${caption.id}`, null, { attachments: [] });
  expect(getMessage(room.id, caption.id)).toMatchObject({ content: "hello", attachments: [] });
});

test.each(["sibling", "removed", "edited", "locked"])("reopening revalidates the selected file and rebuilds the attachment list: %s", async (state) => {
  const channel = getChannel(thread.id);
  assert(channel);
  const photo = image("leaf.jpg", 480, 270);
  const extra = image("lake.jpg", 480, 270);
  const own = new Writer(thread.id, null).say(1, ME, "link", { attachments: [photo] });
  load(channel, [own]);
  service.request.mockImplementationOnce(async () => {
    if (state === "locked") emit("THREAD_UPDATE", { ...thread, thread_metadata: { archived: true, locked: true } });
    else emit("MESSAGE_UPDATE", { channel_id: thread.id, id: own.id, attachments: state === "sibling" ? [extra, photo]
      : state === "removed" ? [extra] : [{ ...photo, description: "changed" }] });
    return { status: 200, body: { ...thread, thread_metadata: { archived: false } } };
  }).mockResolvedValueOnce({ status: 200, body: { ...own, attachments: [extra] } });
  const remove = patchAttachment(own, photo, null);
  if (state === "sibling") {
    await remove;
    expect(service.request).toHaveBeenLastCalledWith("PATCH", `/channels/${thread.id}/messages/${own.id}`, null, { attachments: [{ id: extra.id }] });
    expect(getMessage(thread.id, own.id)?.attachments).toEqual([extra]);
  } else {
    await expect(remove).rejects.toThrow();
    expect(service.request).toHaveBeenCalledExactlyOnceWith("PATCH", `/channels/${thread.id}`, null, { archived: false });
  }
});

test("a concurrent attachment edit cannot restore removed files or overwrite newer gateway state", async () => {
  const photo = image("day.jpg", 480, 270);
  const next = image("new.jpg", 640, 480);
  const own = new Writer(dm.id, null).say(2, ME, "hello", { attachments: [photo] });
  load(dm, [own]);
  const description = "b".repeat(1024);
  service.request.mockImplementationOnce(async () => {
    await Promise.resolve();
    emit("MESSAGE_UPDATE", { channel_id: dm.id, id: own.id, attachments: [next] });
    return { status: 200, body: { ...own, attachments: [{ ...photo, description }] } };
  });
  const saving = patchAttachment(own, photo, { description, spoiler: false });
  await expect(patchAttachment(own, photo, null)).rejects.toThrow("Please wait");
  await saving;
  expect(service.request).toHaveBeenCalledExactlyOnceWith("PATCH", `/channels/${dm.id}/messages/${own.id}`, null, { attachments: [{ id: photo.id, description, is_spoiler: false }] });
  expect(getMessage(dm.id, own.id)?.attachments).toEqual([next]);
});

test("marking an archived thread unread stops if it is locked again during the join", async () => {
  const channel = getChannel(thread.id);
  assert(channel);
  const target = new Writer(channel.id, null).say(2, "ada", "Hello");
  load(channel, [target]);
  service.request.mockResolvedValueOnce({ status: 200, body: { ...thread, thread_metadata: { archived: false } } });
  service.request.mockImplementationOnce(async () => {
    emit("THREAD_UPDATE", { ...thread, thread_metadata: { archived: true, locked: true } });
    return { status: 204 };
  });
  await markMessageUnread(channel, target.id);
  expect(service.request.mock.calls).toEqual([
    ["PATCH", `/channels/${channel.id}`, null, { archived: false }],
    ["POST", `/channels/${channel.id}/thread-members/@me`, { location: ["Mark Unread"] }, undefined],
  ]);
  expect(getReadState(channel.id).ackMessageId).toBeNull();
  expect(replyToMessage(target, false)).toBe(false);
});
