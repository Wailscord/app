import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit } from "./dispatcher";
import {
  archivedAvatarURL, currentAvatar, deleteRecentAvatar, invalidateRecentAvatars, loadRecentAvatars, useRecentAvatars,
} from "./recentAvatars";

const native = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));

const state = useRecentAvatars.getState;
const first = { id: "903", storage_hash: "a_0123456789abcdef0123456789abcdef", description: "Rain" };
const second = { id: "902", storage_hash: "fedcba9876543210fedcba9876543210", description: null };
const history = (...avatars: unknown[]) => ({ status: 200, body: { avatars } });
const deleted = { status: 204, body: null };
function delay() {
  let finish!: (response: unknown) => void;
  native.request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  return finish;
}
function ready() {
  emit("READY", { user: { id: "101", username: "user" }, guilds: [], session_id: "gateway", auth_session_id_hash: "session" });
}

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  ready();
});
afterEach(() => {
  emit("LOGOUT", null);
  vi.useRealTimers();
  vi.resetAllMocks();
});

test("simultaneous opens share one read and expired history refreshes after five minutes", async () => {
  const finish = delay();
  const open = loadRecentAvatars(), reopen = loadRecentAvatars();
  finish(history(first, second));
  await Promise.all([open, reopen]);
  const [animated, still] = state().avatars;
  expect(animated.description).toBe("Rain");
  expect(still.description).toBeNull();
  expect(archivedAvatarURL("101", animated, 1024, true)).toBe("https://cdn.discordapp.com/avatars/101/archived/903/a_0123456789abcdef0123456789abcdef.gif?size=1024");
  expect(archivedAvatarURL("101", animated, 56, false)).toMatch(/\.png\?size=56$/);
  expect(archivedAvatarURL("101", still, 1024, true)).toMatch(/\.png\?size=1024$/);
  vi.advanceTimersByTime(299_999);
  await loadRecentAvatars();
  expect(native.request.mock.calls).toEqual([["GET", "/users/@me/avatars", null, undefined]]);
  vi.advanceTimersByTime(1);
  native.request.mockResolvedValueOnce(history(second));
  await loadRecentAvatars();
  expect(currentAvatar(animated)).toBe(false);
  expect(currentAvatar(still)).toBe(true);
});

test("a save expires an in-flight read without invalidating the draft until its image is replaced", async () => {
  native.request.mockResolvedValueOnce(history(first));
  await loadRecentAvatars();
  const [draft] = state().avatars;
  invalidateRecentAvatars();
  const finish = delay();
  const old = loadRecentAvatars();
  invalidateRecentAvatars();
  expect(currentAvatar(draft)).toBe(true);
  native.request.mockResolvedValueOnce(history({ ...first, storage_hash: second.storage_hash }));
  await loadRecentAvatars();
  finish(history(first));
  await old;
  expect(state().avatars[0].storageHash).toBe(second.storage_hash);
  expect(currentAvatar(draft)).toBe(false);
  expect(await deleteRecentAvatar(draft)).toBe(false);
  expect(native.request).toHaveBeenCalledTimes(3);
});

test("a late refresh cannot resurrect a removed image, and a failed DELETE keeps it selectable", async () => {
  native.request.mockResolvedValueOnce(history(first, second));
  await loadRecentAvatars();
  const [avatar, other] = state().avatars;
  native.request.mockResolvedValueOnce({ status: 403, body: {} });
  expect(await deleteRecentAvatar(avatar)).toBe(false);
  expect(currentAvatar(avatar)).toBe(true);
  invalidateRecentAvatars();
  const finish = delay();
  const stale = loadRecentAvatars();
  const remove = delay();
  const removing = deleteRecentAvatar(avatar);
  expect(currentAvatar(avatar)).toBe(false);
  expect(await deleteRecentAvatar(avatar)).toBe(false);
  remove(deleted);
  expect(await removing).toBe(true);
  finish(history(first, second));
  await stale;
  expect(native.request).toHaveBeenLastCalledWith("DELETE", "/users/@me/avatars/903", null, undefined);
  expect(state().avatars).toEqual([other]);
  expect(currentAvatar(avatar)).toBe(false);
  expect(currentAvatar(other)).toBe(true);
});

test.each(["AUTH_SESSION_CHANGE", "CONNECTION_CLOSED", "LOGOUT"])("a late read and delete cannot affect a new login after %s", async (event) => {
  native.request.mockResolvedValueOnce(history(first));
  await loadRecentAvatars();
  const [old] = state().avatars;
  const remove = delay();
  const deleting = deleteRecentAvatar(old);
  invalidateRecentAvatars();
  const finish = delay();
  const reading = loadRecentAvatars();
  emit(event, {});
  expect(state().avatars).toEqual([]);
  ready();
  native.request.mockResolvedValueOnce(history(first));
  await loadRecentAvatars();
  const [fresh] = state().avatars;
  remove(deleted);
  finish(history(second));
  await Promise.all([deleting, reading]);
  expect(currentAvatar(old)).toBe(false);
  expect(currentAvatar(fresh)).toBe(true);
  expect(state().avatars).toEqual([fresh]);
});

test.each([
  { avatars: null }, { avatars: [null] }, { avatars: [first, first] }, { avatars: [{ ...first, id: "../1" }] },
  { avatars: [{ ...first, storage_hash: "../bad?size=42" }] }, { avatars: [{ ...second, description: 5 }] },
  { avatars: Array.from({ length: 7 }, (_, index) => ({ ...first, id: String(index + 1) })) },
])("invalid history is not cached and a retry can return a genuinely empty list (%#)", async (body) => {
  native.request.mockResolvedValueOnce({ status: 200, body }).mockResolvedValueOnce(history());
  await loadRecentAvatars();
  expect(state()).toMatchObject({ status: "error", avatars: [] });
  await loadRecentAvatars();
  expect(state()).toMatchObject({ status: "ready", avatars: [] });
});
