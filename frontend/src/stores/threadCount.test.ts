import { afterEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel, type User } from "@/discord/types";
import { Permissions } from "@/utils/permissions";
import { MessageFlags, MessageType } from "@/views/chat/constants";
import { emit, getChannel, getMessages, getThreadMessageCount, putChannel } from "./index";
import { batch } from "./core";
import type { ClientMessage } from "./message";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (url: string) => url }));

const user: User = { id: "1", username: "owner", discriminator: "0", avatar: null, global_name: null };
const parent: Channel = { id: "110", guild_id: "100", type: ChannelType.GUILD_FORUM };
const post: Channel = {
  id: "120", guild_id: "100", parent_id: parent.id, type: ChannelType.PUBLIC_THREAD,
  message_count: 0, last_message_id: "120", owner_id: user.id,
};

function ready(active: Channel = post, parentType = parent.type, userId = user.id) {
  emit("READY", {
    user: { ...user, id: userId },
    guilds: [{
      id: "100", channels: [{ ...parent, type: parentType }], threads: [active],
      roles: [{ id: "100", permissions: String(Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY) }],
      members: [{ user: { ...user, id: userId }, roles: [] }],
    }],
  });
}

function message(id: string, patch: Partial<ClientMessage> = {}): ClientMessage {
  return {
    id, channel_id: post.id, guild_id: "100", author: user, content: "reply",
    timestamp: "2026-01-01T00:00:00.000Z", edited_timestamp: null, tts: false,
    mention_everyone: false, mentions: [], mention_roles: [], attachments: [], embeds: [],
    pinned: false, type: MessageType.DEFAULT, ...patch,
  };
}

afterEach(() => emit("LOGOUT", null));

test.each(["array", "items", "writes"])("initializes %s snapshots from raw message_count without changing hidden fields", (shape) => {
  const active = { ...post, message_count: 7, total_message_sent: 80, hidden_thread_data: { marker: true } };
  const channels = [parent, active];
  emit("READY", {
    user, guilds: [{ id: "100", channels: shape === "array" ? channels : { [shape]: channels } }],
  });
  expect(getThreadMessageCount(post.id)).toBe(7);
  expect(getChannel(post.id)).toMatchObject(active);
  emit("MESSAGE_CREATE", message("130"));
  expect(getThreadMessageCount(post.id)).toBe(8);
  expect(getChannel(post.id)?.message_count).toBe(7);
  expect(getChannel(post.id)?.total_message_sent).toBe(80);
  expect(getChannel(post.id)?.hidden_thread_data).toEqual({ marker: true });
});

test("metadata without message_count never substitutes total_message_sent", () => {
  ready({ ...post, message_count: undefined, total_message_sent: 50 });
  expect(getThreadMessageCount(post.id)).toBe(0);
  expect(getThreadMessageCount(parent.id)).toBe(0);
  expect(getThreadMessageCount("missing")).toBe(0);
  putChannel({ ...post, id: "125", message_count: 4, last_message_id: "125" });
  expect(getThreadMessageCount("125")).toBe(4);
  emit("MESSAGE_CREATE", message("135", { channel_id: "125" }));
  expect(getThreadMessageCount("125")).toBe(5);
});

test.each([ChannelType.GUILD_FORUM, ChannelType.GUILD_MEDIA])("forum/media %s excludes its first message and thread starter system messages", (type) => {
  ready({ ...post, last_message_id: null }, type);
  emit("MESSAGE_CREATE", message(post.id));
  emit("MESSAGE_CREATE", message("130", { type: MessageType.THREAD_STARTER_MESSAGE }));
  expect(getThreadMessageCount(post.id)).toBe(0);
  emit("MESSAGE_CREATE", message("131"));
  expect(getThreadMessageCount(post.id)).toBe(1);
  emit("MESSAGE_DELETE", { channel_id: post.id, id: post.id });
  expect(getThreadMessageCount(post.id)).toBe(1);
  emit("MESSAGE_DELETE", { channel_id: post.id, id: "131" });
  expect(getThreadMessageCount(post.id)).toBe(0);
});

