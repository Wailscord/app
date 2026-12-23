import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { dispatch, emit } from "../dispatcher";
import { getCurrentUser } from "../user";
import { useDataRestrictions } from "../dataRestrictions";
import { familyIsManaged } from "../familyCenter";
import { ageGroupControls, assignedAgeReset, refreshAgeVerificationAccount, refreshAgeVerificationResult, watchGuardianAge } from "./ageGroup";

const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));

const id = "100000000000000001";
const ok = { status: 204, body: null };
const me = { status: 200, body: { id, username: "stale", age_verification_status: 1, nsfw_allowed: false } };
const endpoint = "/users/@me/age-verification/reset";
function ready(age = 4, gates = 64) {
  emit("READY", { user: { id, username: "current", nsfw_allowed: true, age_verification_status: age },
    auth_session_id_hash: "hash", guilds: [], session_id: "age", regional_feature_config: { age_gated_features: gates } });
}

beforeEach(() => { ready(); });
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); vi.useRealTimers(); });

function observeGuardian() {
  const pending = vi.fn(), recheck = vi.fn(), failed = vi.fn();
  const watch = watchGuardianAge(pending, recheck, failed);
  return { ...watch, pending, recheck, failed };
}

test.each([2, 3, 4, 5])("a confirmed age change to %s rechecks prerequisites once; it never sends a request", (age) => {
  ready(1);
  const watch = observeGuardian();
  emit("USER_UPDATE", { id: "another", age_verification_status: age });
  emit("USER_UPDATE", { id, username: "same" });
  expect(watch.recheck).not.toHaveBeenCalled();
  emit("USER_UPDATE", { id, age_verification_status: age });
  emit("USER_UPDATE", { id, age_verification_status: 1 });
  expect(watch.recheck).toHaveBeenCalledOnce();
  expect(watch.failed).not.toHaveBeenCalled();
  expect(native.request).not.toHaveBeenCalled();
});

test.each([1, 3])("pending guardian verification follows the next Discord status %s, not the timer", (age) => {
  vi.useFakeTimers();
  const watch = observeGuardian();
  emit("USER_UPDATE", { id, age_verification_status: 99999 });
  expect(watch.pending).toHaveBeenCalledOnce();
  emit("USER_UPDATE", { id, age_verification_status: age });
  vi.advanceTimersByTime(300_000);
  expect(watch.recheck).toHaveBeenCalledTimes(age === 3 ? 1 : 0);
  expect(watch.failed).toHaveBeenCalledTimes(age === 1 ? 1 : 0);
});

test.each([1, 4])("an unchanged gateway age %s still resolves a waiting method for this account only", (age) => {
  ready(age);
  const watch = observeGuardian();
  watch.start();
  expect(getCurrentUser()?.age_verification_status).toBe(age);
  dispatch({ t: "USER_UPDATE", s: 1, d: { id: "another", age_verification_status: 3 } });
  dispatch({ t: "USER_UPDATE", s: 2, d: { id, username: "current" } });
  expect(watch.recheck).not.toHaveBeenCalled();
  expect(watch.failed).not.toHaveBeenCalled();
  dispatch({ t: "USER_UPDATE", s: 3, d: { id, age_verification_status: age } });
  expect(watch.failed).toHaveBeenCalledTimes(age === 1 ? 1 : 0);
  expect(watch.recheck).toHaveBeenCalledTimes(age === 4 ? 1 : 0);
});

test("cancelled or withdrawn methods stop the wait without treating a picker retry as approval", () => {
  vi.useFakeTimers();
  const watch = observeGuardian();
  watch.start();
  watch.cancel();
  vi.advanceTimersByTime(300_000);
  expect(watch.pending.mock.calls).toEqual([[true], [false]]);
  expect(watch.failed).not.toHaveBeenCalled();
  expect(watch.recheck).not.toHaveBeenCalled();
  watch.start();
  emit("USER_UPDATE", { id, age_verification_status: 3 });
  expect(watch.recheck).toHaveBeenCalledOnce();
});

test("pending verification times out after five minutes, and late approval cannot revive it", () => {
  vi.useFakeTimers();
  const watch = observeGuardian();
  watch.start();
  vi.advanceTimersByTime(299_999);
  expect(watch.failed).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  emit("USER_UPDATE", { id, age_verification_status: 3 });
  expect(watch.failed).toHaveBeenCalledOnce();
  expect(watch.recheck).not.toHaveBeenCalled();
});

test.each(["close", "reauthenticate", "logout"])("%s retires a pending age check and its timer", async (event) => {
  vi.useFakeTimers();
  const watch = observeGuardian();
  emit("USER_UPDATE", { id, age_verification_status: 99999 });
  if (event === "close") watch.close();
  else if (event === "reauthenticate") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "hash" });
  else emit("LOGOUT", null);
  await watch.complete();
  emit("USER_UPDATE", { id, age_verification_status: 3 });
  vi.advanceTimersByTime(300_000);
  expect(watch.recheck).not.toHaveBeenCalled();
  expect(watch.failed).not.toHaveBeenCalled();
  expect(native.request).not.toHaveBeenCalled();
});

