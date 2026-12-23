import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { Writer } from "@/platform/mock/fixtures/kit";
import { ME, U } from "@/platform/mock/fixtures/users";
import { DAY, MINUTE, NOW, sf } from "@/platform/mock/util";
import { DiscordService } from "@/platform/native";
import { dispatch, emit, getChannelMessages, getReadState, GuildFlags, MessageNotifications, ThreadMemberFlags } from "@/stores";
import { MessageFlags } from "@/views/chat/constants";
import { notificationChannel } from "./notificationAccess";
import { getNotificationFeed, loadNotificationFeed, startNotificationFeed } from "./notificationFeed";

const ping = `<@${ME.id}>`;
const tail = sf(NOW - MINUTE);
const text = (id: string, last_message_id = tail) => ({ id, last_message_id, type: ChannelType.GUILD_TEXT });
const dm = { id: "7", type: ChannelType.DM, recipient_ids: [U.nova.id], last_message_id: tail };
let stop: (() => void) | undefined;

function ready(channels: Partial<Channel>[], extra: Record<string, unknown> = {}, threads: Partial<Channel>[] = []) {
  emit("READY", {
    user: ME,
    guilds: [{
      id: "5", owner_id: U.nova.id, joined_at: new Date(NOW - DAY).toISOString(), roles: [{ id: "5", permissions: "66560" }],
      channels, threads, members: [{ user: ME, roles: ["23"] }], default_message_notifications: MessageNotifications.ALL_MESSAGES,
    }],
    ...extra,
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  stop?.();
  stop = undefined;
  emit("LOGOUT", null);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test("the initial badge excludes spam, ignored DMs and stale channels; thread overrides survive a mentions-only parent", () => {
  const thread = { type: ChannelType.PUBLIC_THREAD, parent_id: "50", last_message_id: tail };
  ready([text("50"), text("51", sf(NOW - 7 * DAY))], {
    private_channels: [dm, { ...dm, id: "8", is_spam: true }],
    read_state: [{ id: "7", mention_count: 31 }, { id: "8", mention_count: 4 }],
    user_guild_settings: [{ guild_id: "5", message_notifications: MessageNotifications.ONLY_MENTIONS }],
  }, [
    { ...thread, id: "61", member: { flags: ThreadMemberFlags.ALL_MESSAGES, join_timestamp: new Date(NOW - DAY).toISOString() } },
    { ...thread, id: "62", member: { flags: 0, join_timestamp: new Date(NOW - DAY).toISOString() } },
    { ...thread, id: "63" },
  ]);
  stop = startNotificationFeed();
  expect(getNotificationFeed().unreadChannelIds.toSorted()).toEqual(["61", "7"]);
  expect(getNotificationFeed()).toMatchObject({ mentionCount: 31, estimated: true, unloadedUnread: true });
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: U.nova.id });
  expect(getNotificationFeed()).toMatchObject({ mentionCount: 0, unreadChannelIds: ["61"] });
  emit("THREAD_MEMBERS_UPDATE", { id: "61", removed_member_ids: [ME.id] });
  expect(getNotificationFeed().unreadChannelIds).toEqual([]);
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: "5", message_notifications: MessageNotifications.ONLY_MENTIONS, flags: GuildFlags.UNREADS_ALL_MESSAGES });
  emit("NOTIFICATION_SETTINGS_UPDATE", { flags: 16 });
  expect(getNotificationFeed().unreadChannelIds).toEqual(["50"]);
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: "5", muted: true });
  expect(getNotificationFeed().unreadChannelIds).toEqual([]);
});

