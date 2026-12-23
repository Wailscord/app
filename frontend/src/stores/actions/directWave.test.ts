import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, RelationshipType, type Channel, type User } from "@/discord/types";
import { idFromTimestamp } from "@/utils/snowflake";
import { MessageType } from "@/views/chat/constants";
import { getChannel } from "../channel";
import { emit } from "../dispatcher";
import { getMessages } from "../message";
import { getReadState } from "../readState";
import { directWave } from "./directWave";
import { ensureMessages, retrySend } from "./messages";

const send = vi.hoisted(() => vi.fn());
const fetchMessages = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { sendMessage: send, fetchMessages }, proxied: (s: string) => s }));

const now = new Date(2026, 0, 5, 9, 30).getTime();
const id = idFromTimestamp(now - 60_000);
const me: User = { id: "10", username: "local", avatar: null, global_name: null, discriminator: "0" };
const friend: User = { ...me, id: "20", username: "recipient" };
const accepted = { id: idFromTimestamp(now - 1000), channel_id: id, author: me, type: MessageType.FRIEND_REQUEST_ACCEPTED,
  content: "", mentions: [], mention_roles: [], mention_everyone: false };
const reply = { ...accepted, id: idFromTimestamp(now + 1000), type: MessageType.DEFAULT };
const open = vi.fn();

function ready(fields: Partial<Channel> = {}, type: number = RelationshipType.FRIEND) {
  const dm = { id, type: ChannelType.DM, recipient_ids: [friend.id], ...fields };
  emit("READY", { user: me, users: [friend], guilds: [], private_channels: [dm], session_id: "gateway", auth_session_id_hash: "account",
    relationships: [{ id: friend.id, type }], game_relationships: [{ id: friend.id, type: RelationshipType.FRIEND, application_id: "30" }] });
  return channel(dm.id);
}

function channel(channelId = id) {
  const dm = getChannel(channelId);
  assert(dm);
  return dm;
}

function available() {
  const wave = directWave(channel(), friend);
  assert(wave);
  return wave;
}

function history(...messages: unknown[]) {
  emit("LOAD_MESSAGES_SUCCESS", { channelId: id, messages, kind: "initial", limit: 50 });
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(now); });
afterEach(() => { emit("LOGOUT", null); vi.useRealTimers(); vi.resetAllMocks(); });

test("the absolute 21-day limit uses the channel snowflake, even with no messages or a recent cursor", async () => {
  for (const delta of [-1_814_400_000, 1_814_400_000]) {
    expect(directWave(ready({ id: idFromTimestamp(now + delta), flags: 8388608, last_message_id: accepted.id }), friend)).toBeUndefined();
    expect(directWave(ready({ id: idFromTimestamp(now + delta - Math.sign(delta)) }), friend)).toBeDefined();
  }
  expect(directWave(ready({ id: "bad" }), friend)).toBeUndefined();
  ready();
  const wave = available();
  vi.setSystemTime(now + 1_814_340_000);
  await wave(open);
  expect(open).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

test("game friends, ignored users, requests and ambiguous or non-personal channels cannot receive a wave", () => {
  for (const type of [RelationshipType.NONE, RelationshipType.BLOCKED, RelationshipType.INCOMING_REQUEST]) {
    expect(directWave(ready({}, type), friend)).toBeUndefined();
  }
  const excluded: Partial<Channel>[] = [
    { type: ChannelType.GROUP_DM }, { guild_id: "1" }, { parent_id: "1" }, { application_id: "1" },
    { is_message_request: true }, { is_spam: true }, { flags: 32 }, { flags: 1 << 26 }, { flags: 1 << 16 }, { flags: 1 << 19 },
    { recipient_ids: [friend.id, "30"] }, { recipient_ids: [me.id] }, { recipients: [friend, me] }, { recipients: [me] },
    { recipients: [{ ...friend, bot: true }] }, { recipients: [{ ...friend, system: true }] },
  ];
  for (const patch of excluded) expect(directWave(ready(patch), friend), JSON.stringify(patch)).toBeUndefined();
  const dm = ready();
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: friend.id });
  expect(directWave(dm, friend)).toBeUndefined();
  emit("RELATIONSHIP_UNIGNORE_USER_SUCCESS", { userId: friend.id });
  emit("PRESENCE_UPDATE", { user: { id: friend.id, bot: true } });
  expect(directWave(dm, friend)).toBeUndefined();
  expect(send).not.toHaveBeenCalled();
});

test("active safety warnings block the shortcut until dismissed or expired", () => {
  for (const warning of [{ type: 1 }, { type: 2 }, { type: 3 }, { type: 4 }, { type: 1, expiry: "bad" }]) {
    expect(directWave(ready({ safety_warnings: [warning] }), friend)).toBeUndefined();
  }
  const dm = ready({ safety_warnings: [{ type: 1, dismiss_timestamp: new Date(now - 1).toISOString() },
    { type: 1, expiry: new Date(now + 1).toISOString() }] });
  expect(directWave(dm, friend)).toBeUndefined();
  vi.advanceTimersByTime(1);
  expect(directWave(dm, friend)).toBeDefined();
});

