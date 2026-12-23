import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME, U } from "@/platform/mock/fixtures/users";
import type { APIResponse } from "@/platform/types";
import { emit } from "@/stores/dispatcher";
import { useExperimentStore } from "@/stores/experiments";
import {
  familyWarningDays, fetchFamilyConsentWarning, presentFamilyConsentWarning, resetFamilyCenter,
  startFamilyConsentWarningLifecycle, useFamilyCenter,
} from "@/stores/familyCenter";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { murmurhash3 } from "@/utils/murmurhash";
import { LinkStatus, LinkType, type FamilyLink } from "./types";

const native = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: native }));
const endpoint = "/users/@me/parental-consent/warning";
const experiment = murmurhash3("2026-07-parental-consent-warning-fetch");
const storage = new Map<string, string>();
let response: unknown;
let stop: (() => void) | undefined;
let browser: EventTarget;
let documentEvents: EventTarget & { visibilityState: string };
const guardian: FamilyLink = { user_id: U.nova.id, requestor_id: U.nova.id, link_type: LinkType.Parent,
  link_status: LinkStatus.Active, created_at: "2026-12-01T12:00:00Z", updated_at: "2026-12-01T12:00:00Z" };
function enableWarning() {
  useExperimentStore.setState({ loaded: true, user: new Map([[experiment, [experiment, 1, 0]]]) });
}
function calls() { return native.request.mock.calls.filter(([, path]) => path === endpoint); }
function linkUpdate(links: FamilyLink[]) { emit("CURRENT_USER_UPDATE", { user: { id: ME.id, linked_users: links } }); }
function deferWarning() {
  let finish!: (value: APIResponse) => void;
  native.request.mockImplementationOnce(() => new Promise<APIResponse>((resolve) => { finish = resolve; }));
  return (body: unknown) => finish({ status: 200, body });
}

