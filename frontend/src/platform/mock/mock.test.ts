import { afterEach, assert, expect, test, vi } from "vitest";
import type { Message, VoiceState } from "@/discord/types";
import emojiAssets from "@/markdown/emoji/assets.json";
import { Permissions } from "@/utils/permissions";
import type { ScheduledMessage } from "@/stores/scheduledMessages";
import { request, mockTransport } from "./index";
import { DMS } from "./fixtures/dms";
import { STICKER_PACKS } from "./fixtures/expression";
import { G } from "./fixtures/guilds";
import { ME, U } from "./fixtures/users";
import { buildMemberListUpdate, memberListRows } from "./memberList";
import { mockState } from "./state";
import { buildSnapshot } from "./snapshot";
import { on } from "./emitter";
import { commandResponse, mergeProto, sendMessage, uploadAttachments } from "./discord";
import { stopTypingSimulation } from "./gateway";
import { settingsProto } from "../../discord/proto";
import { react as reduceReaction, type ReactionEvent } from "@/stores/messageList";

const channelId = G.lounge.ch.general;

afterEach(() => { vi.useRealTimers(); stopTypingSimulation(); });

test("saved custom colors remain available after selecting a gradient preset", async () => {
  const state = mockState();
  const { settings, savedTheme } = state;
  const update = (appearance: unknown) => mockTransport.call("DiscordService", "UpdateUserSettings", [ME.id, { appearance }]);
  try {
    const theme = { colors: ["#222233", "#765432"], baseMix: 55, gradientAngle: 0 };
    await update({ theme: "LIGHT", clientThemeSettings: { customUserThemeSettings: theme } });
    await update({ theme: "DARKER", clientThemeSettings: { backgroundGradientPresetId: 20 } });
    expect(request("GET", "/users/@me/custom-themes", null, null).body).toEqual({
      custom_themes: [{ colors: theme.colors, base_theme: 2, base_mix: 55, gradient_angle: 0 }],
    });
  } finally {
    state.settings = settings;
    state.savedTheme = savedTheme;
  }
});

test("participant settings from another login cannot replace this account's audio preferences", async () => {
  const state = mockState();
  const original = state.settings;
  const patch = { audioContextSettings: { user: { [U.ada.id]: { volume: 100, muted: true } } } };
  try {
    await expect(mockTransport.call("DiscordService", "UpdateUserSettings", [U.ada.id, patch])).rejects.toThrow(/account changed/);
    expect(state.settings).toBe(original);
    await mockTransport.call("DiscordService", "UpdateUserSettings", [ME.id, patch]);
    expect(buildSnapshot(state).user_settings).toMatchObject(patch);
  } finally {
    state.settings = original;
  }
});

test("another login cannot read or overwrite the active account's favorite emoji", async () => {
  const state = mockState();
  const original = state.frecency;
  const patch = { favoriteEmojis: { emojis: ["heart"] } };
  try {
    await mockTransport.call("DiscordService", "UpdateFrecencySettings", [ME.id, patch]);
    await expect(mockTransport.call("DiscordService", "LoadFrecencySettings", [U.ada.id])).rejects.toThrow(/account changed/);
    await expect(mockTransport.call("DiscordService", "UpdateFrecencySettings", [U.ada.id, { favoriteEmojis: { emojis: [] } }])).rejects.toThrow(/account changed/);
    await expect(mockTransport.call("DiscordService", "LoadFrecencySettings", [ME.id])).resolves.toMatchObject(patch);
  } finally {
    state.frecency = original;
  }
});

function preserveChannel() {
  const s = mockState();
  const messages = s.messages.get(channelId)?.slice() ?? [];
  const channel = s.channels.get(channelId);
  const lastMessageId = channel?.last_message_id;
  const entry = s.readStates.get(channelId);
  const readState = entry != null ? { ...entry } : undefined;
  return () => {
    s.messages.set(channelId, messages);
    if (channel != null) channel.last_message_id = lastMessageId;
    if (readState != null) s.readStates.set(channelId, readState);
  };
}

