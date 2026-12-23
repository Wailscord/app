import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import type { APIResponse } from "@/platform/types";
import { Permissions } from "@/utils/permissions";
import { emit, getChannel, getUser } from "../index";
import { canReadHistory, listedThread, setSpoilerAgreement } from "../channelAccess";
import { canPinPost, fetchMentions, loadArchivedThreads, loadForumPosts, postTagAccess, resolveThread, searchMessages, searchThreads, setPostTag, togglePostPin } from "./channels";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, AppService: {}, proxied: (url: string) => url }));

const thread = { id: "111", type: ChannelType.PRIVATE_THREAD, guild_id: "100", parent_id: "110", name: "Private" };
const member = { id: thread.id, user_id: "1", flags: 0 };
const post = { ...thread, id: "112", type: ChannelType.PUBLIC_THREAD, name: "Public" };
const archived = { archived: true };

function startRequest() {
  let resolve!: (response: APIResponse) => void;
  request.mockReturnValueOnce(new Promise<APIResponse>((finish) => { resolve = finish; }));
  return (body: unknown) => resolve({ status: 200, body });
}

beforeEach(() => {
  emit("READY", {
    user: { id: "1" }, guilds: [{ id: "100", owner_id: "2", roles: [{ id: "100", permissions: "66560" }],
      members: [{ user: { id: "1" }, roles: [] }],
      channels: [{ id: "110", type: ChannelType.GUILD_FORUM }],
      threads: [{ ...thread, member }, post] }],
  });
});
afterEach(() => {
  emit("LOGOUT", null);
  request.mockReset();
});

function managePosts(type: number = ChannelType.GUILD_FORUM) {
  emit("CHANNEL_UPDATE", {
    id: "110", type, guild_id: "100",
    permission_overwrites: [{ type: 1, id: "1", allow: String(Permissions.MANAGE_THREADS), deny: "0" }],
  });
}

test("pinning depends on the post's permissions and a forum or media parent", () => {
  expect(canPinPost(post)).toBe(false);
  managePosts(ChannelType.GUILD_TEXT);
  expect(canPinPost(post)).toBe(false);
  managePosts(ChannelType.GUILD_MEDIA);
  expect(canPinPost(post)).toBe(true);
  emit("THREAD_UPDATE", { ...post, type: ChannelType.MEDIA_THREAD });
  expect(canPinPost(getChannel(post.id))).toBe(false);
});

const tags = ["question", "mac", "solved", "bug", "help", "audio"].map((id) => ({
  id, name: id, moderated: id === "solved", emoji_id: null, emoji_name: null,
}));

function tagForum(allow = 0n) {
  emit("CHANNEL_UPDATE", {
    id: "110", available_tags: tags,
    permission_overwrites: [{ type: 1, id: "1", allow: String(allow), deny: "0" }],
  });
}

test("authors edit only ordinary tags, preserving moderator tags and application order", async () => {
  tagForum();
  await expect(setPostTag(post, "question", true)).rejects.toThrow("No Access");
  emit("THREAD_UPDATE", { ...post, owner_id: "1", applied_tags: ["solved", "removed", "mac"] });
  await expect(setPostTag(post, "solved", false)).rejects.toThrow("No Access");
  await expect(setPostTag(post, "removed", true)).rejects.toThrow("No Access");
  expect(request).not.toHaveBeenCalled();
  request.mockResolvedValueOnce({ status: 200, body: { ...post, applied_tags: ["solved", "mac", "question"] } });
  await setPostTag(post, "question", true);
  expect(request).toHaveBeenCalledWith("PATCH", "/channels/112", null, { applied_tags: ["solved", "mac", "question"] });
  expect(getChannel(post.id)?.applied_tags).toEqual(["solved", "mac", "question"]);
});

test("managers edit media posts but never private threads, reports, media threads or locked closed posts", async () => {
  tagForum(Permissions.MANAGE_THREADS);
  emit("CHANNEL_UPDATE", { id: "110", type: ChannelType.GUILD_MEDIA });
  const parent = getChannel("110");
  expect(postTagAccess(post, parent)).toBe("manage");
  expect(postTagAccess(thread, parent)).toBeNull();
  expect(postTagAccess({ ...post, type: ChannelType.MEDIA_THREAD }, parent)).toBeNull();
  expect(postTagAccess({ ...post, flags: 1 << 19 }, parent)).toBeNull();
  emit("THREAD_UPDATE", { ...post, thread_metadata: { ...archived, locked: true } });
  await expect(setPostTag(post, "solved", true)).rejects.toThrow("No Access");
  expect(request).not.toHaveBeenCalled();
});

