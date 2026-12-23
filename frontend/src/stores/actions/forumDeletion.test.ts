import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Message } from "@/discord/types";
import type { APIResponse } from "@/platform/types";
import { Permissions as P } from "@/utils/permissions";
import { emit, getChannel, getChannelMessages, getMessage } from "../index";
import { hasForumStarter } from "../forum";
import { getThreadMessageCount } from "../threadCount";
import { deleteChannel, deletePostStarter, getChannelDeletion, loadArchivedThreads, loadForumPosts, loadGameStarter } from "./channels";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request, fetchMessages: request }, AppService: {}, proxied: (url: string) => url }));

const guild = "100";
const parent = "110";
const post = "112";
const user = { id: "1", username: "author", discriminator: "0", global_name: null, avatar: null };
const permissions = P.VIEW_CHANNEL | P.READ_MESSAGE_HISTORY | P.SEND_MESSAGES | P.SEND_MESSAGES_IN_THREADS;

function ready(account = "1", cached?: Message[]) {
  emit("READY", {
    user: { ...user, id: account },
    cached_messages: cached ? { [post]: cached } : {},
    guilds: [{ id: guild, owner_id: "2", roles: [{ id: guild, permissions: String(permissions) }],
      members: [{ user: { ...user, id: account }, roles: [] }],
      channels: [{ id: parent, type: ChannelType.GUILD_FORUM }],
      threads: [{ id: post, guild_id: guild, parent_id: parent, type: ChannelType.PUBLIC_THREAD, owner_id: "1", message_count: 0 }] }],
  });
}

function message(id = post): Message {
  return { id, channel_id: post, guild_id: guild, author: user, content: "Original post", type: 0,
    timestamp: "2026-01-01T00:00:00.000Z", edited_timestamp: null, tts: false, pinned: false,
    mention_everyone: false, mentions: [], mention_roles: [], attachments: [], embeds: [] };
}

function starter() {
  emit("LOAD_FORUM_POSTS", { threads: { [post]: { first_message: message() } } });
}

function count(value: number) {
  emit("THREAD_UPDATE", { id: post, guild_id: guild, message_count: value });
}

function manage(permission = P.MANAGE_THREADS) {
  emit("CHANNEL_UPDATE", { id: parent, guild_id: guild, permission_overwrites: [{ id: "1", type: 1, allow: String(permission), deny: "0" }] });
}

function pending() {
  let finish!: (response: APIResponse) => void;
  request.mockReturnValueOnce(new Promise<APIResponse>((resolve) => { finish = resolve; }));
  return (body: unknown) => finish({ status: 200, body });
}

beforeEach(() => {
  emit("LOGOUT", null);
  request.mockReset();
  ready();
  request.mockResolvedValue({ status: 204, body: null });
});
afterEach(() => emit("LOGOUT", null));

