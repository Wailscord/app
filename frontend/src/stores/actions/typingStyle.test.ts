import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { defaultTypingStyle, extraTypingPresets, typingExperiment } from "@/discord/typingStyle";
import type { CurrentUser } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { emit } from "../dispatcher";
import { useExperimentStore } from "../experiments";
import { getCurrentUser } from "../user";
import { typingStyleDraft } from "./typingStyle";

const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const modal = vi.hoisted(() => ({ open: vi.fn(), close: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (s: string) => s }));
vi.mock("@/views/menus/shared", () => ({ openModal: modal.open }));

const one = { ...defaultTypingStyle, typing_suggestion: 1 }, two = { ...one, typing_suggestion: 2 };
const extra = { ...one, typing_suggestion: 8 };
const custom = { custom_emoji_id: "301", animated: true };
const trio = { ...one, animation: 2, emojis: [custom, custom, custom] };
const joined = "2026-01-01T00:00:00Z";
const denied = { active_perks_bitmask: ["0"] }, granted = { active_perks_bitmask: [String(1n << 34n)] };

function ready(fields: Partial<CurrentUser> = {}, bucket = 1) {
  const user = { id: "10", username: "local", premium_type: 2, typing_indicator_style: null, ...fields };
  emit("READY", { user, session_id: "gateway", auth_session_id_hash: "login",
    apex_experiments: { assignments: { 1: { [user.id]: { assignments: [[murmurhash3(typingExperiment), bucket]] } } } },
    guilds: [{ id: "200", joined_at: joined, members: [{ user_id: user.id, roles: ["201"], joined_at: joined }],
      roles: [{ id: "200", permissions: "0" }, { id: "201", permissions: "0" }],
      emojis: [{ id: custom.custom_emoji_id, name: "party", animated: true, roles: ["201"], available: true }] }],
  });
}

function assign(name: string, bucket: number) {
  const id = murmurhash3(name), user = new Map(useExperimentStore.getState().user);
  user.set(id, [id, bucket]);
  useExperimentStore.setState({ user });
}

function open() {
  const { getSnapshot, subscribe } = typingStyleDraft();
  let snapshot = getSnapshot();
  const close = subscribe(() => { snapshot = getSnapshot(); });
  return { snapshot: () => snapshot, change: snapshot.change, close };
}

function delay() {
  let finish!: (response: unknown) => void;
  native.request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  return finish;
}

beforeEach(() => {
  vi.useFakeTimers();
  modal.open.mockReturnValue(modal.close);
  native.request.mockImplementation((_method, _path, _query, fields) => Promise.resolve({ status: 200,
    body: { id: "10", username: "stale", premium_type: 0, ...fields } }));
});
afterEach(() => {
  emit("LOGOUT", null);
  vi.useRealTimers();
  vi.resetAllMocks();
});

test("only explicit changes schedule a save, two seconds after the last edit", async () => {
  ready();
  const draft = open();
  emit("USER_UPDATE", { id: "10", typing_indicator_style: one });
  expect(draft.snapshot().style).toEqual(one);
  draft.change(two);
  draft.change(one);
  await vi.advanceTimersByTimeAsync(2000);
  draft.change(defaultTypingStyle);
  await vi.advanceTimersByTimeAsync(1999);
  draft.change(two);
  expect(draft.snapshot().style).toEqual(two);
  expect(getCurrentUser()?.typing_indicator_style).toEqual(one);
  emit("USER_UPDATE", { id: "10", username: "renamed" });
  await vi.advanceTimersByTimeAsync(1999);
  expect(native.request).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(native.request).toHaveBeenCalledExactlyOnceWith("PATCH", "/users/@me", null, { typing_indicator_style: two });
  expect(getCurrentUser()).toMatchObject({ username: "renamed", premium_type: 2, typing_indicator_style: two });
});

test("close flushes an immutable wire snapshot without emoji display metadata", async () => {
  ready();
  const draft = open();
  const value = { ...trio, emojis: trio.emojis.map((item) => ({ ...item })) };
  draft.change(value);
  value.emojis[0].custom_emoji_id = "999";
  draft.close();
  await vi.advanceTimersByTimeAsync(0);
  const slot = { custom_emoji_id: "301" };
  expect(native.request).toHaveBeenCalledExactlyOnceWith("PATCH", "/users/@me", null,
    { typing_indicator_style: { ...trio, emojis: [slot, slot, slot] } });
  expect(getCurrentUser()?.typing_indicator_style).toMatchObject({ animation: 2, emojis: [slot, slot, slot] });
});