test("an author's queued edits count moderator-only tags toward the 5-tag limit", async () => {
  tagForum();
  const applied = ["mac", "bug", "solved", "help"];
  emit("THREAD_UPDATE", { ...post, owner_id: "1", applied_tags: applied });
  const finish = startRequest();
  const first = setPostTag(post, "question", true);
  const overLimit = setPostTag(post, "audio", true);
  const remove = setPostTag(post, "mac", false);
  expect(request).toHaveBeenCalledOnce();
  const remaining = ["bug", "solved", "help", "question"];
  request.mockResolvedValueOnce({ status: 200, body: { ...post, applied_tags: remaining } });
  finish({ ...post, applied_tags: [...applied, "question"] });
  await Promise.all([first, overLimit, remove]);
  expect(request.mock.calls.map((call) => call[3])).toEqual([{ applied_tags: [...applied, "question"] }, { applied_tags: remaining }]);
  expect(getChannel(post.id)?.applied_tags).toEqual(remaining);
});

test("thread membership changes reject a foreign guild without granting or revoking private access", () => {
  emit("THREAD_UPDATE", { ...thread, member, member_count: 2, member_ids_preview: ["1", "2"] });
  const remove = { id: thread.id, member_count: 1, removed_member_ids: ["1"] };
  emit("THREAD_MEMBERS_UPDATE", { ...remove, guild_id: "other" });
  expect(canReadHistory(getChannel(thread.id))).toBe(true);
  expect(getChannel(thread.id)).toMatchObject({ member, member_count: 2, member_ids_preview: ["1", "2"] });
  emit("THREAD_MEMBERS_UPDATE", { ...remove, guild_id: "100" });
  expect(canReadHistory(getChannel(thread.id))).toBe(false);
  expect(getChannel(thread.id)).toMatchObject({ member_count: 1, member_ids_preview: ["2"] });

  const add = { id: thread.id, added_members: [member], member_count: 2, member_ids_preview: ["1", "2"] };
  emit("THREAD_MEMBERS_UPDATE", { ...add, guild_id: "other" });
  expect(canReadHistory(getChannel(thread.id))).toBe(false);
  expect(getChannel(thread.id)).toMatchObject({ member_count: 1, member_ids_preview: ["2"] });
  emit("THREAD_MEMBERS_UPDATE", { ...add, guild_id: "100" });
  expect(canReadHistory(getChannel(thread.id))).toBe(true);
  expect(getChannel(thread.id)).toMatchObject({ member, member_count: 2, member_ids_preview: ["1", "2"] });
});

test("own thread member updates respect guild scope and still accept local settings responses", () => {
  emit("THREAD_MEMBER_UPDATE", { ...member, guild_id: "other", flags: 9 });
  expect(getChannel(thread.id)?.member?.flags).toBe(0);
  emit("THREAD_MEMBER_UPDATE", { ...member, guild_id: "100", flags: 9 });
  expect(getChannel(thread.id)?.member?.flags).toBe(9);
  emit("THREAD_MEMBER_UPDATE", { ...member, flags: 8 });
  expect(getChannel(thread.id)?.member?.flags).toBe(8);
});

const reopenAccess = Permissions.MANAGE_THREADS | Permissions.SEND_MESSAGES | Permissions.SEND_MESSAGES_IN_THREADS;

test("tag changes reopen first and include other edits made during reopening", async () => {
  tagForum(reopenAccess);
  emit("THREAD_UPDATE", { ...post, thread_metadata: archived });
  request.mockResolvedValueOnce({ status: 200, body: { ...post, thread_metadata: { archived: false }, applied_tags: ["bug"] } });
  request.mockResolvedValueOnce({ status: 200, body: { ...post, applied_tags: ["bug", "solved"] } });
  await setPostTag(post, "solved", true);
  expect(request.mock.calls.map((call) => call[3])).toEqual([{ archived: false }, { applied_tags: ["bug", "solved"] }]);
});