test.each([ChannelType.PUBLIC_THREAD, ChannelType.PRIVATE_THREAD, ChannelType.ANNOUNCEMENT_THREAD])("normal thread %s counts actual messages, including its non-system initial message", (type) => {
  ready({ ...post, type, last_message_id: null }, ChannelType.GUILD_TEXT);
  emit("MESSAGE_CREATE", message(post.id));
  emit("MESSAGE_CREATE", message("130", { type: MessageType.THREAD_STARTER_MESSAGE }));
  emit("MESSAGE_CREATE", message("131", { type: MessageType.REPLY }));
  expect(getThreadMessageCount(post.id)).toBe(2);
});

test("the media thread channel type also counts replies", () => {
  ready({ ...post, type: ChannelType.MEDIA_THREAD }, ChannelType.GUILD_MEDIA);
  emit("MESSAGE_CREATE", message("130"));
  emit("MESSAGE_CREATE", message("131"));
  expect(getThreadMessageCount(post.id)).toBe(2);
});

test.each(["REST first", "gateway first"])("optimistic sends count once across real and duplicate echoes (%s)", (order) => {
  ready();
  const pending = message("900", { nonce: "900", state: "SENDING" });
  emit("MESSAGE_CREATE_OPTIMISTIC", pending);
  expect(getThreadMessageCount(post.id)).toBe(0);
  const rest = message("130", { nonce: "900" });
  const gateway = { ...rest };
  const echoes = order === "REST first" ? [rest, gateway] : [gateway, rest];
  batch(() => {
    for (const echo of echoes) emit("MESSAGE_CREATE", echo);
    emit("MESSAGE_CREATE", { ...rest });
  });
  expect(getThreadMessageCount(post.id)).toBe(1);
  expect(getMessages(post.id).map((m) => m.id)).toEqual(["130"]);
  emit("MESSAGE_CREATE", message("131"));
  emit("MESSAGE_CREATE", { ...rest });
  expect(getThreadMessageCount(post.id)).toBe(2);
});

test("unopened threads deduplicate real creates without needing a message history cache", () => {
  ready();
  emit("MESSAGE_CREATE", message("140"));
  emit("MESSAGE_CREATE", message("135"));
  emit("MESSAGE_CREATE", message("140"));
  emit("MESSAGE_CREATE", message("135"));
  expect(getMessages(post.id)).toEqual([]);
  expect(getThreadMessageCount(post.id)).toBe(2);
});

test("skips optimistic, push, send-option and ephemeral creates", () => {
  ready();
  for (const patch of [
    { state: "SENDING" as const }, { optimistic: true }, { isPushNotification: true },
    { sendMessageOptions: {} }, { flags: MessageFlags.EPHEMERAL },
  ]) emit("MESSAGE_CREATE", message("130", patch));
  expect(getThreadMessageCount(post.id)).toBe(0);
  emit("MESSAGE_CREATE", message("130"));
  expect(getThreadMessageCount(post.id)).toBe(1);
});

test("snapshot echoes do not increment but genuinely out-of-order new creates do", () => {
  ready({ ...post, message_count: 5, last_message_id: "150" });
  emit("MESSAGE_CREATE", message("149"));
  emit("MESSAGE_CREATE", message("150"));
  emit("MESSAGE_CREATE", message("170"));
  emit("MESSAGE_CREATE", message("160"));
  emit("MESSAGE_CREATE", message("170"));
  expect(getThreadMessageCount(post.id)).toBe(7);
});

test("a bounded replay window rejects evicted echoes while retaining out-of-order creates above its floor", () => {
  ready();
  for (let id = 200; id < 329; id++) emit("MESSAGE_CREATE", message(String(id)));
  expect(getThreadMessageCount(post.id)).toBe(129);
  emit("MESSAGE_CREATE", message("200"));
  emit("MESSAGE_CREATE", message("201"));
  emit("MESSAGE_CREATE", message("199"));
  expect(getThreadMessageCount(post.id)).toBe(129);
  emit("MESSAGE_CREATE", message("400"));
  emit("MESSAGE_CREATE", message("350"));
  expect(getThreadMessageCount(post.id)).toBe(131);
});