test("personal bot replies arrive live but never enter channel history or a later history command", () => {
  const restore = preserveChannel();
  const events: Message[] = [];
  const off = on("discord:dispatch", (event) => {
    const { t, d } = event as { t: string; d: Message };
    if (t === "MESSAGE_CREATE") events.push(d);
  });
  try {
    const last = mockState().channels.get(channelId)?.last_message_id;
    commandResponse(channelId, "1", undefined, { id: "2", type: 1, name: "echo", options: [
      { name: "message", type: 3, value: "private result" }, { name: "private", type: 5, value: true },
    ] });
    expect(events[0]).toMatchObject({ content: "private result", flags: 64 });
    expect(mockState().channels.get(channelId)?.last_message_id).toBe(last);
    expect(JSON.stringify(buildSnapshot(mockState()))).not.toContain("private result");
    commandResponse(channelId, "3", undefined, { id: "4", type: 1, name: "tools", options: [{ name: "history", type: 1 }] });
    expect(events[1].content).not.toContain("private result");
    const page = request("GET", `/channels/${channelId}/messages`, null, null).body as Message[];
    expect(page[0].id).toBe(events[1].id);
    expect(page.filter((m) => ((m.flags ?? 0) & 64) !== 0)).toEqual([]);
  } finally { off(); restore(); }
});

test("DM search finds text inside a bot card without indexing the button payload", () => {
  const path = `/channels/${DMS.pingu.id}/messages/search`;
  const hits = request("GET", path, { content: ["Lounge voice channel"] }, null).body;
  expect(hits).toMatchObject({ total_results: 1, messages: [[{ content: "", flags: 32768, hit: true }]] });
  expect(request("GET", path, { content: ["role:events"] }, null).body).toMatchObject({ total_results: 0 });
});

test("message search accepts any included type but vetoes excluded types", () => {
  const path = `/guilds/${G.lounge.id}/messages/search`;
  const filters = { channel_id: [channelId], has: ["poll", "snapshot"] };
  expect(request("GET", path, filters, null).body).toMatchObject({ total_results: 2, messages: [
    [{ author: { id: U.gus.id } }], [{ poll: { question: { text: "Which theme should be the default?" } } }],
  ] });
  expect(request("GET", path, { ...filters, has: [...filters.has, "-poll"] }, null).body).toMatchObject({ total_results: 1, messages: [[{ author: { id: U.gus.id } }]] });
});

test("message search applies author exclusions, filenames and host boundaries", () => {
  const path = `/channels/${channelId}/messages/search`;
  const file = { attachment_extension: ["MP3"], attachment_filename: ["roar"], author_type: ["-bot"] };
  expect(request("GET", path, file, null).body).toMatchObject({ total_results: 1, messages: [[{ author: { id: U.lena.id } }]] });
  expect(request("GET", path, { ...file, attachment_filename: ["recording"] }, null).body).toMatchObject({ total_results: 0 });
  expect(request("GET", path, { content: ["Pong!"], author_type: ["-bot"] }, null).body).toMatchObject({ total_results: 0 });
  const query = { content: ["wailsapp/wails"], link_hostname: ["github.com"] };
  expect(request("GET", path, query, null).body).toMatchObject({ total_results: 1 });
  expect(request("GET", path, { ...query, link_hostname: ["hub.com"] }, null).body).toMatchObject({ total_results: 0 });
});

test("GET messages pages before and after without duplicates or skipped boundary messages", () => {
  const all = mockState().messages.get(channelId) ?? [];
  const latest = request("GET", `/channels/${channelId}/messages?limit=20`, null, null).body as Message[];
  expect(latest.map((m) => m.id)).toEqual(all.slice(-20).map((m) => m.id).toReversed());
  const oldest = latest.at(-1);
  if (oldest == null) throw new Error("The latest fixture page is empty");
  const before = request("GET", `/channels/${channelId}/messages`, { before: [oldest.id], limit: ["20"] }, null).body as Message[];
  expect(before.map((m) => m.id)).toEqual(all.slice(-40, -20).map((m) => m.id).toReversed());
  const after = request("GET", `/channels/${channelId}/messages`, { after: [before[0].id], limit: ["20"] }, null).body as Message[];
  expect(after.map((m) => m.id)).toEqual(latest.map((m) => m.id));
  expect(request("GET", `/channels/${channelId}/messages`, { before: [all[0].id] }, null).body).toEqual([]);
});