test("permission loss during reopen stops tag changes and later queued clicks", async () => {
  tagForum(reopenAccess);
  emit("THREAD_UPDATE", { ...post, thread_metadata: archived });
  const finish = startRequest();
  const first = setPostTag(post, "solved", true);
  const second = setPostTag(post, "bug", true);
  tagForum();
  finish({ ...post, thread_metadata: { archived: false } });
  await expect(first).rejects.toThrow("No Access");
  await expect(second).rejects.toThrow("No Access");
  expect(request).toHaveBeenCalledOnce();
});

test("a tag response cannot overwrite a more recent gateway edit or affect another session", async () => {
  tagForum(Permissions.MANAGE_THREADS);
  const finish = startRequest();
  const update = setPostTag(post, "mac", true);
  emit("THREAD_UPDATE", { ...post, applied_tags: ["bug"] });
  finish({ ...post, applied_tags: ["mac"] });
  await update;
  expect(getChannel(post.id)?.applied_tags).toEqual(["bug"]);
  const logout = startRequest();
  const inFlight = setPostTag(post, "mac", true);
  const queued = setPostTag(post, "question", true);
  emit("LOGOUT", null);
  logout({ ...post, applied_tags: ["bug", "mac"] });
  await expect(inFlight).rejects.toMatchObject({ name: "AbortError" });
  await expect(queued).rejects.toThrow("No Access");
  expect(request).toHaveBeenCalledTimes(2);
});

const previous = { ...post, id: "113", flags: 34 };

test("replacing a pin reopens the chosen post, preserving each post's other flags", async () => {
  managePosts();
  emit("THREAD_CREATE", previous);
  emit("THREAD_UPDATE", { ...post, flags: 16, thread_metadata: archived });
  const confirm = vi.fn(async () => true);
  request.mockResolvedValueOnce({ status: 200, body: { ...previous, flags: 32 } });
  request.mockResolvedValueOnce({ status: 200, body: { ...post, flags: 18, thread_metadata: { archived: false } } });
  await togglePostPin(post, confirm);
  expect(confirm).toHaveBeenCalledOnce();
  expect(request.mock.calls).toEqual([
    ["PATCH", "/channels/113", null, { flags: 32 }],
    ["PATCH", "/channels/112", null, { flags: 18, archived: false }],
  ]);
  expect(getChannel(previous.id)?.flags).toBe(32);
  const reopened = getChannel(post.id);
  assert.isDefined(reopened);
  expect(reopened.thread_metadata?.archived).toBe(false);
  request.mockResolvedValueOnce({ status: 200, body: { ...post, flags: 16 } });
  await togglePostPin(reopened, confirm);
  expect(request).toHaveBeenLastCalledWith("PATCH", "/channels/112", null, { flags: 16 });
  expect(confirm).toHaveBeenCalledOnce();
});

test("a pending pin blocks a second write and rollback keeps concurrent membership changes", async () => {
  managePosts();
  emit("THREAD_CREATE", { ...previous, flags: 0 });
  let fail!: (response: APIResponse) => void;
  request.mockReturnValueOnce(new Promise<APIResponse>((resolve) => { fail = resolve; }));
  const confirm = vi.fn(async () => true);
  const pin = togglePostPin(post, confirm);
  expect(getChannel(post.id)?.flags).toBe(2);
  await togglePostPin({ ...previous, flags: 0 }, confirm);
  emit("THREAD_MEMBER_UPDATE", { id: post.id, user_id: "1", flags: 8 });
  fail({ status: 403, body: { message: "denied" } });
  await expect(pin).rejects.toThrow("denied");
  expect(getChannel(post.id)?.member?.flags).toBe(8);
  expect((getChannel(post.id)?.flags ?? 0) & 2).toBe(0);
  expect(request.mock.calls).toEqual([["PATCH", "/channels/112", null, { flags: 2 }]]);
  expect(confirm).not.toHaveBeenCalled();
});

test("canceling or confirming a stale replacement never removes someone else's new pin", async () => {
  managePosts();
  emit("THREAD_CREATE", previous);
  await togglePostPin(post, async () => false);
  await togglePostPin(post, async () => {
    emit("THREAD_UPDATE", { ...previous, flags: 32 });
    emit("THREAD_CREATE", { ...previous, id: "114" });
    return true;
  });
  expect(request).not.toHaveBeenCalled();
  expect(getChannel("114")?.flags).toBe(34);
});