test("an author may delete an empty forum post but plain and private threads still require Manage Threads", async () => {
  expect(getChannelDeletion(post)).toBe("channel");
  await deleteChannel(post);
  expect(request).toHaveBeenCalledWith("DELETE", `/channels/${post}`, null, undefined);
  request.mockClear();
  emit("CHANNEL_UPDATE", { id: parent, type: ChannelType.GUILD_TEXT });
  expect(getChannelDeletion(post)).toBeNull();
  await expect(deleteChannel(post)).rejects.toThrow(/permission/i);
  emit("CHANNEL_UPDATE", { id: parent, type: ChannelType.GUILD_FORUM });
  emit("THREAD_UPDATE", { id: post, type: ChannelType.PRIVATE_THREAD, member: { user_id: user.id, join_timestamp: "" } });
  expect(getChannelDeletion(post)).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

test("a post with replies permits only starter deletion when the original message exists", async () => {
  count(2);
  expect(getChannelDeletion(post)).toBeNull();
  starter();
  expect(getChannelDeletion(post)).toBe("message");
  await expect(deleteChannel(post)).rejects.toThrow(/permission/i);
  expect(request).not.toHaveBeenCalled();
  await deletePostStarter(post);
  expect(request).toHaveBeenCalledWith("DELETE", `/channels/${post}/messages/${post}`, null, undefined);
  expect(getChannel(post)).toBeDefined();
  expect(getThreadMessageCount(post)).toBe(2);
  expect(hasForumStarter(post)).toBe(false);
  expect(getChannelDeletion(post)).toBeNull();
});

test("a new reply between opening confirmation and submitting cannot delete the whole post", async () => {
  starter();
  expect(getChannelDeletion(post)).toBe("channel");
  emit("MESSAGE_CREATE", message("600"));
  expect(getThreadMessageCount(post)).toBe(1);
  expect(getChannelDeletion(post)).toBe("message");
  await expect(deleteChannel(post)).rejects.toThrow(/permission/i);
  expect(request).not.toHaveBeenCalled();
});

test("thread managers can delete other authors' posts and Manage Channels alone does not grant that right", async () => {
  emit("THREAD_UPDATE", { id: post, owner_id: "2", message_count: 3 });
  starter();
  manage(P.MANAGE_CHANNELS);
  expect(getChannelDeletion(post)).toBeNull();
  manage();
  expect(getChannelDeletion(post)).toBe("channel");
  await deleteChannel(post);
  expect(request).toHaveBeenCalledWith("DELETE", `/channels/${post}`, null, undefined);
});

test("moderator-report posts can be removed only by managers when their first message is missing", () => {
  emit("THREAD_UPDATE", { id: post, flags: 1 << 19 });
  expect(getChannelDeletion(post)).toBeNull();
  manage();
  expect(getChannelDeletion(post)).toBe("channel");
  starter();
  expect(getChannelDeletion(post)).toBeNull();
  emit("MESSAGE_DELETE", { channel_id: post, id: post });
  expect(getChannelDeletion(post)).toBe("channel");
});

test.each(["owner", "view", "deleted", "unavailable", "geo"])("starter deletion rechecks %s state at confirmation", async (change) => {
  count(1);
  starter();
  expect(getChannelDeletion(post)).toBe("message");
  if (change === "owner") emit("THREAD_UPDATE", { id: post, owner_id: "2" });
  else if (change === "view") emit("CHANNEL_UPDATE", { id: parent, permission_overwrites: [{ id: "1", type: 1, allow: "0", deny: String(P.VIEW_CHANNEL) }] });
  else if (change === "deleted") emit("MESSAGE_DELETE", { id: post, channel_id: post });
  else if (change === "unavailable") emit("GUILD_DELETE", { id: guild, unavailable: true });
  else emit("GUILD_UPDATE", { id: guild, geo_restricted: true });
  await expect(deletePostStarter(post)).rejects.toThrow(/permission/i);
  expect(request).not.toHaveBeenCalled();
});

test("media posts have the same author rules", () => {
  emit("CHANNEL_UPDATE", { id: parent, type: ChannelType.GUILD_MEDIA });
  expect(getChannelDeletion(post)).toBe("channel");
  count(1);
  starter();
  expect(getChannelDeletion(post)).toBe("message");
  emit("THREAD_UPDATE", { id: post, type: ChannelType.MEDIA_THREAD });
  expect(getChannelDeletion(post)).toBeNull();
});

test("post-data reads remember only a valid starter and an explicit missing starter clears availability", async () => {
  count(1);
  request.mockResolvedValueOnce({ status: 200, body: { threads: { [post]: { first_message: message() } } } });
  await loadForumPosts(parent, [post]);
  expect(getChannelDeletion(post)).toBe("message");
  request.mockResolvedValueOnce({ status: 200, body: { threads: { [post]: { first_message: null } } } });
  await loadForumPosts(parent, [post]);
  expect(getChannelDeletion(post)).toBeNull();
  request.mockResolvedValueOnce({ status: 200, body: { threads: { [post]: { first_message: { ...message(), channel_id: "foreign" } } } } });
  await loadForumPosts(parent, [post]);
  expect(hasForumStarter(post)).toBe(false);
});

test.each(["MESSAGE_DELETE", "MESSAGE_DELETE_BULK"])("a late post-data reply cannot restore a starter after %s", async (event) => {
  count(1);
  starter();
  const finish = pending();
  const loading = loadForumPosts(parent, [post]);
  emit(event, { channel_id: post, id: post, ids: [post] });
  finish({ threads: { [post]: { first_message: message() } } });
  await loading;
  expect(hasForumStarter(post)).toBe(false);
  expect(getChannelDeletion(post)).toBeNull();
});

test("a stale missing-starter response cannot hide a first message updated during the request", async () => {
  starter();
  const finish = pending();
  const loading = loadForumPosts(parent, [post]);
  emit("MESSAGE_UPDATE", { ...message(), content: "Updated" });
  finish({ threads: { [post]: { first_message: null } } });
  await loading;
  expect(hasForumStarter(post)).toBe(true);
});

function gameHistory() {
  emit("CHANNEL_UPDATE", { ...getChannel(parent), flags: 1 << 22 });
  emit("LOAD_MESSAGES_SUCCESS", { channelId: post, messages: [message("223"), message("222")], kind: "initial", limit: 2 });
  return loadGameStarter(parent, post, new AbortController().signal);
}

test("a pinned game starter remains actionable outside the current page and gets edits, reactions and deletion", async () => {
  request.mockResolvedValueOnce({ status: 200, body: [message()] });
  await gameHistory();
  expect(getChannelMessages(post).messages.map((m) => m.id)).toEqual(["222", "223"]);
  expect(getMessage(post, post)?.content).toBe("Original post");
  emit("MESSAGE_UPDATE", { id: post, channel_id: post, content: "Team of three" });
  emit("MESSAGE_REACTION_ADD", { channel_id: post, message_id: post, emoji: { name: "heart" }, user_id: user.id });
  expect(getMessage(post, post)).toMatchObject({ content: "Team of three", reactions: [{ count: 1, me: true }] });
  emit("MESSAGE_DELETE", { id: post, channel_id: post });
  expect(getMessage(post, post)).toBeUndefined();
  expect(hasForumStarter(post)).toBe(false);
});

test("a reply next to a deleted game starter does not become the pinned invitation", async () => {
  request.mockResolvedValueOnce({ status: 200, body: [message("221")] });
  await gameHistory();
  expect(getChannelMessages(post).gameStarter).toBeNull();
  expect(getMessage(post, "221")).toBeUndefined();
});

test.each(["deleted", "account", "history", "thread"])("a late game starter is dropped after a change to %s", async (change) => {
  const finish = pending();
  const loading = gameHistory();
  if (change === "deleted") emit("MESSAGE_DELETE_BULK", { channel_id: post, ids: [post] });
  if (change === "account") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different" });
  if (change === "history") emit("CHANNEL_UPDATE", { ...getChannel(parent), permission_overwrites: [{ id: guild, type: 0, allow: "0", deny: String(P.READ_MESSAGE_HISTORY) }] });
  if (change === "thread") emit("THREAD_DELETE", { id: post, guild_id: guild });
  finish([message()]);
  await loading;
  expect(getMessage(post, post)).toBeUndefined();
  expect(hasForumStarter(post)).toBe(false);
});

test("when older history reaches the pin it becomes the only source for future edits and deletion", async () => {
  request.mockResolvedValueOnce({ status: 200, body: [message()] });
  await gameHistory();
  emit("LOAD_MESSAGES_SUCCESS", { channelId: post, messages: [{ ...message(), content: "Revised" }], kind: "before", limit: 2 });
  expect(getMessage(post, post)?.content).toBe("Revised");
  emit("MESSAGE_DELETE", { id: post, channel_id: post });
  expect(getMessage(post, post)).toBeUndefined();
});

test("archived discoveries retain original availability without loading the message into chat history", async () => {
  count(1);
  const archived = { ...getChannel(post), thread_metadata: { archived: true }, message_count: 1 };
  request.mockResolvedValueOnce({ status: 200, body: { threads: [archived], first_messages: [message()], has_more: false } });
  await loadArchivedThreads(parent);
  expect(getChannelDeletion(post)).toBe("message");
  expect(getMessage(post, post)).toBeUndefined();
  request.mockResolvedValueOnce({ status: 200, body: { threads: [archived], first_messages: [], has_more: false } });
  await loadArchivedThreads(parent);
  expect(getChannelDeletion(post)).toBeNull();
});

test("a post-data response for the previous account cannot restore first-message availability", async () => {
  const finish = pending();
  const loading = loadForumPosts(parent, [post]);
  ready("2");
  finish({ threads: { [post]: { first_message: message() } } });
  await expect(loading).rejects.toBeInstanceOf(Error);
  expect(hasForumStarter(post)).toBe(false);
  expect(getMessage(post, post)).toBeUndefined();
});

test("history loads and READY snapshots retain first-message availability, while account changes clear it", () => {
  ready("1", [message()]);
  count(1);
  expect(getChannelDeletion(post)).toBe("message");
  ready("2");
  expect(hasForumStarter(post)).toBe(false);
  ready();
  emit("LOAD_MESSAGES_SUCCESS", { channelId: post, messages: [message()], kind: "initial", limit: 50 });
  expect(hasForumStarter(post)).toBe(true);
  emit("MESSAGE_DELETE_BULK", { channel_id: post, ids: [post] });
  expect(hasForumStarter(post)).toBe(false);
});