test("an unloaded channel hides older read history but not mentions or unread rows; edits, acks and revocation update in place", () => {
  const writer = new Writer("50", null);
  const beforeJoin = writer.say(1500, "nova", ping);
  const hidden = writer.say(10, "nova", "older");
  const unread = writer.say(6, "nova", "new");
  const self = writer.say(5, ME, "mine");
  writer.say(4, "nova", "other guild", { guild_id: "6" });
  ready([text("50", self.id), text("51")]);
  emit("LOAD_MESSAGES_SUCCESS", { channelId: "50", kind: "initial", limit: 50, messages: writer.out });
  stop = startNotificationFeed();
  const visible = () => getNotificationFeed().items.map(({ message, unread }) => [message.content, unread]);
  expect(visible()).toEqual([[ping, false], [hidden.content, true], [unread.content, true]]);
  emit("MESSAGE_ACK", { channel_id: "50", message_id: hidden.id });
  expect(visible()).toEqual([[ping, false], [unread.content, true]]);
  const selected = getNotificationFeed({ channelId: "50", messageId: hidden.id });
  expect(selected.items.map(({ message, unread }) => [message.content, unread])).toEqual([[ping, false], [hidden.content, true], [unread.content, true]]);
  expect(getNotificationFeed().items.some((item) => item.message.id === hidden.id)).toBe(false);
  emit("MESSAGE_UPDATE", { channel_id: "50", id: unread.id, content: "edited" });
  emit("MESSAGE_DELETE_BULK", { channel_id: "50", ids: [beforeJoin.id] });
  expect(visible()).toEqual([["edited", true]]);
  emit("CHANNEL_DELETE", { id: "51", guild_id: "5" });
  expect(visible()).toEqual([[hidden.content, false], ["edited", true]]);
  emit("CHANNEL_UPDATE", { id: "50", permission_overwrites: [{ id: "5", type: 0, allow: "0", deny: "65536" }] });
  expect(visible()).toEqual([]);
});

test("live mentions in a non-notifying channel honor suppression and survive neither deletion nor loss of mention", () => {
  ready([text("50")], { user_guild_settings: [{ guild_id: "5", message_notifications: MessageNotifications.ONLY_MENTIONS,
    suppress_roles: true, suppress_everyone: true }] });
  stop = startNotificationFeed();
  const writer = new Writer("50", null);
  const create = (content: string) => {
    const message = writer.say(0, "nova", content);
    dispatch({ t: "MESSAGE_CREATE", s: 1, d: message });
    return message;
  };
  create("<@&23>");
  create("@everyone");
  const direct = create(ping);
  expect(getNotificationFeed()).toMatchObject({ mentionCount: 1, items: [{ message: { id: direct.id }, kind: "mention", unread: true }] });
  emit("MESSAGE_UPDATE", { channel_id: "50", id: direct.id, mentions: [] });
  expect(getNotificationFeed().mentionCount).toBe(0);
  const next = create(ping);
  emit("RECENT_MENTION_DELETE", { id: next.id });
  expect(getNotificationFeed().items).toEqual([]);
});

test("bookmark access allows own messages, but not forged DM senders, suspended messages or blocked invokers", () => {
  ready([], { private_channels: [dm] });
  const writer = new Writer("7", null);
  expect(notificationChannel(writer.say(1, ME, "mine"))?.id).toBe("7");
  expect(notificationChannel(writer.say(1, { ...U.nova, id: "23" }, "not in DM"))).toBeUndefined();
  expect(notificationChannel(writer.say(1, "nova", "hidden", { flags: MessageFlags.HIDDEN_SUSPENDED_USER }))).toBeUndefined();
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "23" });
  expect(notificationChannel(writer.say(1, "nova", "reply", { interaction_metadata: { user: { id: "23" } } }))).toBeUndefined();
});

test("preload requests only mentions; opening during preload queues five tails without moving chat or acknowledging", async () => {
  const writer = new Writer("50", null);
  const mention = writer.say(1, "nova", ping);
  const newer = writer.say(0, "nova", "tail");
  ready([text("50", newer.id), ...[51, 52, 53, 54, 55].map((id) => text(String(id), sf(NOW - id * MINUTE)))]);
  const request = vi.spyOn(DiscordService, "request").mockResolvedValue({ status: 200, body: [] })
    .mockResolvedValueOnce({ status: 200, body: [mention] }).mockResolvedValueOnce({ status: 200, body: [newer, mention] });
  loadNotificationFeed({ open: true });
  expect(request).not.toHaveBeenCalled();
  stop = startNotificationFeed();
  loadNotificationFeed({ preload: true });
  loadNotificationFeed({ open: true });
  await vi.advanceTimersByTimeAsync(1499);
  expect(request.mock.calls.map(([, path]) => path)).toEqual(["/users/@me/mentions"]);
  expect(getNotificationFeed()).toMatchObject({ loaded: false, loading: true, mentionCount: 1 });
  await vi.advanceTimersByTimeAsync(1);
  expect(request.mock.calls.slice(1).map(([method, path, query]) => [method, path, query?.limit])).toEqual(
    [50, 51, 52, 53, 54].map((id) => ["GET", `/channels/${id}/messages`, ["50"]]),
  );
  expect(getNotificationFeed().items.map(({ message }) => message.id)).toEqual([mention.id, newer.id]);
  expect(getNotificationFeed()).toMatchObject({ loaded: true, hasMore: true, mentionCount: 1 });
  loadNotificationFeed();
  await vi.advanceTimersByTimeAsync(1500);
  expect(request.mock.calls.at(-1)?.[1]).toBe("/channels/55/messages");
  expect(getNotificationFeed().hasMore).toBe(false);
  expect(getChannelMessages("50").ready).toBe(false);
  expect(getReadState("50").ackMessageId).toBeNull();
});

