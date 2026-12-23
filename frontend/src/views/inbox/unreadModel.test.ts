import { afterEach, assert, expect, test, vi } from "vitest";
import { ChannelType, ReadStateFlags } from "@/discord/types";
import { Writer } from "@/platform/mock/fixtures/kit";
import { ME } from "@/platform/mock/fixtures/users";
import { emit, getChannel, getReadState } from "@/stores";
import { emptyChannel } from "@/stores/messageList";
import { idFromTimestamp } from "@/utils/snowflake";
import { MessageFlags } from "@/views/chat/constants";
import { canMarkRead, markInboxRead, restoreUnread, unreadSnapshot, visibleUnread } from "./unreadChannels";
import { cachedPreview, collapsePatch, previewMessages, unreadPriority } from "./unreadModel";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, AppService: {}, proxied: (url: string) => url }));

const now = Date.UTC(2026, 0, 15);
const after = idFromTimestamp(now - 1000);
const through = idFromTimestamp(now);
const range = { id: "10", guildId: "5", after, through, first: null };

afterEach(() => {
  emit("LOGOUT", null);
  request.mockReset();
});

test("a gap before cached messages requires history even if the cached tail includes the last unread", () => {
  const writer = new Writer(range.id, null);
  const latest = writer.say(0, ME, "tail", { id: through });
  const cache = { ...emptyChannel(range.id), ready: true, messages: [latest] };
  expect(cachedPreview(range, cache)).toBeUndefined();
  expect(cachedPreview({ ...range, first: through }, cache)).toEqual([latest]);
  const read = writer.say(1, ME, "before", { id: after });
  expect(cachedPreview(range, { ...cache, messages: [read, latest] })).toEqual([latest]);
});

test("previews stop at the snapshot, omit ephemeral and unrelated messages, and keep the first 25 in chronological order", () => {
  const writer = new Writer(range.id, null);
  const messages = Array.from({ length: 28 }, (_, i) => writer.say(i, ME, "", { id: idFromTimestamp(now - i) }));
  writer.say(0, ME, "newer", { id: idFromTimestamp(now + 1) });
  writer.say(1, ME, "other channel", { id: idFromTimestamp(now - 40), channel_id: "11" });
  writer.say(1, ME, "other guild", { id: idFromTimestamp(now - 45), guild_id: "6" });
  writer.say(1, ME, "hidden", { id: idFromTimestamp(now - 50), flags: MessageFlags.EPHEMERAL });
  writer.say(2, ME, "read", { id: after });
  expect(previewMessages(range, writer.out)).toEqual(messages.slice(3).reverse());
  expect(previewMessages(range, [messages[0], messages[1], writer.out[28]])).toEqual([messages[1], messages[0]]);
});

test("old channels move ahead of recently disabled notifications, then behind them after ten days", () => {
  const day = 86_400_000;
  const disabled = unreadPriority(through, now, false, true);
  expect(unreadPriority(through, now + 2 * day, false, true)).toBe(disabled);
  expect(unreadPriority(through, now + 10 * day, false, true)).toBeLessThan(disabled);
  expect(unreadPriority(through, now + 10 * day + 1, true, false)).toBeGreaterThan(disabled);
});

test("saving a DM collapse uses the private settings bucket and preserves other channels and guilds", () => {
  const current = { 0: { channels: { 10: { iconEmoji: { name: "x" } }, 11: { collapsedInInbox: true } } }, 5: { hubProgress: 1 } };
  const result = collapsePatch(current, { ...range, guildId: undefined }, true);
  expect(result.guilds.guilds).toEqual({ 0: { channels: { 10: { iconEmoji: { name: "x" }, collapsedInInbox: true }, 11: { collapsedInInbox: true } } }, 5: { hubProgress: 1 } });
});