test("reopening retains the pending preview and serializes a trailing reset behind its gateway echo", async () => {
  ready();
  const finish = delay(), draft = open();
  draft.change(one);
  draft.close();
  const next = open();
  expect(next.snapshot().style).toEqual(one);
  next.change(two);
  await vi.advanceTimersByTimeAsync(2000);
  next.change(defaultTypingStyle);
  emit("USER_UPDATE", { id: "10", typing_indicator_style: one });
  expect(next.snapshot().style).toEqual(defaultTypingStyle);
  next.close();
  expect(native.request).toHaveBeenCalledOnce();
  finish({ status: 200, body: { id: "10", typing_indicator_style: one } });
  await vi.advanceTimersByTimeAsync(0);
  expect(native.request.mock.calls.map((call) => call[3])).toEqual([{ typing_indicator_style: one }, { typing_indicator_style: null }]);
  expect(getCurrentUser()?.typing_indicator_style).toBeNull();
});

test("a failed earlier save neither rolls back the newer draft nor skips its remaining debounce", async () => {
  ready();
  const finish = delay(), draft = open();
  draft.change(one);
  await vi.advanceTimersByTimeAsync(2000);
  draft.change(two);
  finish({ status: 429, body: { retry_after: 1 } });
  await vi.advanceTimersByTimeAsync(1999);
  expect(draft.snapshot()).toMatchObject({ style: two, failed: false });
  expect(native.request).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1);
  expect(getCurrentUser()?.typing_indicator_style).toEqual(two);
  native.request.mockRejectedValueOnce(new Error("private response"));
  draft.change(one);
  await vi.advanceTimersByTimeAsync(2000);
  expect(draft.snapshot()).toMatchObject({ style: two, failed: true });
  draft.change(defaultTypingStyle);
  await vi.advanceTimersByTimeAsync(2000);
  expect(draft.snapshot()).toMatchObject({ style: defaultTypingStyle, failed: false });
});

test("failure of an already due trailing request restores the first confirmed selection", async () => {
  ready();
  const finish = delay(), draft = open();
  draft.change(one);
  await vi.advanceTimersByTimeAsync(2000);
  draft.change(two);
  await vi.advanceTimersByTimeAsync(2000);
  expect(native.request).toHaveBeenCalledOnce();
  native.request.mockResolvedValueOnce({ status: 403, body: {} });
  finish({ status: 200, body: { id: "10", typing_indicator_style: one } });
  await vi.advanceTimersByTimeAsync(0);
  expect(native.request.mock.calls.map((call) => call[3])).toEqual([{ typing_indicator_style: one }, { typing_indicator_style: two }]);
  expect(draft.snapshot()).toMatchObject({ style: one, failed: true });
  expect(getCurrentUser()?.typing_indicator_style).toEqual(one);
});

test.each([{ id: "20", typing_indicator_style: two }, { id: "10" }, { id: "10", typing_indicator_style: one },
  { id: "10", typing_indicator_style: { ...two, emojis: [custom] } }])("rejects an unconfirmed response: %j", async (body) => {
  ready({ typing_indicator_style: one });
  native.request.mockResolvedValueOnce({ status: 200, body });
  const draft = open();
  draft.change(two);
  await vi.advanceTimersByTimeAsync(2000);
  expect(getCurrentUser()?.typing_indicator_style).toEqual(one);
  expect(draft.snapshot()).toMatchObject({ style: one, failed: true });
});

test("a missing or malformed selection never confirms a reset", async () => {
  ready({ typing_indicator_style: two });
  const draft = open();
  for (const body of [{ id: "10" }, { id: "10", typing_indicator_style: {} }]) {
    native.request.mockResolvedValueOnce({ status: 200, body });
    draft.change(defaultTypingStyle);
    await vi.advanceTimersByTimeAsync(2000);
    expect(draft.snapshot()).toMatchObject({ style: two, failed: true });
  }
});

test.each([0, 2])("bucket %i cannot change the account or flush a stale value on close", async (bucket) => {
  ready({}, bucket);
  const draft = open();
  draft.change(one);
  assign(typingExperiment, 1);
  draft.change(two);
  assign(typingExperiment, bucket);
  draft.close();
  await vi.advanceTimersByTimeAsync(2000);
  expect(native.request).not.toHaveBeenCalled();
});

test("local previews and revoked edits never become writes on Nitro gain", async () => {
  ready({ perks: denied });
  const draft = open();
  draft.change(one);
  expect(draft.snapshot().style).toEqual(one);
  emit("USER_UPDATE", { id: "10", perks: granted });
  await vi.advanceTimersByTimeAsync(2000);
  draft.change(two);
  emit("USER_UPDATE", { id: "10", perks: denied });
  emit("USER_UPDATE", { id: "10", perks: granted });
  draft.close();
  await vi.advanceTimersByTimeAsync(2000);
  expect(native.request).not.toHaveBeenCalled();
});