test("revoked history invalidates a batch even after access returns, and unmount cancels its scheduled replacement", async () => {
  const message = new Writer("50", null).say(1, "nova", "was private");
  ready([text("50", message.id)]);
  const request = vi.spyOn(DiscordService, "request").mockResolvedValue({ status: 200, body: [message] });
  stop = startNotificationFeed();
  loadNotificationFeed({ open: true });
  emit("CHANNEL_UPDATE", { id: "50", permission_overwrites: [{ id: "5", type: 0, allow: "0", deny: "65536" }] });
  expect(getNotificationFeed()).toMatchObject({ loading: false, unreadChannelIds: [] });
  emit("CHANNEL_UPDATE", { id: "50", permission_overwrites: [] });
  await vi.advanceTimersByTimeAsync(0);
  expect(getNotificationFeed()).toMatchObject({ items: [], loaded: false, failed: false });
  loadNotificationFeed({ open: true });
  expect(getNotificationFeed().loading).toBe(true);
  stop();
  await vi.advanceTimersByTimeAsync(1500);
  expect(request).toHaveBeenCalledTimes(2);
  expect(getNotificationFeed()).toMatchObject({ loading: false, items: [], unreadChannelIds: [] });
});

test("ordinary rows age out on an idle client without dropping the remaining channel", async () => {
  const writer = new Writer("50", null);
  const old = writer.say(7 * 24 * 60 - 1, "nova", "expires soon");
  const latest = writer.say(2, "nova", "current");
  ready([text("50", latest.id)]);
  emit("LOAD_MESSAGES_SUCCESS", { channelId: "50", kind: "initial", limit: 50, messages: [latest, old] });
  stop = startNotificationFeed();
  expect(getNotificationFeed().items.map((item) => item.message.id)).toEqual([old.id, latest.id]);
  await vi.advanceTimersByTimeAsync(MINUTE);
  expect(getNotificationFeed().items.map((item) => item.message.id)).toEqual([latest.id]);
});

test("a failed preload retries only on open, preserves the raw cursor and discards a late page on same-account READY", async () => {
  const writer = new Writer("50", null);
  const page = Array.from({ length: 25 }, (_, i) => writer.say(i + 1, "nova", ping));
  const older = writer.say(30, "nova", ping);
  const request = vi.spyOn(DiscordService, "request").mockResolvedValueOnce({ status: 500, body: {} })
    .mockResolvedValueOnce({ status: 200, body: page });
  const settings = { user_guild_settings: [{ guild_id: "5", message_notifications: MessageNotifications.ONLY_MENTIONS }] };
  ready([text("50")], settings);
  stop = startNotificationFeed();
  loadNotificationFeed({ preload: true });
  await vi.advanceTimersByTimeAsync(0);
  expect(getNotificationFeed().failed).toBe(true);
  loadNotificationFeed();
  await vi.advanceTimersByTimeAsync(1500);
  expect(request).toHaveBeenCalledTimes(1);
  loadNotificationFeed({ open: true });
  emit("MESSAGE_DELETE", { channel_id: "50", id: page[24].id });
  emit("MESSAGE_UPDATE", { channel_id: "50", id: page[0].id, content: "edited" });
  await vi.advanceTimersByTimeAsync(0);
  expect(getNotificationFeed()).toMatchObject({ failed: false, mentionCount: 24, hasMore: true, estimated: true });
  expect(getNotificationFeed().items.at(-1)?.message.content).toBe("edited");
  await vi.advanceTimersByTimeAsync(1500);
  request.mockResolvedValueOnce({ status: 200, body: [older] });
  loadNotificationFeed();
  expect(request.mock.calls.at(-1)?.[2]?.before).toEqual([page[24].id]);
  ready([text("50")], settings);
  await vi.advanceTimersByTimeAsync(0);
  expect(getNotificationFeed()).toMatchObject({ loading: false, loaded: false, items: [], mentionCount: 0 });
});
