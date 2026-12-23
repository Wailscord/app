import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { APIResponse } from "@/platform/types";
import { emit, getUser } from "@/stores";
import { editNote, loadNote, saveNote, useNoteStore } from "./notes";
import { loadProfile, useProfileStore, watchProfileLink } from "./profileStore";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, AppService: {}, proxied: (url: string) => url }));

const user = { id: "2", username: "nova" };
const friends = [{ id: "3", username: "Zed" }, { id: "4", username: "ada" }];

function pendingReply() {
  let finish!: (response: APIResponse) => void;
  request.mockReturnValueOnce(new Promise<APIResponse>((resolve) => { finish = resolve; }));
  return (body: unknown, status = 200) => finish({ status, body });
}

function ready(id: string) {
  emit("READY", {
    user: { id, username: "local" }, guilds: [{ id: "10" }, { id: "11" }],
    user_settings: { guildFolders: { folders: [{ id: "99", guildIds: ["11", "10"] }] } },
  });
}

beforeEach(() => ready("1"));
afterEach(() => {
  emit("LOGOUT", null);
  request.mockReset();
});

test("profile links share one lookup while visible and never commit after the last source disappears", async () => {
  const finish = pendingReply();
  const first = watchProfileLink(user.id, "10", () => true);
  let readable = true;
  const second = watchProfileLink(user.id, "10", () => readable);
  first?.();
  await Promise.resolve();
  expect(request.mock.calls).toEqual([["GET", "/users/2/profile", {
    guild_id: ["10"], with_mutual_guilds: ["true"], with_mutual_friends: ["true"], with_mutual_friends_count: ["false"],
  }, undefined]]);
  readable = false;
  finish({ user, mutual_friends: friends });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(getUser(user.id)).toBeUndefined();
  expect(getUser("3")).toBeUndefined();
  second?.();
});

test("an activity lookup omits mutual data and cannot satisfy or overwrite a full profile", async () => {
  const receive = pendingReply();
  watchProfileLink(user.id, undefined, () => true, "activity");
  await Promise.resolve();
  expect(request.mock.calls).toEqual([["GET", "/users/2/profile", {
    with_mutual_guilds: ["false"], with_mutual_friends: ["false"], with_mutual_friends_count: ["false"],
  }, undefined]]);
  receive({ user, widgets: [] });
  await new Promise(resolve => setTimeout(resolve, 0));
  const cached = () => useProfileStore.getState().profiles.get("2:")?.profile;
  expect(cached()?.widgets).toEqual([]);
  request.mockResolvedValueOnce({ status: 200, body: { user, mutual_friends: [...friends] } });
  await loadProfile(user.id, null, false, "popout");
  expect(cached()?.mutual_friends?.map(friend => friend.username)).toEqual(["ada", "Zed"]);
  watchProfileLink(user.id, undefined, () => true, "activity");
  await Promise.resolve();
  expect(request).toHaveBeenCalledTimes(2);
});

test("a late game card response does not restore a blocked profile", async () => {
  const receive = pendingReply();
  watchProfileLink(user.id, undefined, () => true, "activity");
  await Promise.resolve();
  emit("RELATIONSHIP_ADD", { id: user.id, type: 2, user });
  receive({ user, widgets: [{ id: "10", data: { type: "application", application_id: "20" } }] });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(useProfileStore.getState().profiles.has("2:")).toBe(false);
});

test("a modal supersedes a pending profile link and sign-out discards the next lookup", async () => {
  const delayed = pendingReply();
  const release = watchProfileLink(user.id, undefined, () => true);
  await Promise.resolve();
  request.mockResolvedValueOnce({ status: 200, body: { user, mutual_friends: [...friends] } });
  await loadProfile(user.id, null, false, "modal");
  delayed({ user: { ...user, username: "outdated" } });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(getUser(user.id)?.username).toBe("nova");
  release?.();
  const late = pendingReply();
  watchProfileLink("5", undefined, () => true);
  await Promise.resolve();
  emit("LOGOUT", null);
  ready("1");
  late({ user: { ...user, id: "5" }, mutual_friends: friends });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(getUser("5")).toBeUndefined();
  expect(getUser("3")).toBeUndefined();
});

test("a profile rate limit pauses other authors and jobs that lost access do not spend the next window", async () => {
  vi.useFakeTimers({ now: Date.UTC(2040, 0, 1) });
  try {
    request.mockResolvedValueOnce({ status: 429, body: { retry_after: 12 } })
      .mockImplementation(async (_method: string, path: string) => ({ status: 200, body: { user: { ...user, id: path.split("/")[2] } } }));
    watchProfileLink("2", undefined, () => true);
    await vi.advanceTimersByTimeAsync(11_999);
    watchProfileLink("3", undefined, () => true);
    await vi.advanceTimersByTimeAsync(1);
    expect(request).toHaveBeenCalledTimes(1);
    for (let i = 3; i <= 55; i++) watchProfileLink(String(i), undefined, () => i !== 4);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(request).toHaveBeenCalledTimes(50);
    expect(getUser("4")).toBeUndefined();
    expect(getUser("52")?.id).toBe("52");
    expect(getUser("53")).toBeUndefined();
    await vi.advanceTimersByTimeAsync(600_000);
    watchProfileLink("53", undefined, () => true);
    await vi.advanceTimersByTimeAsync(0);
    expect(getUser("53")?.id).toBe("53");
  } finally { vi.useRealTimers(); }
});