test("an account change while confirming invalidates the request even for another moderator", async () => {
  managePosts();
  emit("THREAD_CREATE", previous);
  await togglePostPin(post, async () => {
    emit("READY", { user: { id: "2" }, guilds: [{ id: "100", owner_id: "2", roles: [],
      channels: [{ id: "110", type: ChannelType.GUILD_FORUM }], threads: [previous, post] }] });
    return true;
  });
  expect(canPinPost(post)).toBe(true);
  expect(request).not.toHaveBeenCalled();
});

test("losing Manage Threads during replacement stops the second write", async () => {
  managePosts();
  emit("THREAD_CREATE", previous);
  request.mockImplementationOnce(async () => {
    emit("CHANNEL_UPDATE", { id: "110", permission_overwrites: [] });
    return { status: 200, body: { ...previous, flags: 32 } };
  });
  await togglePostPin(post, async () => true);
  expect(request.mock.calls).toEqual([["PATCH", "/channels/113", null, { flags: 32 }]]);
});

test("failed unpin leaves the current pin intact and a later gateway update wins over rollback", async () => {
  managePosts();
  emit("THREAD_CREATE", previous);
  request.mockResolvedValueOnce({ status: 403, body: { message: "denied" } });
  await expect(togglePostPin(post, async () => true)).rejects.toThrow("denied");
  expect(getChannel(previous.id)?.flags).toBe(34);
  request.mockImplementationOnce(async () => {
    emit("THREAD_UPDATE", { ...previous, flags: 64 });
    return { status: 403, body: { message: "denied" } };
  });
  await expect(togglePostPin(post, async () => true)).rejects.toThrow("denied");
  expect(request).toHaveBeenCalledTimes(2);
  expect(getChannel(previous.id)?.flags).toBe(64);
});

test("search preserves the raw cursor when a membership ends and a second result disappears", async () => {
  const finish = startRequest();
  const pending = searchThreads("110", "private", { offset: 25 });
  emit("THREAD_MEMBERS_UPDATE", { guild_id: "100", id: thread.id, removed_member_ids: ["1"] });
  emit("THREAD_DELETE", post);
  finish({ threads: [thread, post], members: [member], has_more: true });
  expect(await pending).toEqual({ threads: [], next_offset: 27, has_more: true });
  expect(getChannel(post.id)).toBeUndefined();
  expect(canReadHistory(getChannel(thread.id))).toBe(false);
});

test("a late archived private result cannot reverse a scoped thread sync", async () => {
  const finish = startRequest();
  const pending = loadArchivedThreads("110");
  emit("THREAD_LIST_SYNC", { guild_id: "100", channel_ids: ["110"], threads: [thread, post] });
  const visible = { ...post, id: "113", thread_metadata: archived };
  finish({ threads: [{ ...thread, thread_metadata: archived }, visible], members: [member], total_results: 2 });
  expect(await pending).toEqual({ threads: [visible], next_offset: 2, has_more: false });
  expect(getChannel(thread.id)?.member).toBeUndefined();
});

test("concurrent thread links share only the read and check their own server and parent", async () => {
  const target = { ...post, id: "113", thread_metadata: archived };
  const finish = startRequest();
  const wrong = resolveThread(target.id, "100", "120");
  const other = resolveThread(target.id, "200", "110");
  const panel = resolveThread(target.id, "100", "110");
  const page = resolveThread(target.id, "100");
  finish(target);
  expect(await Promise.all([wrong, other, panel, page])).toMatchObject([undefined, undefined, target, target]);
  expect(request).toHaveBeenCalledOnce();
});

test("a second login does not inherit a pending archive lookup or lose its replacement", async () => {
  const target = { ...post, id: "113", thread_metadata: archived };
  const stale = startRequest();
  const old = resolveThread(target.id, "100", "110");
  emit("READY", { user: { id: "1" }, guilds: [{ id: "100", owner_id: "1", roles: [],
    channels: [{ id: "110", type: ChannelType.GUILD_FORUM }] }] });
  const finish = startRequest();
  const fresh = resolveThread(target.id, "100", "110");
  stale(target);
  await expect(old).rejects.toMatchObject({ name: "AbortError" });
  expect(getChannel(target.id)).toBeUndefined();
  const duplicate = resolveThread(target.id, "100");
  const replacement = { ...target, name: "New name" };
  finish(replacement);
  expect(await Promise.all([fresh, duplicate])).toMatchObject([replacement, replacement]);
  expect(request).toHaveBeenCalledTimes(2);
});

