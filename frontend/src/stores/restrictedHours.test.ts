import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, loadMessages, responseInSession, sendMessage } from "./actions/messages";
import { updateUserSettings } from "./actions/misc";
import { emit, on } from "./dispatcher";
import { getCurrentUser } from "./user";
import { currentUserInRestrictedHours, startRestrictedHours, useRestrictedHours } from "./restrictedHours";

const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn(), sendMessage: vi.fn(), fetchMessages: vi.fn(), updateUserSettings: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));
vi.mock("@/views/authentication/MFAPrompt", () => ({
  promptForMFA: (_challenge: unknown, verify: (proof: unknown) => Promise<unknown>) => verify({ ticket: "ticket", mfa_type: "totp", data: "123456" }),
}));
const denied = { status: 403, body: { code: 40117, message: "Restricted hours" } };

const schedule = { rules: [{ rule_id: "monday", label: "Morning", days: [1], enabled: true, start_time: { hours: 9, minutes: 0 }, end_time: { hours: 10, minutes: 0 } }] };
const warnings: { title: string; subtitle: string }[] = [];
on<{ title: string; subtitle: string }>("RESTRICTED_HOURS_WARNING", (warning) => warnings.push(warning));
let stop: (() => void) | undefined;
let windowEvents: EventTarget;
let documentEvents: EventTarget;
let reminders = true;
let changePreference: () => void;

function ready(id: string, restricted_schedule: unknown = null) {
  emit("READY", { user: { id, username: id, restricted_schedule }, guilds: [] });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 0, 5, 8, 30));
  windowEvents = new EventTarget();
  documentEvents = new EventTarget();
  vi.stubGlobal("window", Object.assign(windowEvents, { setTimeout: globalThis.setTimeout }));
  vi.stubGlobal("document", documentEvents);
  emit("LOGOUT", null);
  warnings.length = 0;
  reminders = true;
  changePreference = () => undefined;
});