test("a delayed popout cannot replace a full profile or clear its sorted mutual friends", async () => {
  const finish = pendingReply();
  const popout = loadProfile(user.id, null, false, "popout");
  const apps = [{ application: { id: "123", name: "Foundry" }, metadata: { worlds: "42" } }];
  request.mockResolvedValueOnce({ status: 200, body: {
    user, application_role_connections: apps, mutual_friends_count: 2, mutual_guilds: [{ id: "10" }, { id: "12" }, { id: "11", nick: "n" }],
  } }).mockResolvedValueOnce({ status: 200, body: [...friends] });
  await loadProfile(user.id, null, false, "modal");
  finish({ user: { ...user, username: "old" }, mutual_friends: [] });
  await popout;
  expect(getUser(user.id)?.username).toBe("nova");
  expect([...useProfileStore.getState().profiles.values()][0].profile).toMatchObject({
    mutual_friends: [friends[1], friends[0]], mutual_guilds: [{ id: "11", nick: "n" }, { id: "10" }],
    application_role_connections: apps,
  });
});

test("removing a friend invalidates their profile while mutual friends are in flight", async () => {
  request.mockResolvedValueOnce({ status: 200, body: { user, mutual_friends_count: 2 } });
  const finish = pendingReply();
  const loading = loadProfile(user.id, null, false, "modal");
  await vi.waitFor(() => expect(getUser(user.id)?.username).toBe("nova"));
  emit("RELATIONSHIP_REMOVE", { id: user.id });
  finish(friends);
  await loading;
  expect(useProfileStore.getState().profiles.size).toBe(0);
  expect(getUser("3")).toBeUndefined();
});

test("a replaced login discards old profiles and private notes, even for the same account", async () => {
  const notes = useNoteStore.getState().notes;
  const profileReply = pendingReply();
  const noteReply = pendingReply();
  const profile = loadProfile(user.id, "10", false, "modal");
  const note = loadNote(notes, user.id);
  emit("LOGOUT", null);
  ready("1");
  profileReply({ user, mutual_friends: friends });
  noteReply({ user_id: "1", note_user_id: user.id, note: "old login" });
  await Promise.all([profile, note]);
  expect(getUser(user.id)).toBeUndefined();
  expect(useProfileStore.getState().profiles.size).toBe(0);
  expect(useNoteStore.getState().notes.has(user.id)).toBe(false);
});

test("a gateway update takes precedence over a delayed GET without overwriting a local draft", async () => {
  const notes = useNoteStore.getState().notes;
  const finish = pendingReply();
  const loading = loadNote(notes, user.id);
  emit("USER_NOTE_UPDATE", { id: user.id, note: "synced" });
  editNote(notes, user.id, "in progress");
  finish({ note_user_id: user.id, note: "obsolete" });
  await loading;
  expect(notes.get(user.id)).toMatchObject({ saved: "synced", draft: "in progress" });
  emit("USER_NOTE_UPDATE", { id: user.id, note: null });
  expect(notes.get(user.id)).toMatchObject({ saved: "", draft: "in progress" });
});

test("wrong note owners and subjects cannot be edited as empty notes, but a 404 can", async () => {
  const notes = useNoteStore.getState().notes;
  for (const [owner, subject] of [["1", "3"], ["3", "2"]]) {
    request.mockResolvedValueOnce({ status: 200, body: { user_id: owner, note_user_id: subject, note: "other" } });
    await loadNote(notes, user.id);
    expect(notes.get(user.id)?.failed).toBe(true);
    expect(notes.get(user.id)?.saved).toBeUndefined();
  }
  request.mockResolvedValueOnce({ status: 404, body: { message: "No note" } });
  await loadNote(notes, user.id);
  expect(notes.get(user.id)).toMatchObject({ failed: false, saved: "" });
});

test("queued note saves keep the latest edit through a failure and can restore the original value", async () => {
  const notes = useNoteStore.getState().notes;
  emit("USER_NOTE_UPDATE", { id: user.id, note: "original" });
  const finish = pendingReply();
  editNote(notes, user.id, "first");
  const first = saveNote(notes, user.id, "first");
  editNote(notes, user.id, "original");
  request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  const restore = saveNote(notes, user.id, "original");
  expect(request).toHaveBeenCalledTimes(1);
  finish(null, 204);
  await first;
  await expect(restore).rejects.toThrow("Denied");
  expect(notes.get(user.id)).toMatchObject({ saved: "first", draft: "original" });
  request.mockResolvedValueOnce({ status: 204, body: null });
  await saveNote(notes, user.id, "original");
  expect(notes.get(user.id)?.saved).toBe("original");
  expect(notes.get(user.id)?.draft).toBeUndefined();
});

test("returning to an earlier draft while a save is pending keeps it available for retry", async () => {
  const notes = useNoteStore.getState().notes;
  const finish = pendingReply();
  request.mockResolvedValueOnce({ status: 204, body: null }).mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  const writes = ["first", "second", "first"].map((value) => {
    editNote(notes, user.id, value);
    return saveNote(notes, user.id, value);
  });
  finish(null, 204);
  await expect(Promise.all(writes)).rejects.toThrow("Denied");
  expect(notes.get(user.id)).toMatchObject({ saved: "second", draft: "first" });
});

test("queued note edits never run on another account", async () => {
  const notes = useNoteStore.getState().notes;
  const finish = pendingReply();
  const first = saveNote(notes, user.id, "private");
  const second = saveNote(notes, user.id, "also private");
  ready("5");
  emit("USER_NOTE_UPDATE", { id: user.id, note: "new account" });
  finish(null, 204);
  await Promise.all([first, second]);
  expect(request).toHaveBeenCalledTimes(1);
  expect(useNoteStore.getState().notes.get(user.id)?.saved).toBe("new account");
});