beforeEach(() => {
  emit("LOGOUT", null);
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 19, 12));
  storage.clear();
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
  browser = new EventTarget();
  Object.assign(browser, { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout });
  documentEvents = Object.assign(new EventTarget(), { visibilityState: "visible" });
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", documentEvents);
  useUserStore.setState({ currentUserId: ME.id, users: new Map([[ME.id, ME], [U.nova.id, U.nova]]), authSession: { hash: "warning-login" } });
  useLurkingStore.setState({ generation: useLurkingStore.getState().generation + 1, sessionId: "warning-tests", connected: true });
  emit("READY", { user: ME, guilds: [], session_id: "warning-tests", linked_users: [], user_settings: {} });
  enableWarning();
  response = { in_grace: true, days_remaining: 3, surfaces: ["banner", "modal"] };
  native.request.mockReset().mockImplementation((_method: string, path: string) => ({ status: 200,
    body: path === endpoint ? structuredClone(response) : { linked_users: [], users: [] } }));
});
afterEach(() => {
  stop?.();
  stop = undefined;
  emit("LOGOUT", null);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("same-day reads deduplicate and remounts and persisted restarts do not repeat a shown warning", async () => {
  response = { in_grace: true, days_remaining: 0, surfaces: ["banner", "modal"], link_code: "must-not-persist" };
  const finish = deferWarning();
  const first = fetchFamilyConsentWarning(), second = fetchFamilyConsentWarning();
  expect(first).toBe(second);
  finish(response);
  await first;
  const displayed = presentFamilyConsentWarning();
  expect(displayed?.daysRemaining).toBe(0);
  expect(displayed?.markShown()).toBe(true);
  expect(displayed?.markShown()).toBe(true);
  expect(presentFamilyConsentWarning()).toBeNull();
  stop = startFamilyConsentWarningLifecycle();
  browser.dispatchEvent(new Event("focus"));
  documentEvents.dispatchEvent(new Event("visibilitychange"));
  await fetchFamilyConsentWarning();
  expect(calls()).toHaveLength(1);
  stop();
  stop = undefined;
  useFamilyCenter.setState({ warningAccount: null, warning: null, lastWarningFetchDayStart: null, lastModalShownDayStart: null });
  resetFamilyCenter();
  linkUpdate([]);
  expect(familyWarningDays(useFamilyCenter.getState())).toBe(0);
  expect(presentFamilyConsentWarning()).toBeNull();
  await fetchFamilyConsentWarning();
  expect(calls()).toHaveLength(1);
  expect([...storage.values()].join()).not.toContain("must-not-persist");
});

test("the next local day refreshes before showing another modal and marks only its displayed warning", async () => {
  stop = startFamilyConsentWarningLifecycle();
  await fetchFamilyConsentWarning();
  expect(presentFamilyConsentWarning()?.markShown()).toBe(true);
  vi.setSystemTime(new Date(2026, 11, 20, 0, 1));
  expect(presentFamilyConsentWarning()).toBeNull();
  response = { in_grace: true, days_remaining: 2, surfaces: ["modal"] };
  browser.dispatchEvent(new Event("focus"));
  await fetchFamilyConsentWarning();
  const displayed = presentFamilyConsentWarning();
  expect(displayed?.daysRemaining).toBe(2);
  expect(useFamilyCenter.getState().lastModalShownDayStart).not.toBe(useFamilyCenter.getState().lastWarningFetchDayStart);
  expect(displayed?.markShown()).toBe(true);
  browser.dispatchEvent(new Event("focus"));
  expect(presentFamilyConsentWarning()).toBeNull();
  expect(calls()).toHaveLength(2);
});

test.each([
  [{ days_remaining: 0, surfaces: ["banner", "modal"] }, 0, true],
  [{ days_remaining: 5, surfaces: ["banner", "modal"] }, 5, true],
  [{ days_remaining: -1, surfaces: ["banner", "modal"] }, null, false],
  [{ days_remaining: null, surfaces: ["banner", "modal"] }, null, false],
  [{ days_remaining: NaN, surfaces: ["banner", "modal"] }, null, false],
  [{ days_remaining: 1 }, null, false],
  [{ days_remaining: 1, surfaces: [] }, null, false],
  [{ days_remaining: 1, surfaces: ["modal"] }, null, true],
  [{ days_remaining: 1, surfaces: ["banner"] }, 1, false],
  [{ days_remaining: 1, surfaces: "modal" }, null, false],
  [null, null, false],
])("surface eligibility preserves day zero and rejects missing or invalid days and surfaces: %o", async (warning, bannerDays, modal) => {
  response = warning;
  await fetchFamilyConsentWarning();
  expect(familyWarningDays(useFamilyCenter.getState())).toBe(bannerDays);
  expect(presentFamilyConsentWarning() != null).toBe(modal);
});

test.each([
  [LinkStatus.Active, LinkType.Parent, false],
  [LinkStatus.Pending, LinkType.Parent, true],
  [LinkStatus.Inactive, LinkType.Parent, true],
  [LinkStatus.Active, LinkType.Child, true],
])("only an actual active guardian suppresses valid warning surfaces (%i/%i)", async (status, type, visible) => {
  linkUpdate([{ ...guardian, link_status: status, link_type: type }]);
  await fetchFamilyConsentWarning();
  expect(familyWarningDays(useFamilyCenter.getState())).toBe(visible ? 3 : null);
  expect(presentFamilyConsentWarning() != null).toBe(visible);
  expect(useFamilyCenter.getState().lastModalShownDayStart).toBeNull();
});

test.each([
  ["WINDOW_FOCUS", { focused: true }],
  ["WINDOW_VISIBILITY_CHANGE", { visible: true }],
  ["POST_CONNECTION_OPEN", null],
] as const)("%s refreshes once on the next local day", async (event, payload) => {
  stop = startFamilyConsentWarningLifecycle();
  await fetchFamilyConsentWarning();
  vi.setSystemTime(new Date(2026, 11, 20, 12));
  emit(event, payload);
  expect(calls()).toHaveLength(2);
  await fetchFamilyConsentWarning();
  emit(event, payload);
  expect(calls()).toHaveLength(2);
});

test("hidden browser focus does not fetch until the window becomes visible", async () => {
  stop = startFamilyConsentWarningLifecycle();
  await fetchFamilyConsentWarning();
  vi.setSystemTime(new Date(2026, 11, 20, 12));
  documentEvents.visibilityState = "hidden";
  browser.dispatchEvent(new Event("focus"));
  documentEvents.dispatchEvent(new Event("visibilitychange"));
  expect(calls()).toHaveLength(1);
  documentEvents.visibilityState = "visible";
  documentEvents.dispatchEvent(new Event("visibilitychange"));
  expect(calls()).toHaveLength(2);
  await fetchFamilyConsentWarning();
});

test("guardian arrival immediately retires a displayed warning and no late response can restore it", async () => {
  stop = startFamilyConsentWarningLifecycle();
  await fetchFamilyConsentWarning();
  const displayed = presentFamilyConsentWarning();
  const finish = deferWarning(), old = fetchFamilyConsentWarning({ force: true });
  response = { in_grace: false, days_remaining: null, surfaces: [] };
  linkUpdate([guardian]);
  await fetchFamilyConsentWarning();
  finish({ in_grace: true, days_remaining: 20, surfaces: ["banner", "modal"] });
  await old;
  expect(displayed?.markShown()).toBe(false);
  expect(displayed?.primaryDestination()).toBeNull();
  expect(useFamilyCenter.getState().warning?.days_remaining).toBeNull();
  expect(familyWarningDays(useFamilyCenter.getState())).toBeNull();
  expect(presentFamilyConsentWarning()).toBeNull();
});

test("only relevant active-parent changes force refresh, including departure during a retry", async () => {
  stop = startFamilyConsentWarningLifecycle();
  await fetchFamilyConsentWarning();
  linkUpdate([{ ...guardian, link_status: LinkStatus.Pending }]);
  await fetchFamilyConsentWarning();
  expect(calls()).toHaveLength(1);
  linkUpdate([guardian]);
  await fetchFamilyConsentWarning();
  linkUpdate([{ ...guardian }]);
  await fetchFamilyConsentWarning();
  expect(calls()).toHaveLength(2);
  native.request.mockResolvedValueOnce({ status: 503, body: { message: "Offline" } });
  await fetchFamilyConsentWarning({ force: true });
  linkUpdate([]);
  await fetchFamilyConsentWarning();
  expect(calls()).toHaveLength(4);
  await vi.advanceTimersByTimeAsync(300_000);
  expect(calls()).toHaveLength(4);
});

test("a modal-only warning does not force an arrival refresh, but losing the guardian always refreshes", async () => {
  response = { days_remaining: 3, surfaces: ["modal"] };
  stop = startFamilyConsentWarningLifecycle();
  await fetchFamilyConsentWarning();
  const displayed = presentFamilyConsentWarning();
  linkUpdate([guardian]);
  expect(displayed?.markShown()).toBe(false);
  await fetchFamilyConsentWarning();
  expect(calls()).toHaveLength(1);
  linkUpdate([]);
  expect(calls()).toHaveLength(2);
  await fetchFamilyConsentWarning();
});

test.each(["logout", "account", "auth", "same-hash-auth", "gateway"] as const)("%s invalidates a late request and its retained modal actions", async (change) => {
  const finish = deferWarning(), pending = fetchFamilyConsentWarning();
  if (change === "logout") emit("LOGOUT", null);
  else if (change === "account") useUserStore.setState({ currentUserId: U.nova.id, authSession: { hash: "other-account" } });
  else if (change === "auth") useUserStore.setState({ authSession: { hash: "replacement-login" } });
  else if (change === "same-hash-auth") useUserStore.setState({ authSession: { hash: "warning-login" } });
  else useLurkingStore.setState({ generation: useLurkingStore.getState().generation + 1 });
  finish(response);
  await pending;
  expect(useFamilyCenter.getState().warning).toBeNull();
  expect(presentFamilyConsentWarning()).toBeNull();
  expect([...storage.keys()].filter((key) => key.startsWith("ParentalConsentWarningStore"))).toEqual([]);
});

test("daily caches are segregated by account and logout clears the active account's persisted warning", async () => {
  await fetchFamilyConsentWarning();
  expect(presentFamilyConsentWarning()?.markShown()).toBe(true);
  useUserStore.setState({ currentUserId: U.nova.id, authSession: { hash: "second-account" } });
  expect(useFamilyCenter.getState().warning).toBeNull();
  response = { days_remaining: 8, surfaces: ["modal"] };
  await fetchFamilyConsentWarning();
  useUserStore.setState({ currentUserId: ME.id, authSession: { hash: "return-account" } });
  linkUpdate([]);
  expect(useFamilyCenter.getState().warning?.days_remaining).toBe(3);
  expect(presentFamilyConsentWarning()).toBeNull();
  emit("LOGOUT", null);
  expect(storage.has(`ParentalConsentWarningStore:${ME.id}`)).toBe(false);
  expect(storage.has(`ParentalConsentWarningStore:${U.nova.id}`)).toBe(true);
});

test("jittered retries stay between five seconds and five minutes and a successful retry cannot spam the modal", async () => {
  vi.spyOn(Math, "random").mockReturnValue(0.9);
  const attemptedAt: number[] = [];
  native.request.mockImplementation(() => {
    attemptedAt.push(Date.now());
    return attemptedAt.length < 6 ? { status: 503, body: { message: "Offline" } } : { status: 200, body: response };
  });
  stop = startFamilyConsentWarningLifecycle();
  await fetchFamilyConsentWarning();
  for (let attempt = 0; attempt < 5; attempt++) {
    browser.dispatchEvent(new Event("focus"));
    await vi.runOnlyPendingTimersAsync();
  }
  expect(attemptedAt).toHaveLength(6);
  for (let index = 1; index < attemptedAt.length; index++) {
    const elapsed = attemptedAt[index] - attemptedAt[index - 1];
    expect(elapsed).toBeGreaterThanOrEqual(5_000);
    expect(elapsed).toBeLessThanOrEqual(300_000);
  }
  expect(presentFamilyConsentWarning()?.markShown()).toBe(true);
  browser.dispatchEvent(new Event("focus"));
  documentEvents.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(300_000);
  expect(presentFamilyConsentWarning()).toBeNull();
  expect(calls()).toHaveLength(6);
});

test.each(["unmount", "logout", "auth", "gateway", "guardian"] as const)("%s cancels a scheduled retry", async (change) => {
  native.request.mockResolvedValue({ status: 503, body: { message: "Offline" } });
  stop = startFamilyConsentWarningLifecycle();
  await fetchFamilyConsentWarning();
  if (change === "unmount") { stop(); stop = undefined; }
  else if (change === "logout") emit("LOGOUT", null);
  else if (change === "auth") useUserStore.setState({ authSession: { hash: "replacement-login" } });
  else if (change === "gateway") useLurkingStore.setState({ connected: false });
  else linkUpdate([guardian]);
  await vi.advanceTimersByTimeAsync(300_000);
  expect(calls()).toHaveLength(1);
});

test("marking and the primary destination use the current warning and real incoming parent requests", async () => {
  await fetchFamilyConsentWarning();
  const retired = presentFamilyConsentWarning();
  await fetchFamilyConsentWarning({ force: true });
  expect(retired?.markShown()).toBe(false);
  const displayed = presentFamilyConsentWarning();
  expect(displayed?.primaryDestination()).toBeNull();
  expect(displayed?.markShown()).toBe(true);
  expect(displayed?.primaryDestination()).toBe("connect");
  linkUpdate([{ ...guardian, link_status: LinkStatus.Pending }]);
  expect(displayed?.primaryDestination()).toBe("requests");
  linkUpdate([{ ...guardian, link_status: LinkStatus.Pending, requestor_id: ME.id }]);
  expect(displayed?.primaryDestination()).toBe("connect");
  linkUpdate([{ ...guardian, link_type: LinkType.Child, link_status: LinkStatus.Pending }]);
  expect(displayed?.primaryDestination()).toBe("connect");
  useUserStore.setState({ authSession: { hash: "warning-login" } });
  expect(displayed?.primaryDestination()).toBeNull();
  expect(presentFamilyConsentWarning()).toBeNull();
});