test("around pages include the requested message and fill the page near either edge", () => {
  const all = mockState().messages.get(channelId) ?? [];
  for (const i of [0, Math.floor(all.length / 2), all.length - 1]) {
    const page = request("GET", `/api/v9/channels/${channelId}/messages`, { around: [all[i].id], limit: ["30"] }, null).body as Message[];
    expect(page).toHaveLength(30);
    expect(page.some((m) => m.id === all[i].id)).toBe(true);
    expect(page.every((m, j) => j === 0 || BigInt(page[j - 1].id) > BigInt(m.id))).toBe(true);
  }
});

test("member SYNC ranges preserve header and member indices across page boundaries", () => {
  const g = G.lounge;
  const channel = mockState().channels.get(g.ch.general);
  const full = memberListRows(g, channel);
  const update = buildMemberListUpdate(g, "everyone", channel, [[0, 9], [10, 29], [100, 199]]);
  expect(update.ops[0].items).toEqual(full.rows.slice(0, 10));
  expect(update.ops[1].items).toEqual(full.rows.slice(10, 30));
  expect(update.ops[2].items).toEqual(full.rows.slice(100, 200));
  expect(full.rows[0]).toEqual({ group: { id: g.role.Admin, count: 1 } });
  expect(update.groups.some((g) => g.id === "offline")).toBe(false);
  expect(update.online_count).toBe(full.rows.filter((r) => "member" in r).length);
  expect(update.groups.reduce((n, g) => n + g.count + 1, 0)).toBe(full.rows.length);
});

test("small member lists include offline members, private lists exclude members without VIEW_CHANNEL", () => {
  const small = memberListRows(G.rust, mockState().channels.get(G.rust.ch.general));
  expect(small.groups.at(-1)?.id).toBe("offline");
  expect(small.rows.at(-1)).toMatchObject({ member: { user: { id: U.otto.id }, presence: { status: "offline" } } });
  const staff = memberListRows(G.lounge, mockState().channels.get(G.lounge.ch.staff));
  expect(staff.rows.flatMap((r) => "member" in r ? [r.member.user.id] : []).toSorted()).toEqual([U.nova.id, U.milo.id, U.ada.id].toSorted());
});

test("snapshot uses deduplicated READY references and newest-first message caches", () => {
  const s = buildSnapshot(mockState());
  const users = s.users as { id: string }[];
  const ids = new Set([ME.id, ...users.map((u) => u.id)]);
  for (const c of s.private_channels as { recipient_ids: string[]; recipients?: unknown }[]) {
    expect(c.recipients).toBeUndefined();
    expect(c.recipient_ids.every((id) => ids.has(id))).toBe(true);
  }
  const cached = s.cached_messages as Record<string, Message[]>;
  expect(cached[channelId][0].id).toBe(mockState().messages.get(channelId)?.at(-1)?.id);
  expect((s.merged_members as unknown[][]).length).toBe((s.guilds as unknown[]).length);
});

async function openVoice(mode: "joined" | "manager") {
  vi.resetModules();
  vi.stubGlobal("location", new URL(`http://localhost/?mock&voice=${mode}`));
  try {
    const [{ request }, { appCall }, { G: { lounge } }, { gatewaySend }, { on }, { ME }] = await Promise.all([
      import("./index"), import("./app"), import("./fixtures/guilds"), import("./gateway"), import("./emitter"), import("./fixtures/users"),
    ]);
    appCall("Boot", []);
    const launch = appCall("TakeDesktopLink", [ME.id]);
    const snapshot = appCall("Snapshot", []) as { session_id: string; guilds: { id: string; voice_states: VoiceState[] }[] };
    const self = snapshot.guilds.find((g) => g.id === lounge.id)?.voice_states.find((v) => v.user_id === ME.id);
    const events: unknown[] = [];
    on("discord:dispatch", (event) => events.push(event));
    const put = (id: string, status: unknown) => request("PUT", `/channels/${id}/voice-status`, null, { status });
    const info = () => gatewaySend(43, { guild_id: lounge.id, fields: ["status", "voice_start_time"] });
    return { lounge, launch, self, sessionId: snapshot.session_id, put, info, events };
  } finally {
    vi.unstubAllGlobals();
  }
}