test.each([
  [1, 1, false], [1, 4, false], [1, 5, false], [2, 2, false], [3, 3, false], [4, 3, true], [1, 2, true], [2, 3, true],
] as const)("browser handoff from %s to %s requires a new verified result", async (before, after, accepted) => {
  ready(before);
  native.request.mockResolvedValueOnce({ status: 200, body: { id, age_verification_status: after } });
  await expect(refreshAgeVerificationResult(before)).resolves.toBe(accepted);
  expect(getCurrentUser()?.age_verification_status).toBe(after);
  expect(native.request.mock.calls.map((args) => args.slice(0, 2))).toEqual([["GET", "/users/@me"]]);
});

test("returning early from the browser leaves the guardian prompt usable without starting a timer or sending a request", async () => {
  ready(1);
  const watch = observeGuardian();
  native.request.mockResolvedValueOnce(me).mockResolvedValueOnce({ status: 200, body: { id, age_verification_status: 3 } });
  await expect(watch.complete(1)).resolves.toBe(false);
  expect(watch.pending).not.toHaveBeenCalled();
  expect(watch.failed).not.toHaveBeenCalled();
  expect(watch.recheck).not.toHaveBeenCalled();
  await expect(watch.complete(1)).resolves.toBe(true);
  expect(watch.recheck).toHaveBeenCalledOnce();
  expect(native.request.mock.calls.map((args) => args.slice(0, 2))).toEqual([["GET", "/users/@me"], ["GET", "/users/@me"]]);
});

test("a browser check rejects a different browser account, unknown status, or a replaced login", async () => {
  ready(1);
  native.request.mockResolvedValueOnce({ status: 200, body: { id: "other", age_verification_status: 3 } })
    .mockResolvedValueOnce({ status: 200, body: { id, age_verification_status: 99999 } })
    .mockImplementationOnce(async () => {
      emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "hash" });
      return { status: 200, body: { id, age_verification_status: 3 } };
    });
  await expect(refreshAgeVerificationResult(null)).rejects.toThrow("different account");
  await expect(refreshAgeVerificationResult(null)).rejects.toThrow("did not confirm");
  await expect(refreshAgeVerificationResult(null)).rejects.toMatchObject({ name: "AbortError" });
  expect(getCurrentUser()?.age_verification_status).toBe(1);
});

test.each([1, 3, 4])("method completion rechecks the signed-in user before advancing on status %s", async (age) => {
  const watch = observeGuardian();
  native.request.mockResolvedValueOnce({ status: 200, body: { id, age_verification_status: age } });
  await watch.complete();
  expect(native.request.mock.calls.map((call) => call.slice(0, 2))).toEqual([["GET", "/users/@me"]]);
  expect(watch.recheck).toHaveBeenCalledTimes(age === 1 ? 0 : 1);
  expect(watch.failed).toHaveBeenCalledTimes(age === 1 ? 1 : 0);
});

test.each([
  [1, 512, true, "unconfirmed", "verify", true],
  [2, 512, false, "teen", "verify", false],
  [2, 512, true, "teen", "info", false],
  [3, 576, true, "adult", "info", false],
  [4, 512, true, "adult", "info", true],
  [4, 64, false, "adult", "edit", false],
  [5, 576, true, "teen", "info", true],
  [5, 64, false, "teen", "verify", false],
  [99999, 64, true, "unconfirmed", "verify", false],
  [undefined, 512, true, "unconfirmed", "verify", false],
] as const)("status %s, gates %s, account-status layout %s", (status, gates, layout, group, action, showNotice) => {
  expect(ageGroupControls(status, gates, layout)).toEqual({ group, action, showNotice });
});

test("only an inferred adult may remove their assignment, and only while reactive checks remain enabled", async () => {
  for (const status of [1, 2, 3, 5, 99999]) {
    ready(status);
    expect(assignedAgeReset).toThrow(/age group changed/);
  }
  ready();
  const reset = assignedAgeReset();
  useDataRestrictions.setState({ ageGates: 512 });
  await expect(reset.confirm()).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request).not.toHaveBeenCalled();
});

test("an accepted reset never repeats after a failed read and only publishes the fresh age status", async () => {
  const reset = assignedAgeReset();
  native.request.mockResolvedValueOnce(ok).mockResolvedValueOnce({ status: 503 }).mockResolvedValueOnce(me);
  await expect(reset.confirm()).rejects.toMatchObject({ status: 503 });
  expect(reset.accepted).toBe(true);
  expect(getCurrentUser()?.age_verification_status).toBe(4);
  await reset.confirm();
  expect(native.request.mock.calls).toEqual([
    ["POST", endpoint, null, undefined], ["GET", "/users/@me", null, undefined], ["GET", "/users/@me", null, undefined],
  ]);
  expect(getCurrentUser()).toMatchObject({ age_verification_status: 1, username: "current", nsfw_allowed: false });
});