afterEach(() => {
  stop?.();
  stop = undefined;
  emit("LOGOUT", null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

function start() {
  stop = startRestrictedHours({ get: () => reminders, subscribe: (listener) => { changePreference = listener; return () => { changePreference = () => undefined; }; } });
}

test("current READY reaches the blocking decision at the exact next boundary and clears at its end", () => {
  ready("alice", schedule);
  start();
  expect(useRestrictedHours.getState().active).toBe(false);
  vi.advanceTimersByTime(30 * 60_000);
  expect(useRestrictedHours.getState()).toMatchObject({ userId: "alice", active: true, endAt: new Date(2026, 0, 5, 10).getTime() });
  vi.advanceTimersByTime(60 * 60_000);
  expect(useRestrictedHours.getState().active).toBe(false);
});

test("warnings honor the device reminder preference and do not repeat for a single occurrence", () => {
  ready("alice", schedule);
  reminders = false;
  start();
  vi.advanceTimersByTime(15 * 60_000);
  expect(warnings).toEqual([]);
  reminders = true;
  changePreference();
  expect(warnings).toHaveLength(1);
  expect(warnings[0].title).toBe("Downtime starts in 15 minutes");
  windowEvents.dispatchEvent(new Event("focus"));
  changePreference();
  expect(warnings).toHaveLength(1);
  vi.advanceTimersByTime(15 * 60_000);
  expect(currentUserInRestrictedHours()).toBe(true);
});

test("idle clock jumps use the native minute cap while foregrounding and waking still recalculate immediately", () => {
  ready("alice", schedule);
  start();
  vi.setSystemTime(new Date(2026, 0, 5, 9, 15));
  vi.advanceTimersByTime(60_000);
  expect(useRestrictedHours.getState().active).toBe(true);
  vi.setSystemTime(new Date(2026, 0, 5, 8, 15));
  vi.advanceTimersByTime(60_000);
  expect(useRestrictedHours.getState().active).toBe(false);
  vi.setSystemTime(new Date(2026, 0, 5, 9, 15));
  windowEvents.dispatchEvent(new Event("focus"));
  expect(useRestrictedHours.getState().active).toBe(true);
  vi.setSystemTime(new Date(2026, 0, 5, 9, 59));
  documentEvents.dispatchEvent(new Event("visibilitychange"));
  expect(useRestrictedHours.getState().active).toBe(true);
  vi.advanceTimersByTime(60_000);
  expect(useRestrictedHours.getState().active).toBe(false);
});

test.each(["generic", "history", "send", "settings", "verification"])("a %s denial wakes the current schedule without retrying", async (kind) => {
  emit("READY", { user: { id: "alice", username: "alice", restricted_schedule: schedule }, guilds: [],
    private_channels: [{ id: "dm", type: 1, recipient_ids: ["bob"] }] });
  start();
  vi.setSystemTime(new Date(2026, 0, 5, 9, 15));
  expect(useRestrictedHours.getState().active).toBe(false);
  switch (kind) {
    case "generic":
      native.request.mockResolvedValue(denied);
      await expect(api("POST", "/users/@me/channels", { recipients: ["bob"] })).rejects.toMatchObject({ status: 403, code: 40117 });
      expect(native.request).toHaveBeenCalledOnce();
      break;
    case "history":
      native.fetchMessages.mockResolvedValue(denied);
      await expect(loadMessages("dm")).rejects.toMatchObject({ status: 403, code: 40117 });
      expect(native.fetchMessages).toHaveBeenCalledOnce();
      break;
    case "send":
      native.sendMessage.mockResolvedValue(denied);
      await expect(sendMessage("dm", "offline", { nonce: "100", optimistic: false })).resolves.toBeNull();
      expect(native.sendMessage).toHaveBeenCalledOnce();
      break;
    case "settings":
      native.updateUserSettings.mockResolvedValue({ error: denied });
      await expect(updateUserSettings({})).rejects.toMatchObject({ status: 403, code: 40117 });
      expect(native.updateUserSettings).toHaveBeenCalledOnce();
      break;
    case "verification":
      native.request.mockResolvedValue({ status: 401, body: { code: 60003, mfa: { ticket: "ticket", methods: [{ type: "totp" }] } } });
      native.requestWithOptions.mockResolvedValue({ ...denied, mfaError: true });
      await expect(api("PATCH", "/users/@me", { username: "new" })).rejects.toThrow("Restricted hours");
      expect(native.request).toHaveBeenCalledOnce();
      expect(native.requestWithOptions).toHaveBeenCalledOnce();
      break;
  }
  expect(useRestrictedHours.getState()).toMatchObject({ userId: "alice", active: true, endAt: new Date(2026, 0, 5, 10).getTime() });
  vi.advanceTimersByTime(45 * 60_000);
  expect(useRestrictedHours.getState().active).toBe(false);
});

test("only an exact, current denial checks downtime; no schedule means no lockout", async () => {
  ready("alice", schedule);
  start();
  vi.setSystemTime(new Date(2026, 0, 5, 9, 5));
  for (const response of [{ status: 403, body: { code: 50001 } }, { status: 400, body: denied.body }, { status: 403, body: null }]) {
    await expect(responseInSession(Promise.resolve(response))).rejects.toMatchObject({ status: response.status });
  }
  const old = responseInSession(Promise.resolve(denied));
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
  await expect(old).rejects.toMatchObject({ code: 40117 });
  expect(useRestrictedHours.getState().active).toBe(false);
  const stale = responseInSession(Promise.resolve(denied));
  ready("bob");
  await expect(stale).rejects.toMatchObject({ name: "AbortError" });
  await expect(responseInSession(Promise.resolve(denied))).rejects.toMatchObject({ code: 40117 });
  expect(useRestrictedHours.getState()).toMatchObject({ userId: "bob", active: false, endAt: null });
});

test("self updates replace or remove the schedule, but another teen's schedule is never self authority", () => {
  vi.setSystemTime(new Date(2026, 0, 5, 9, 15));
  ready("alice");
  start();
  emit("USER_RESTRICTED_SCHEDULE_UPDATE", { userId: "another-teen", restrictedSchedule: schedule });
  expect(currentUserInRestrictedHours()).toBe(false);
  emit("USER_UPDATE", { id: "alice", restricted_schedule: schedule });
  expect(useRestrictedHours.getState().active).toBe(true);
  emit("USER_UPDATE", { id: "alice", username: "renamed" });
  expect(currentUserInRestrictedHours()).toBe(true);
  emit("USER_RESTRICTED_SCHEDULE_UPDATE", { userId: "alice", restrictedSchedule: null });
  expect(useRestrictedHours.getState().active).toBe(false);
});

test("account replacement and a fresh same-account session cannot retain an old schedule", () => {
  vi.setSystemTime(new Date(2026, 0, 5, 9, 15));
  ready("alice", schedule);
  start();
  expect(currentUserInRestrictedHours()).toBe(true);
  ready("bob");
  expect(useRestrictedHours.getState()).toMatchObject({ userId: "bob", active: false, endAt: null });
  ready("bob", schedule);
  expect(currentUserInRestrictedHours()).toBe(true);
  emit("READY", { user: { id: "bob", username: "bob" }, guilds: [] });
  expect(currentUserInRestrictedHours()).toBe(false);
  emit("LOGOUT", null);
  expect(getCurrentUser()).toBeUndefined();
  expect(useRestrictedHours.getState().active).toBe(false);
  vi.advanceTimersByTime(60 * 60_000);
  expect(useRestrictedHours.getState().active).toBe(false);
});