test("only a single acceptance can explain a non-system cursor, and loaded conversations override the hint", () => {
  const dm = ready({ last_message_id: accepted.id });
  expect(directWave(dm, friend)).toBeUndefined();
  history(accepted);
  expect(directWave(dm, friend)).toBeDefined();
  getReadState(id).lastMessageId = reply.id;
  expect(directWave(dm, friend)).toBeUndefined();
  const system = ready({ flags: 8388608, last_message_id: accepted.id });
  expect(directWave(system, friend)).toBeDefined();
  history(accepted, { ...reply, type: MessageType.CALL, author: friend });
  expect(directWave(system, friend)).toBeDefined();
  history(accepted, { ...reply, type: MessageType.CALL });
  expect(directWave(system, friend)).toBeUndefined();
  history(accepted, { ...reply, author: friend });
  expect(directWave(system, friend)).toBeUndefined();
  ready({ flags: 8388608 });
  emit("MESSAGE_CREATE", { ...reply, author: friend });
  expect(directWave(channel(), friend)).toBeUndefined();
});

test.each(["blocked", "request", "safety", "closed", "reauth", "reconnect", "schedule", "message"])("rechecks %s on activation", async (reason) => {
  ready();
  const wave = available();
  switch (reason) {
    case "blocked": emit("RELATIONSHIP_UPDATE", { id: friend.id, type: RelationshipType.BLOCKED }); break;
    case "request": emit("CHANNEL_UPDATE", { id, is_message_request: true }); break;
    case "safety": emit("CHANNEL_UPDATE", { id, safety_warnings: [{ type: 1 }] }); break;
    case "closed": emit("CHANNEL_DELETE", { id }); break;
    case "reauth": emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" }); break;
    case "reconnect": emit("CONNECTION_CLOSED", {}); ready(); break;
    case "schedule": emit("USER_UPDATE", { id: me.id, restricted_schedule: { rules: [{ rule_id: "morning", enabled: true, days: [1],
      start_time: { hours: 9, minutes: 0 }, end_time: { hours: 10, minutes: 0 } }] } }); break;
    case "message": history(reply); break;
  }
  await wave(open);
  expect(open).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

test("navigation cannot transfer a click to a different login", async () => {
  ready();
  await available()(() => emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "new" }));
  expect(send).not.toHaveBeenCalled();
});

test("one explicit activation navigates and sends the fixed sticker once, including a gateway echo", async () => {
  ready();
  send.mockResolvedValueOnce({ status: 200, body: reply });
  const wave = available();
  expect(send).not.toHaveBeenCalled();
  const result = wave(open);
  const [optimistic] = getMessages(id);
  expect(optimistic.state).toBe("SENDING");
  expect(optimistic.pendingSend).toMatchObject({ account_id: me.id, nonce: optimistic.id, content: "", sticker_ids: ["749054660769218631"], location: "send_wave" });
  expect(directWave(channel(), friend)).toBeUndefined();
  const duplicate = wave(open);
  emit("MESSAGE_CREATE", { ...reply, nonce: optimistic.id });
  await Promise.all([result, duplicate]);
  expect(open).toHaveBeenCalledExactlyOnceWith(id);
  expect(send).toHaveBeenCalledExactlyOnceWith(id, optimistic.pendingSend);
  expect(getMessages(id).map((m) => m.id)).toEqual([reply.id]);
  expect(directWave(channel(), friend)).toBeUndefined();
});

test("a wave from the sidebar does not replace the first history page with only the pending sticker", async () => {
  ready({ flags: 8388608, last_message_id: accepted.id });
  send.mockResolvedValueOnce({ status: 429, body: {} });
  fetchMessages.mockResolvedValueOnce({ status: 200, body: [accepted] });
  await available()(open);
  await ensureMessages(id);
  expect(getMessages(id)).toMatchObject([{ id: accepted.id }, { state: "SEND_FAILED" }]);
  await ensureMessages(id);
  expect(fetchMessages).toHaveBeenCalledOnce();
});

test("a rate limit keeps one safe failed row, retrying only that nonce after the acceptance", async () => {
  ready({ last_message_id: accepted.id });
  history(accepted);
  send.mockResolvedValueOnce({ status: 429, body: { message: "private response" } }).mockResolvedValueOnce({ status: 200, body: reply });
  expect(await available()(open)).toBe("Whhv4w");
  const failed = getMessages(id)[1];
  expect(failed.state).toBe("SEND_FAILED");
  expect(JSON.stringify(failed)).not.toContain("private response");
  expect(directWave(channel(), friend)).toBeUndefined();
  await retrySend(failed);
  expect(send).toHaveBeenLastCalledWith(id, failed.pendingSend);
  expect(getMessages(id).map((m) => m.id)).toEqual([accepted.id, reply.id]);
});

test.each(["new session", "ignored", "new message", "warning"])("failed waves cannot be retried after %s", async (reason) => {
  ready();
  send.mockRejectedValueOnce(new Error("private bridge failure"));
  await available()(open);
  const [failed] = getMessages(id);
  expect(failed.state).toBe("SEND_FAILED");
  expect(JSON.stringify(failed)).not.toContain("private bridge failure");
  switch (reason) {
    case "new session": emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" }); break;
    case "ignored": emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: friend.id }); break;
    case "new message": emit("MESSAGE_CREATE", { ...reply, author: friend }); break;
    case "warning": emit("CHANNEL_UPDATE", { id, safety_warnings: [{ type: 1 }] }); break;
  }
  await retrySend(failed);
  expect(send).toHaveBeenCalledOnce();
});