test("a rejected reset is retryable but concurrent confirmations cannot overlap", async () => {
  const reset = assignedAgeReset();
  let finish!: (value: { status: number }) => void;
  const first = new Promise<{ status: number }>((resolve) => { finish = resolve; });
  native.request.mockReturnValueOnce(first).mockResolvedValueOnce(ok).mockResolvedValueOnce(me);
  const sending = reset.confirm();
  await expect(reset.confirm()).rejects.toMatchObject({ name: "InvalidStateError" });
  finish({ status: 403 });
  await expect(sending).rejects.toMatchObject({ status: 403 });
  expect(reset.accepted).toBe(false);
  expect(getCurrentUser()?.age_verification_status).toBe(4);
  await reset.confirm();
  expect(native.request.mock.calls.map(([method]) => method)).toEqual(["POST", "POST", "GET"]);
  expect(getCurrentUser()?.age_verification_status).toBe(1);
});

test.each(["AUTH_SESSION_CHANGE", "CONNECTION_CLOSED", "READY"])("%s invalidates the open confirmation even when the account and hash match", async (event) => {
  const reset = assignedAgeReset();
  if (event === "READY") ready();
  else emit(event, { auth_session_id_hash: "hash" });
  await expect(reset.confirm()).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request).not.toHaveBeenCalled();
});

test("a newer gateway decision supersedes a stale refresh", async () => {
  native.request.mockResolvedValueOnce(ok).mockImplementationOnce(async () => {
    emit("USER_UPDATE", { id, age_verification_status: 2 });
    return me;
  });
  await assignedAgeReset().confirm();
  expect(getCurrentUser()?.age_verification_status).toBe(2);
});

test("signing in again while the read is pending cannot change the replacement account", async () => {
  native.request.mockResolvedValueOnce(ok).mockImplementationOnce(async () => { ready(3); return me; });
  await expect(assignedAgeReset().confirm()).rejects.toMatchObject({ name: "AbortError" });
  expect(getCurrentUser()?.age_verification_status).toBe(3);
});

test.each([{ id: "another", age_verification_status: 1 }, { id }, { id, age_verification_status: 4 }])("a mismatched or unconfirmed response cannot claim a reset: %o", async (body) => {
  native.request.mockResolvedValueOnce(ok).mockResolvedValueOnce({ status: 200, body });
  await expect(assignedAgeReset().confirm()).rejects.toThrow(/different account|did not confirm/);
  expect(getCurrentUser()?.age_verification_status).toBe(4);
});

const guardians = [{ user_id: "200000000000000001", link_status: 2, link_type: 1 }];
const downtime = { rules: [{ rule_id: "weekdays", label: "Weekdays", enabled: true, days: [1, 2, 3, 4, 5],
  start_time: { hours: 9, minutes: 0 }, end_time: { hours: 15, minutes: 0 } }] };

test("an age read applies household policy even when the age is pending, without sharing private profile data", async () => {
  native.request.mockResolvedValueOnce({ status: 200, body: { id, age_verification_status: 99999, linked_users: guardians,
    restricted_schedule: downtime, email: "private@example.invalid", token: "private" } });
  await expect(refreshAgeVerificationAccount()).rejects.toThrow("did not confirm");
  expect(getCurrentUser()).toMatchObject({ age_verification_status: 4, restricted_schedule: downtime });
  expect(getCurrentUser()).not.toHaveProperty("email");
  expect(getCurrentUser()).not.toHaveProperty("token");
  expect(familyIsManaged()).toBe(true);
  native.request.mockResolvedValueOnce({ status: 200, body: { id, age_verification_status: 3, linked_users: [], restricted_schedule: null } });
  await refreshAgeVerificationAccount();
  expect(familyIsManaged()).toBe(false);
  expect(getCurrentUser()).toMatchObject({ age_verification_status: 3, restricted_schedule: null });
});

test("concurrent household decisions survive a late age result; unrelated age data still advances", async () => {
  native.request.mockImplementationOnce(async () => {
    emit("USER_UPDATE", { id, linked_users: guardians, restricted_schedule: downtime });
    return { status: 200, body: { id, age_verification_status: 2, nsfw_allowed: false, linked_users: [], restricted_schedule: null } };
  });
  await refreshAgeVerificationAccount();
  expect(getCurrentUser()).toMatchObject({ age_verification_status: 2, nsfw_allowed: false, restricted_schedule: downtime });
  expect(familyIsManaged()).toBe(true);
});

test("verification respects newer content restrictions and same-hash replacements", async () => {
  native.request.mockImplementationOnce(async () => {
    emit("USER_UPDATE", { id, nsfw_allowed: false });
    return { status: 200, body: { id, age_verification_status: 3, nsfw_allowed: true } };
  });
  await refreshAgeVerificationAccount();
  expect(getCurrentUser()).toMatchObject({ age_verification_status: 3, nsfw_allowed: false });
  native.request.mockImplementationOnce(async () => {
    emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "hash" });
    return me;
  });
  await expect(refreshAgeVerificationAccount()).rejects.toMatchObject({ name: "AbortError" });
  expect(getCurrentUser()?.age_verification_status).toBe(3);
});