test("a failed thread lookup can be retried and a changed parent cannot redirect the reply", async () => {
  const target = { ...post, id: "113", thread_metadata: archived };
  request.mockResolvedValueOnce({ status: 404, body: { message: "Missing" } });
  await expect(resolveThread(target.id, "100", "110")).rejects.toThrow();
  const finish = startRequest();
  const pending = resolveThread(target.id, "100", "110");
  emit("THREAD_CREATE", { ...target, parent_id: "120" });
  finish(target);
  expect(await pending).toBeUndefined();
  expect(getChannel(target.id)?.parent_id).toBe("120");
  expect(request).toHaveBeenCalledTimes(2);
});

test("a thread link can resolve an archive but not a deleted or unrelated thread", async () => {
  const target = { ...post, id: "113", thread_metadata: archived };
  const finish = startRequest();
  const pending = resolveThread(target.id, "100", "110");
  emit("THREAD_DELETE", target);
  finish(target);
  expect(await pending).toBeUndefined();
  request.mockResolvedValue({ status: 200, body: target });
  expect(await resolveThread(target.id, "100", "200")).toBeUndefined();
  expect(getChannel(target.id)).toBeUndefined();
  expect(await resolveThread(target.id, "100", "110")).toMatchObject(target);
});

test("spoiler post metadata stays navigable while hidden content is never requested or imported", async () => {
  emit("THREAD_UPDATE", { ...post, flags: 2097152 });
  const marked = getChannel(post.id);
  expect(listedThread(post.id, "110")).toBe(marked);
  expect(listedThread(post.id, "999")).toBeUndefined();
  expect(await loadForumPosts("110", [post.id])).toEqual({});
  expect(request).not.toHaveBeenCalled();
  const search = startRequest();
  const page = searchThreads("110", "Public");
  search({ threads: [marked], has_more: false });
  expect((await page).threads.map((thread) => thread.id)).toEqual([post.id]);
  setSpoilerAgreement(post.id, true);
  expect(canReadHistory(getChannel(post.id))).toBe(true);
  const finish = startRequest();
  const pending = loadForumPosts("110", [post.id]);
  setSpoilerAgreement(post.id, false);
  finish({ threads: { [post.id]: { first_message: { id: post.id, channel_id: post.id, author: { id: "900", username: "spoiler" } } } } });
  expect(await pending).toEqual({});
  expect(getUser("900")).toBeUndefined();
});

test("a revoked post and a mismatched preview cannot add their authors to the client", async () => {
  const finish = startRequest();
  const pending = loadForumPosts("110", [thread.id, post.id]);
  emit("THREAD_MEMBERS_UPDATE", { guild_id: "100", id: thread.id, removed_member_ids: ["1"] });
  const first = { id: thread.id, channel_id: thread.id, author: { id: "900", username: "private" } };
  finish({ threads: { [thread.id]: { first_message: first }, [post.id]: { first_message: first } } });
  expect(await pending).toEqual({});
  expect(getUser("900")).toBeUndefined();
});

test("search and mentions keep their page boundaries without caching a former thread's authors", async () => {
  const search = startRequest();
  const pendingSearch = searchMessages("guild", "100", {});
  const mentions = startRequest();
  const pendingMentions = fetchMentions({});
  emit("THREAD_MEMBERS_UPDATE", { id: thread.id, removed_member_ids: ["1"] });
  const denied = { id: "500", channel_id: thread.id, author: { id: "900", username: "restricted" } };
  const visible = { id: "501", channel_id: post.id, author: { id: "901", username: "visible" } };
  const unrelated = { id: "502", channel_id: post.id, guild_id: "999", author: { id: "902", username: "other" } };
  search({ messages: [[denied], [visible], [unrelated]], total_results: 26 });
  mentions([visible, unrelated, denied]);
  expect(await pendingSearch).toMatchObject({ status: "ok", body: { messages: [[visible]], total_results: 26 } });
  expect((await pendingMentions).at(-1)?.id).toBe("500");
  expect(getUser("900")).toBeUndefined();
  expect(getUser("901")?.username).toBe("visible");
  expect(getUser("902")).toBeUndefined();
});

test("changing accounts cancels an outstanding server search before importing authors", async () => {
  const finish = startRequest();
  const pending = searchMessages("guild", "100", { content: "public" });
  emit("READY", { user: { id: "2" }, guilds: [] });
  finish({ messages: [[{ id: "123", channel_id: "112", author: { id: "900" }, hit: true }]], total_results: 1 });
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(getUser("900")).toBeUndefined();
});