test("channel info lists visible guild voice channels and reflects status edits and clears", async () => {
  const { lounge, launch, self, sessionId, put, info, events } = await openVoice("joined");
  const { vc_general: id, vc_gaming: gaming, afk } = lounge.ch;
  expect(launch).toBe(`/channels/${lounge.id}/${lounge.ch.general}`);
  expect(self).toMatchObject({ channel_id: id, session_id: sessionId });
  const hidden = lounge.channels.find((c) => c.id === afk);
  assert.isDefined(hidden);
  hidden.permission_overwrites = [{ id: lounge.id, type: 0, allow: "0", deny: String(Permissions.VIEW_CHANNEL) }];
  const status = "\u{1D11E}".repeat(250);
  expect(put(id, status)).toEqual({ status: 204, body: null });
  info();
  expect(put(id, "").status).toBe(204);
  info();
  const update = (status: string | null) => expect.objectContaining({ t: "VOICE_CHANNEL_STATUS_UPDATE", d: { guild_id: lounge.id, id, status } });
  const result = (status: string | null) => expect.objectContaining({
    t: "CHANNEL_INFO",
    d: { guild_id: lounge.id, channels: [
      { id, status, voice_start_time: expect.any(Number) },
      { id: gaming, status: expect.stringMatching(/\*\*.+\*\*/), voice_start_time: expect.any(Number) },
    ] },
  });
  expect(events).toEqual([update(status), result(status), update(null), result(null)]);
});

test("voice status rejects wrong channel types, invalid text and missing joined permissions", async () => {
  const { lounge, put, events } = await openVoice("joined");
  const id = lounge.ch.vc_general;
  const channel = lounge.channels.find((c) => c.id === id);
  assert.isDefined(channel);
  for (const target of [lounge.ch.general, lounge.ch.stage]) expect(put(target, "Playing").status).toBe(400);
  for (const status of [null, 123, "a\nb", "a\rb", "\u{1D11E}".repeat(250) + "!"]) expect(put(id, status).status).toBe(400);
  expect(put(lounge.ch.vc_gaming, "").status).toBe(403);
  for (const bit of [Permissions.VIEW_CHANNEL, Permissions.CONNECT, Permissions.SET_VOICE_CHANNEL_STATUS]) {
    channel.permission_overwrites = [{ id: lounge.id, type: 0, allow: "0", deny: String(bit) }];
    expect(put(id, "Playing").status).toBe(403);
  }
  expect(events).toEqual([]);
});

test("off-channel managers can only clear an existing status with guild and channel access", async () => {
  const { lounge, self, put, events } = await openVoice("manager");
  expect(self).toBeUndefined();
  const id = lounge.ch.vc_gaming;
  const channel = lounge.channels.find((c) => c.id === id);
  assert.isDefined(channel);
  expect(put(id, "Replacement").status).toBe(403);
  for (const bit of [Permissions.VIEW_CHANNEL, Permissions.MANAGE_CHANNELS]) {
    channel.permission_overwrites = [{ id: lounge.id, type: 0, allow: "0", deny: String(bit) }];
    expect(put(id, "").status).toBe(403);
  }
  channel.permission_overwrites = [{ id: lounge.id, type: 0, allow: String(Permissions.MANAGE_CHANNELS), deny: String(Permissions.CONNECT) }];
  const role = lounge.roles.find((r) => r.id === lounge.role.Contributors);
  assert.isDefined(role);
  const permissions = role.permissions;
  role.permissions = "0";
  expect(put(id, "").status).toBe(403);
  role.permissions = permissions;
  expect(put(id, "").status).toBe(204);
  expect(put(id, "").status).toBe(403);
  expect(events).toEqual([expect.objectContaining({ t: "VOICE_CHANNEL_STATUS_UPDATE", d: { guild_id: lounge.id, id, status: null } })]);
});