test("individual and bulk deletes share deduplication and exclude the starter", () => {
  ready({ ...post, message_count: 6 });
  emit("MESSAGE_DELETE", { channel_id: post.id, id: "130" });
  emit("MESSAGE_DELETE", { channel_id: post.id, id: "130" });
  expect(getThreadMessageCount(post.id)).toBe(5);
  emit("MESSAGE_DELETE_BULK", { channel_id: post.id, ids: [post.id, "130", "131", "131", "132"] });
  expect(getThreadMessageCount(post.id)).toBe(3);
  emit("MESSAGE_DELETE_BULK", { channel_id: post.id, ids: ["132", "131", post.id] });
  emit("MESSAGE_DELETE", { channel_id: post.id, id: "132" });
  emit("MESSAGE_CREATE", message("132"));
  expect(getThreadMessageCount(post.id)).toBe(3);
});

test("dropping failed or local optimistic sends does not remove a real reply", () => {
  ready({ ...post, message_count: 3 });
  emit("MESSAGE_CREATE_OPTIMISTIC", message("900", { nonce: "900", state: "SENDING" }));
  emit("MESSAGE_SEND_FAILED", { channelId: post.id, nonce: "900" });
  emit("MESSAGE_DELETE_BULK", { channel_id: post.id, ids: ["900", "900"] });
  emit("MESSAGE_DELETE", { channel_id: post.id, id: "900" });
  emit("MESSAGE_DELETE", { channel_id: post.id, id: "901", local: true });
  expect(getThreadMessageCount(post.id)).toBe(3);
  emit("MESSAGE_DELETE", { channel_id: post.id, id: "130" });
  expect(getThreadMessageCount(post.id)).toBe(2);
});

test("individual and bulk deletes clamp at zero, and creates cap at 100000", () => {
  ready({ ...post, message_count: 1 });
  emit("MESSAGE_DELETE_BULK", { channel_id: post.id, ids: ["130", "131", "132"] });
  emit("MESSAGE_DELETE", { channel_id: post.id, id: "133" });
  expect(getThreadMessageCount(post.id)).toBe(0);
  emit("THREAD_UPDATE", { id: post.id, message_count: 99999 });
  emit("MESSAGE_CREATE", message("140"));
  emit("MESSAGE_CREATE", message("141"));
  expect(getThreadMessageCount(post.id)).toBe(100000);
  emit("MESSAGE_DELETE", { channel_id: post.id, id: "141" });
  expect(getThreadMessageCount(post.id)).toBe(99999);
  emit("THREAD_UPDATE", { id: post.id, message_count: -1 });
  expect(getThreadMessageCount(post.id)).toBe(0);
  emit("THREAD_UPDATE", { id: post.id, message_count: 100001 });
  expect(getThreadMessageCount(post.id)).toBe(100000);
});

test("THREAD_UPDATE is authoritative, but REST THREAD_CREATE discovery cannot overwrite live counts", () => {
  ready({ ...post, message_count: 3 });
  emit("MESSAGE_CREATE", message("130"));
  emit("THREAD_CREATE", { ...post, message_count: 1 });
  expect(getThreadMessageCount(post.id)).toBe(4);
  emit("THREAD_UPDATE", { id: post.id, name: "renamed" });
  expect(getThreadMessageCount(post.id)).toBe(4);
  emit("THREAD_UPDATE", { id: post.id, message_count: 8, last_message_id: "150" });
  expect(getThreadMessageCount(post.id)).toBe(8);
  emit("MESSAGE_CREATE", message("145"));
  emit("MESSAGE_CREATE", message("150"));
  emit("MESSAGE_CREATE", message("160"));
  expect(getThreadMessageCount(post.id)).toBe(9);
  emit("THREAD_UPDATE", { id: post.id, message_count: 0 });
  expect(getThreadMessageCount(post.id)).toBe(0);
  emit("MESSAGE_CREATE", message("160"));
  expect(getThreadMessageCount(post.id)).toBe(0);
});