test("only an existing extended preset can be preserved without its experiment", async () => {
  ready({ typing_indicator_style: extra });
  const draft = open();
  draft.change({ ...trio, typing_suggestion: 8 });
  await vi.advanceTimersByTimeAsync(2000);
  expect(getCurrentUser()?.typing_indicator_style).toMatchObject({ animation: 2, typing_suggestion: 8 });
  const other = { ...extra, typing_suggestion: 9 };
  draft.change(other);
  expect(draft.snapshot().failed).toBe(true);
  assign(extraTypingPresets, 1);
  draft.change(other);
  assign(extraTypingPresets, 0);
  assign(extraTypingPresets, 1);
  await vi.advanceTimersByTimeAsync(2000);
  expect(native.request).toHaveBeenCalledOnce();
  draft.change(other);
  await vi.advanceTimersByTimeAsync(2000);
  expect(getCurrentUser()?.typing_indicator_style).toEqual(other);
});

test("partial trios and emoji role loss cannot enter or survive the queue", async () => {
  ready();
  const draft = open();
  draft.change({ ...trio, emojis: [custom] });
  expect(draft.snapshot().failed).toBe(true);
  draft.change(trio);
  expect(draft.snapshot().failed).toBe(false);
  emit("GUILD_MEMBER_UPDATE", { guild_id: "200", user_id: "10", roles: [] });
  expect(draft.snapshot()).toMatchObject({ failed: true, style: defaultTypingStyle });
  draft.change(trio);
  draft.close();
  await vi.advanceTimersByTimeAsync(2000);
  expect(native.request).not.toHaveBeenCalled();
});

test.each(["login", "auth", "gateway", "selection", "Nitro", "experiment", "emoji"])("%s replacement discards in-flight and trailing edits", async (reason) => {
  ready();
  const finish = delay(), draft = open();
  draft.change(trio);
  await vi.advanceTimersByTimeAsync(2000);
  draft.change({ ...trio, animation: 1 });
  if (reason === "login") ready({ id: "20" });
  if (reason === "auth") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "login" });
  if (reason === "gateway") { emit("CONNECTION_CLOSED", {}); emit("CONNECTION_OPEN", {}); }
  if (reason === "selection") emit("USER_UPDATE", { id: "10", typing_indicator_style: two });
  if (reason === "Nitro") emit("USER_UPDATE", { id: "10", perks: denied });
  if (reason === "experiment") assign(typingExperiment, 2);
  if (reason === "emoji") emit("GUILD_MEMBER_UPDATE", { guild_id: "200", user_id: "10", roles: [] });
  draft.close();
  finish({ status: 200, body: { id: "10", typing_indicator_style: trio } });
  await vi.advanceTimersByTimeAsync(2000);
  expect(native.request).toHaveBeenCalledOnce();
  expect(getCurrentUser()?.typing_indicator_style).toEqual(reason === "selection" ? two : null);
  expect(open().snapshot().style).toEqual(reason === "selection" ? two : defaultTypingStyle);
});

test.each([{ captcha_key: ["required"] }, { code: 60003, mfa: { ticket: "ticket", methods: [{ type: "totp" }] } }])(
  "a late challenge cannot open after loss and restoration of the grant: %j", async (body) => {
    ready();
    const finish = delay(), draft = open();
    draft.change(two);
    await vi.advanceTimersByTimeAsync(2000);
    emit("USER_UPDATE", { id: "10", perks: denied });
    emit("USER_UPDATE", { id: "10", perks: granted });
    finish({ status: 400, body });
    await vi.advanceTimersByTimeAsync(0);
    expect(modal.open).not.toHaveBeenCalled();
    expect(native.requestWithOptions).not.toHaveBeenCalled();
    expect(getCurrentUser()?.typing_indicator_style).toBeNull();
  });

test("losing authorization closes an outstanding challenge and cannot replay its request", async () => {
  ready();
  native.request.mockResolvedValueOnce({ status: 400, body: { captcha_key: ["required"] } });
  const draft = open();
  draft.change(two);
  await vi.advanceTimersByTimeAsync(2000);
  await vi.waitFor(() => expect(modal.open).toHaveBeenCalledOnce());
  assign(typingExperiment, 2);
  await vi.advanceTimersByTimeAsync(0);
  expect(modal.close).toHaveBeenCalledOnce();
  expect(native.requestWithOptions).not.toHaveBeenCalled();
  expect(getCurrentUser()?.typing_indicator_style).toBeNull();
});