test("a sent sticker keeps its own ID even when names repeat", async () => {
  vi.useFakeTimers();
  const restore = preserveChannel();
  const pack = STICKER_PACKS[1];
  const sticker = pack.stickers[0];
  try {
    const sending = sendMessage(channelId, { content: "", sticker_ids: [sticker.id] });
    await vi.advanceTimersByTimeAsync(300);
    const message = (await sending).body as Message;
    const item = message.sticker_items?.[0];
    expect(item?.name).toBe(sticker.name);
    expect(item?.id).toBe(sticker.id);
  } finally { restore(); }
});

test("sending echoes a MESSAGE_CREATE with the optimistic nonce and a reply for !ping", async () => {
  vi.useFakeTimers();
  const restore = preserveChannel();
  const events: { t: string; d: Message }[] = [];
  const off = on("discord:dispatch", (e) => events.push(e as { t: string; d: Message }));
  try {
    const pending = sendMessage(channelId, { content: "!ping", nonce: "test-nonce" });
    await vi.advanceTimersByTimeAsync(299);
    expect(events).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    const res = await pending;
    expect(res.status).toBe(200);
    expect(events[0]).toMatchObject({ t: "MESSAGE_CREATE", d: { nonce: "test-nonce", author: { id: ME.id } } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(events[1]).toMatchObject({ t: "MESSAGE_CREATE", d: { author: { id: U.pingu.id }, referenced_message: { nonce: "test-nonce" } } });
  } finally { off(); restore(); }
});

test("poll voting uses the client's answer_ids body and replaces the current vote", () => {
  const pollMessage = mockState().messages.get(channelId)?.find((m) => m.poll != null);
  if (pollMessage?.poll == null) throw new Error("Missing poll fixture");
  const original = structuredClone(pollMessage.poll);
  try {
    const res = request("PUT", `/channels/${channelId}/polls/${pollMessage.id}/answers/@me`, null, { answer_ids: [2] });
    expect(res.status).toBe(204);
    expect(pollMessage.poll.results?.answer_counts).toEqual([
      { id: 1, count: 13, me_voted: false },
      { id: 2, count: 10, me_voted: true },
      { id: 3, count: 2, me_voted: false },
    ]);
    request("DELETE", `/channels/${channelId}/polls/${pollMessage.id}/answers/@me`, null, {});
    expect(pollMessage.poll.results?.answer_counts.find((a) => a.id === 2)).toEqual({ id: 2, count: 9, me_voted: false });
  } finally { pollMessage.poll = original; }
});

test("own reaction removal is not counted twice when the gateway echoes the optimistic change", () => {
  const message = mockState().messages.get(channelId)?.find((m) => m.content === "new wallpaper");
  const reaction = message?.reactions?.[0];
  if (message == null || reaction == null) throw new Error("Missing own-reaction fixture");
  const original = structuredClone(message.reactions);
  const emoji = reaction.emoji;
  let current = reduceReaction(structuredClone(message), { user_id: ME.id, emoji, type: 0 }, false, ME.id);
  const off = on("discord:dispatch", (raw) => {
    const event = raw as { t: string; d: ReactionEvent };
    if (event.t === "MESSAGE_REACTION_REMOVE") current = reduceReaction(current, event.d, false, ME.id);
  });
  try {
    request("DELETE", `/channels/${channelId}/messages/${message.id}/reactions/${encodeURIComponent(emoji.name ?? "")}/0/@me`, null, null);
    expect(current.reactions?.[0]).toMatchObject({ count: 8, me: false, count_details: { normal: 8, burst: 3 } });
    expect(message.reactions?.[0]).toMatchObject({ count: 8, me: false, count_details: { normal: 8, burst: 3 } });
  } finally { off(); message.reactions = original; }
});

test("favorite GIF map removals replace map entries without dropping sibling settings", () => {
  const merged = mergeProto(
    { favoriteGifs: { gifs: { removed: { src: "old.gif" } }, hideTooltip: true }, emojiFrecency: { emojis: {} } },
    { favoriteGifs: { gifs: {} } },
  );
  expect(merged).toEqual({ favoriteGifs: { gifs: {}, hideTooltip: true }, emojiFrecency: { emojis: {} } });
});

test("replacing custom status text drops the old emoji but keeps status visibility", () => {
  const merged = mergeProto(
    { status: { status: "idle", customStatus: { text: "lunch", emojiId: "123" } } },
    { status: { customStatus: { text: "back" } } },
  );
  expect(merged.status).toEqual({ status: "idle", customStatus: { text: "back" } });
});

test("scheduled replies stay out of history until send now, preserving edits and uploads", async () => {
  vi.useFakeTimers();
  const restore = preserveChannel();
  const s = mockState();
  const path = "/users/@me/scheduled-messages";
  const history = s.messages.get(channelId) ?? [];
  const target = history.at(-1);
  if (!target) throw new Error("Missing reply target");
  const message_reference = { channel_id: channelId, message_id: target.id };
  const attachments = uploadAttachments(channelId, [{ name: "notes.txt", data: "YWJj" }]);
  const scheduled_timestamp = new Date(Date.now() + 600_000).toISOString();
  try {
    const created = request("POST", path, null, { channel_id: channelId, content: "draft", scheduled_timestamp, message_reference, attachments });
    const scheduled = created.body as ScheduledMessage;
    const item = `${path}/${scheduled.scheduled_message_id}`;
    expect(created.body).toMatchObject({
      attachment_uploads: attachments,
      message_preview: { type: 19, referenced_message: { id: target.id }, attachments: [{ filename: "notes.txt" }] },
    });
    const later = new Date(Date.now() + 86_400_000).toISOString();
    expect(request("PATCH", item, null, { content: "edited", scheduled_timestamp: later, flags: 4096 }).status).toBe(200);
    expect(request("PATCH", item, null, { content: "lost", scheduled_timestamp: "invalid" }).status).toBe(400);
    expect(request("GET", path, null, null).body).toMatchObject([{
      send_at_timestamp: later, create_args: { content: "edited" }, message_preview: { content: "edited", timestamp: later },
    }]);
    expect(history.at(-1)).toBe(target);
    expect(request("POST", `${item}/send`, null, null).status).toBe(204);
    expect(request("POST", `${item}/send`, null, null).status).toBe(404);
    expect(request("GET", path, null, null).body).toEqual([]);
    expect(history.slice(-2)).toMatchObject([{ id: target.id }, {
      content: "edited", flags: 4096, referenced_message: { id: target.id }, attachments: [{ filename: "notes.txt" }],
    }]);
    await vi.advanceTimersByTimeAsync(300);
  } finally { s.scheduledMessages.clear(); restore(); }
});

test("scheduled polls respect the time window, account limit and cancellation", () => {
  vi.useFakeTimers();
  const path = "/users/@me/scheduled-messages";
  const s = mockState();
  const tier = ME.premium_type;
  const latest = s.messages.get(channelId)?.at(-1);
  const schedule = (delay: number) => request("POST", path, null, {
    channel_id: channelId, scheduled_timestamp: new Date(Date.now() + delay).toISOString(),
    poll: { question: { text: "When?" }, answers: [{ poll_media: { text: "Now" } }, { poll_media: { text: "Later" } }], duration: 1, allow_multiselect: false, layout_type: 1 },
  });
  const max = 8 * 86_400_000;
  try {
    ME.premium_type = 0;
    expect(schedule(599_999).status).toBe(400);
    expect(schedule(max + 1).status).toBe(400);
    const created = schedule(max).body as ScheduledMessage;
    expect(Date.parse(created.message_preview.poll?.expiry ?? "")).toBe(Date.now() + max + 3_600_000);
    expect(schedule(max)).toMatchObject({ status: 400, body: { code: 640003 } });
    expect(request("DELETE", `${path}/${created.scheduled_message_id}`, null, null).status).toBe(204);
    expect(request("GET", path, null, null).body).toEqual([]);
    expect(s.messages.get(channelId)?.at(-1)).toBe(latest);
  } finally { ME.premium_type = tier; s.scheduledMessages.clear(); }
});

test("a failed send stays queued and counts toward the Nitro limit until canceled", () => {
  vi.useFakeTimers();
  const restore = preserveChannel();
  const s = mockState();
  const path = "/users/@me/scheduled-messages";
  const target = s.messages.get(channelId)?.at(-1);
  if (!target) throw new Error("Missing reply target");
  const tier = ME.premium_type;
  const body = {
    channel_id: channelId, content: "follow up", scheduled_timestamp: new Date(Date.now() + 3_600_000).toISOString(),
    message_reference: { channel_id: channelId, message_id: target.id },
  };
  try {
    ME.premium_type = 2;
    for (let i = 0; i < 25; i++) expect(request("POST", path, null, body).status).toBe(200);
    const [first] = request("GET", path, null, null).body as ScheduledMessage[];
    const item = `${path}/${first.scheduled_message_id}`;
    request("DELETE", `/channels/${channelId}/messages/${target.id}`, null, null);
    expect(request("POST", `${item}/send`, null, null)).toMatchObject({ status: 404, body: { code: 10008 } });
    expect(request("GET", path, null, null).body).toContainEqual({ ...first, state: 5 });
    expect(request("POST", path, null, body)).toMatchObject({ status: 400, body: { code: 640003 } });
    expect(request("DELETE", item, null, null).status).toBe(204);
    expect(request("POST", path, null, { ...body, message_reference: undefined }).status).toBe(200);
  } finally { ME.premium_type = tier; s.scheduledMessages.clear(); restore(); }
});

test("REST poll creation assigns answer IDs and computes the expiry", async () => {
  vi.useFakeTimers();
  const restore = preserveChannel();
  try {
    const res = request("POST", `/channels/${channelId}/messages`, null, {
      content: "", nonce: "poll-test", tts: false, flags: 0,
      poll: { question: { text: "Which release day?" }, answers: [{ poll_media: { text: "Friday" } }, { poll_media: { text: "Saturday" } }], duration: 24, allow_multiselect: true, layout_type: 1 },
    });
    const message = res.body as Message;
    expect(message.poll).toMatchObject({
      question: { text: "Which release day?" }, allow_multiselect: true,
      answers: [{ answer_id: 1, poll_media: { text: "Friday" } }, { answer_id: 2, poll_media: { text: "Saturday" } }],
    });
    expect(Date.parse(message.poll?.expiry ?? "") - Date.now()).toBe(86_400_000);
    const path = `/channels/${channelId}/polls/${message.id}`;
    expect(request("PUT", `${path}/answers/@me`, null, { answer_ids: [2] }).status).toBe(204);
    expect(request("POST", `${path}/expire`, null, null).status).toBe(200);
    await vi.advanceTimersByTimeAsync(300);
    const saved = mockState().messages.get(channelId)?.filter((m) => m.id === message.id);
    expect(saved).toMatchObject([{ poll: {
      question: { text: "Which release day?" },
      results: { is_finalized: true, answer_counts: [{ count: 0 }, { count: 1, me_voted: true }] },
    } }]);
  } finally { restore(); }
});

test("a name search finds archived posts before browsing the archive and sorts before paging", () => {
  const parent = G.lounge.ch.help;
  const state = mockState();
  const path = `/channels/${parent}/threads/search`;
  const existing = new Set(state.channels.keys());
  try {
    expect(request("GET", path, { name: ["feedback"] }, null).body).toMatchObject({
      threads: [{ name: "Old build feedback", thread_metadata: { archived: true } }],
    });
    const first = { archived: ["true"], sort_by: ["creation_time"], sort_order: ["asc"], limit: ["1"] };
    expect(request("GET", path, first, null).body).toMatchObject({ threads: [{ name: "Question about themes" }], has_more: true });
    expect(request("GET", path, { ...first, offset: ["1"] }, null).body).toMatchObject({ threads: [{ name: "Resolved login issue" }] });
    expect(request("GET", path, { name: ["feedback"], archived: ["false"] }, null).body).toMatchObject({ threads: [] });
  } finally {
    for (const [id, channel] of state.channels) {
      if (channel.parent_id !== parent || existing.has(id)) continue;
      state.channels.delete(id);
      state.guildOf.delete(id);
      state.messages.delete(id);
    }
  }
});

test("thread member counts and previews survive repeated leave and join requests", () => {
  const guild = mockState().guildOf.get(channelId);
  const thread = guild?.threads.find((t) => t.parent_id === channelId && t.member_ids_preview?.includes(ME.id));
  assert.isDefined(thread);
  assert.isDefined(thread.member_count);
  assert.isDefined(thread.member_ids_preview);
  const original = { member: thread.member, member_count: thread.member_count, member_ids_preview: thread.member_ids_preview };
  const path = `/channels/${thread.id}`;
  try {
    for (const method of ["DELETE", "DELETE", "POST", "PUT"]) {
      expect(request(method, `${path}/thread-members/@me`, null, null).status).toBe(204);
      const left = method === "DELETE";
      expect(request("GET", path, null, null).body).toMatchObject({
        member_count: left ? original.member_count - 1 : original.member_count,
        member_ids_preview: left ? original.member_ids_preview.filter((id) => id !== ME.id) : original.member_ids_preview,
      });
    }
  } finally { Object.assign(thread, original); }
});

test("creating a thread without a message does not inject a blank starter", () => {
  const g = G.lounge;
  const s = mockState();
  const res = request("POST", `/channels/${channelId}/threads`, null, { name: "Empty thread fixture", type: 11, auto_archive_duration: 1440 });
  const created = res.body as { id: string; last_message_id: string | null };
  try {
    expect(created.last_message_id).toBeNull();
    expect(request("GET", `/channels/${created.id}/messages`, null, null).body).toEqual([]);
  } finally {
    g.threads = g.threads.filter((c) => c.id !== created.id);
    s.channels.delete(created.id);
    s.guildOf.delete(created.id);
    s.messages.delete(created.id);
  }
});

test("notes sync to the profile", () => {
  const id = U.nova.id;
  const notes = mockState().notes;
  const previous = notes.get(id);
  const path = `/users/@me/notes/${id}`;
  const events: unknown[] = [];
  const off = on("discord:dispatch", (e) => events.push(e));
  try {
    request("PUT", path, null, { note: "private text" });
    expect(events[0]).toMatchObject({ t: "USER_NOTE_UPDATE", d: { id, note: "private text" } });
    expect(request("GET", path, null, null).body).toMatchObject({ note_user_id: id, note: "private text" });
    request("PUT", path, null, { note: "" });
    expect(events.at(-1)).toMatchObject({ t: "USER_NOTE_UPDATE", d: { id, note: null } });
    expect(request("GET", path, null, null).status).toBe(404);
  } finally {
    off();
    if (previous == null) notes.delete(id);
    else notes.set(id, previous);
  }
});

test("settings encode the Go schema's field numbers and enum values", () => {
  expect(settingsProto({ appearance: { theme: "LIGHT", developerMode: true } })).toBe("agQIAhAB");
});

test.each([
  ["1f44d", "\u{1f44d}"],
  ["1f44d-1f3fd", "\u{1f44d}\u{1f3fd}"],
  ["1f469-200d-1f4bb", "\u{1f469}\u200d\u{1f4bb}"],
  ["2764", "\u2764\ufe0f"],
  ["31-20e3", "1\ufe0f\u20e3"],
] as const)("offline emoji assets preserve the glyph for %s", (code, glyph) => {
  const url = new URL(`https://discord.com/assets/${emojiAssets[code]}.svg`);
  const image = decodeURIComponent(mockTransport.media(url));
  expect(image).toContain(`>${glyph}</text>`);
  expect(image).not.toContain("https://");
});

test("mock media is generated locally without leaking Discord or third-party URLs", () => {
  for (const url of ["https://discord.com/assets/18e336a74a159cfd.png", "https://cdn.discordapp.com/emojis/123456789012345678.webp", "https://picsum.photos/seed/photo/640/480"]) {
    const local = mockTransport.media(new URL(url));
    expect(local.startsWith("data:image/svg+xml,")).toBe(true);
    expect(decodeURIComponent(local)).not.toContain("https://");
  }
});