function ready() {
  const channels = ["10", "11", "12", "13"].map((id) => ({ id, type: ChannelType.GUILD_TEXT, last_message_id: through }));
  const dm = { type: ChannelType.DM, last_message_id: through, recipient_ids: ["2"] };
  const thread = { type: ChannelType.PUBLIC_THREAD, parent_id: "10", last_message_id: through };
  emit("READY", {
    user: { id: "1" }, guilds: [{ id: "5", owner_id: "2", roles: [{ id: "5", permissions: "66560" }], channels,
      threads: [{ ...thread, id: "20" }, { ...thread, id: "21", member: { user_id: "1", flags: 4 } }] }],
    private_channels: [{ ...dm, id: "30" }, { ...dm, id: "31", is_message_request: true }, { ...dm, id: "32" }],
    user_guild_settings: { entries: [{ guild_id: "5", flags: 0, channel_overrides: [{ channel_id: "12", muted: true }] }] },
    user_settings: { favorites: { favoriteChannels: { 13: {} } } },
    read_state: { entries: ["10", "11", "12", "13", "20", "21", "30", "31", "32"].map((id) => ({
      id, last_message_id: after, mention_count: id === "32" || id === "13" ? 0 : 1, flags: id === "10" ? ReadStateFlags.LOW_IMPORTANCE : 0,
    })) },
  });
}

test("favorites, DM mentions and high importance precede low importance without muted, unjoined or private request leaks", () => {
  ready();
  expect(unreadSnapshot().map((entry) => entry.id)).toEqual(["13", "30", "21", "11", "10"]);
});

test("a joined thread mention survives a muted parent, but leaving or archiving the thread removes the card", () => {
  ready();
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: "5", channel_overrides: [{ channel_id: "10", muted: true }] });
  const entry = unreadSnapshot().find((row) => row.id === "21");
  assert(entry?.kind === "channel");
  expect(canMarkRead(entry)).toBe(true);
  emit("THREAD_UPDATE", { ...getChannel("21"), thread_metadata: { archived: true } });
  expect(visibleUnread(entry)).toBeUndefined();
  emit("THREAD_UPDATE", { ...getChannel("21"), thread_metadata: { archived: false } });
  expect(canMarkRead(entry)).toBe(true);
  emit("THREAD_MEMBERS_UPDATE", { id: "21", guild_id: "5", removed_member_ids: ["1"] });
  expect(canMarkRead(entry)).toBe(false);
});

test("undo restores the earlier cursor and keeps a new mention that arrived after marking read", async () => {
  ready();
  const entry = unreadSnapshot().find((row) => row.id === "10");
  assert(entry?.kind === "channel");
  request.mockResolvedValue({ status: 204 });
  await markInboxRead([entry]);
  expect(visibleUnread(entry)).toBeUndefined();
  const latest = idFromTimestamp(now + 50);
  emit("MESSAGE_CREATE", { channel_id: "10", guild_id: "5", id: latest, author: { id: "2" }, mentions: [{ id: "1" }], type: 0 });
  await restoreUnread(entry);
  expect(getReadState("10")).toMatchObject({ ackMessageId: after, mentionCount: 2, lastMessageId: latest, flags: 0 });
  expect(visibleUnread(entry)?.id).toBe("10");
  expect(canMarkRead(entry)).toBe(false);
});

test("a newer read from another device wins even when undo is already in flight", async () => {
  ready();
  const entry = unreadSnapshot().find((row) => row.id === "11");
  assert(entry?.kind === "channel");
  request.mockResolvedValue({ status: 204 });
  await markInboxRead([entry]);
  const pending = restoreUnread(entry);
  const latest = idFromTimestamp(now + 50);
  emit("MESSAGE_ACK", { channel_id: "11", message_id: latest });
  await pending;
  expect(getReadState("11")).toMatchObject({ ackMessageId: latest, mentionCount: 0 });
  expect(visibleUnread(entry)).toBeUndefined();
});

test("confirmation skips newer messages and revoked channels, including a DM moved to requests", () => {
  ready();
  const entries = unreadSnapshot();
  emit("CHANNEL_CREATE", { ...getChannel("11"), last_message_id: idFromTimestamp(now + 1) });
  emit("CHANNEL_UPDATE", { ...getChannel("30"), is_message_request: true });
  emit("CHANNEL_UPDATE", { ...getChannel("10"), permission_overwrites: [{ id: "5", type: 0, allow: "0", deny: "65536" }] });
  expect(entries.filter((entry) => entry.kind === "channel" && visibleUnread(entry)).map((entry) => entry.id)).toEqual(["13", "11"]);
  expect(entries.filter(canMarkRead).map((entry) => entry.id)).toEqual(["13"]);
});