test("THREAD_LIST_SYNC reconciles authoritative counts and guild discovery preserves them", () => {
  ready();
  emit("MESSAGE_CREATE", message("130"));
  emit("THREAD_LIST_SYNC", { guild_id: "100", threads: [{ ...post, message_count: 7, last_message_id: "150" }] });
  expect(getThreadMessageCount(post.id)).toBe(7);
  emit("GUILD_CREATE", { id: "100", threads: [{ ...post, message_count: 1 }] });
  expect(getThreadMessageCount(post.id)).toBe(7);
  emit("MESSAGE_CREATE", message("145"));
  emit("MESSAGE_CREATE", message("160"));
  expect(getThreadMessageCount(post.id)).toBe(8);
});

test("unknown, foreign and late deleted-thread events cannot create counts", () => {
  ready({ ...post, message_count: 2 });
  emit("MESSAGE_CREATE", message("190", { guild_id: "other" }));
  emit("MESSAGE_CREATE", message("191", { channel_id: "missing" }));
  emit("MESSAGE_DELETE", { channel_id: post.id, guild_id: "other", id: "130" });
  emit("MESSAGE_DELETE_BULK", { channel_id: post.id, guild_id: "other", ids: ["131", "132"] });
  expect(getThreadMessageCount(post.id)).toBe(2);
  emit("MESSAGE_CREATE", message("135"));
  expect(getThreadMessageCount(post.id)).toBe(3);
  emit("THREAD_DELETE", { id: post.id });
  emit("MESSAGE_CREATE", message("200"));
  emit("MESSAGE_DELETE", { channel_id: post.id, id: "135" });
  expect(getThreadMessageCount(post.id)).toBe(0);
  expect(getThreadMessageCount("missing")).toBe(0);
  emit("THREAD_CREATE", { ...post, message_count: 4 });
  expect(getThreadMessageCount(post.id)).toBe(4);
  emit("MESSAGE_CREATE", message("135"));
  expect(getThreadMessageCount(post.id)).toBe(5);
});

test.each(["CHANNEL_DELETE", "GUILD_DELETE"])("%s cleans counts and deletion deduplication for descendants", (event) => {
  ready({ ...post, message_count: 3 });
  emit("MESSAGE_DELETE", { channel_id: post.id, id: "130" });
  emit(event, { id: event === "CHANNEL_DELETE" ? parent.id : "100" });
  expect(getThreadMessageCount(post.id)).toBe(0);
  emit("MESSAGE_CREATE", message("140"));
  expect(getThreadMessageCount(post.id)).toBe(0);
  if (event === "GUILD_DELETE") emit("GUILD_CREATE", { id: "100", channels: [parent] });
  else emit("CHANNEL_CREATE", parent);
  emit("THREAD_CREATE", { ...post, message_count: 3 });
  emit("MESSAGE_DELETE", { channel_id: post.id, id: "130" });
  expect(getThreadMessageCount(post.id)).toBe(2);
});

test("unavailable guilds retain counts until they actually leave", () => {
  ready({ ...post, message_count: 3 });
  emit("MESSAGE_CREATE", message("130"));
  emit("GUILD_DELETE", { id: "100", unavailable: true });
  expect(getThreadMessageCount(post.id)).toBe(4);
});

test("READY and logout reset counts, replay floors, deleted IDs and pending sends between accounts", () => {
  ready({ ...post, message_count: 3, last_message_id: "500" });
  emit("MESSAGE_DELETE", { channel_id: post.id, id: "130" });
  emit("MESSAGE_CREATE", message("600"));
  emit("MESSAGE_CREATE_OPTIMISTIC", message("900", { nonce: "900", state: "SENDING" }));
  ready({ ...post, message_count: 4 }, parent.type, "2");
  expect(getThreadMessageCount(post.id)).toBe(4);
  emit("MESSAGE_DELETE", { channel_id: post.id, id: "130" });
  emit("MESSAGE_CREATE", message("140"));
  emit("MESSAGE_DELETE", { channel_id: post.id, id: "900" });
  expect(getThreadMessageCount(post.id)).toBe(3);
  emit("LOGOUT", null);
  emit("MESSAGE_CREATE", message("700"));
  emit("MESSAGE_DELETE_BULK", { channel_id: post.id, ids: ["140", "141"] });
  expect(getThreadMessageCount(post.id)).toBe(0);
  ready();
  emit("MESSAGE_CREATE", message("140"));
  expect(getThreadMessageCount(post.id)).toBe(1);
});
