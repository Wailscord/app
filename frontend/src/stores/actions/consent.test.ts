import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { ME, U } from "@/platform/mock/fixtures/users";
import * as state from "@/platform/mock/state";
import { emit } from "../dispatcher";
import { fetchConsents, fetchDataRequest, requestData, requestEligibility, setConsent, useDataConsents } from "./consent";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

beforeEach(() => {
  vi.spyOn(state, "mockState").mockReturnValue(state.createState());
  service.request.mockReset().mockImplementation(request);
  emit("READY", { user: ME, users: [U.nova, U.milo], guilds: [] });
});
afterEach(() => {
  emit("LOGOUT", null);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test("granting personalization and revoking analytics are independent and persist on reopen", async () => {
  await setConsent("personalization", true);
  expect(await fetchConsents()).toEqual({ personalization: true, usage_statistics: true });
  await setConsent("usage_statistics", false);
  expect(await fetchConsents()).toEqual({ personalization: true, usage_statistics: false });
});

test("a late widget read cannot replace an accepted personalization change", async () => {
  let finish!: () => void;
  service.request.mockImplementationOnce(() => new Promise((resolve) => {
    finish = () => resolve({ status: 200, body: { personalization: { consented: false }, usage_statistics: { consented: true } } });
  }));
  const widget = fetchConsents();
  await setConsent("personalization", true);
  finish();
  expect((await widget).personalization).toBe(true);
  expect(useDataConsents.getState().values?.personalization).toBe(true);
});

test("consent responses cannot cross a same-user login or undo a new READY", async () => {
  const update = setConsent("personalization", true);
  const concurrent = setConsent("usage_statistics", false);
  emit("READY", { user: ME, guilds: [], consents: { personalization: { consented: false }, usage_statistics: { consented: true } } });
  await expect(concurrent).rejects.toMatchObject({ name: "InvalidStateError" });
  await expect(update).rejects.toMatchObject({ name: "AbortError" });
  expect(useDataConsents.getState().values).toEqual({ personalization: false, usage_statistics: true });
  emit("LOGOUT", null);
  expect(useDataConsents.getState().values).toBeNull();
});

test("consent changes require a matching boolean confirmation, not a successful HTTP status", async () => {
  for (const body of [null, {}, ...[false, "true"].map((consented) => ({ personalization: { consented }, usage_statistics: { consented: true } }))]) {
    service.request.mockResolvedValueOnce({ status: 200, body });
    await expect(setConsent("personalization", true)).rejects.toThrow();
  }
  service.request.mockResolvedValueOnce({ status: 403, body: { message: "Consent update denied" } });
  await expect(setConsent("personalization", true)).rejects.toThrow("Consent update denied");
  expect((await fetchConsents()).personalization).toBe(false);
});

test("an active parent link locks consent changes even if the dialog was already open", async () => {
  emit("USER_UPDATE", { ...ME, linked_users: [{ user_id: U.nova.id, link_type: 1, link_status: 2 }] });
  emit("USER_UPDATE", { id: U.nova.id, linked_users: [] });
  await expect(setConsent("usage_statistics", false)).rejects.toThrow(/parent/);
  expect(service.request).not.toHaveBeenCalled();
  emit("USER_UPDATE", { ...ME, linked_users: [{ user_id: U.nova.id, link_type: 1, link_status: 1 }, { user_id: U.milo.id, link_type: 2, link_status: 2 }] });
  expect((await setConsent("usage_statistics", false)).usage_statistics).toBe(false);
});

test("self consent follows current-user links, not stale READY data or other accounts", async () => {
  const linked_users = [{ user_id: U.nova.id, link_type: 1, link_status: 2 }];
  emit("READY", { user: { ...ME, linked_users: [] }, users: [U.nova], guilds: [], linked_users });
  emit("USER_UPDATE", { id: U.milo.id, linked_users });
  expect((await setConsent("personalization", true)).personalization).toBe(true);
  emit("CURRENT_USER_UPDATE", { user: { id: ME.id, linked_users } });
  await expect(setConsent("personalization", false)).rejects.toThrow(/parent/);
  emit("CURRENT_USER_UPDATE", { user: { id: ME.id, linked_users: [] } });
  expect((await setConsent("personalization", false)).personalization).toBe(false);
});

test("a request includes only selected categories and prevents a duplicate for exactly 30 days", async () => {
  vi.useFakeTimers({ now: Date.parse("2026-03-03T11:25:00Z") });
  expect(await fetchDataRequest()).toBeNull();
  await expect(requestData([])).rejects.toThrow();
  expect(service.request.mock.calls.map(([method]) => method)).toEqual(["GET"]);
  const next = await requestData(["Account", "Zendesk"]);
  expect(request("GET", "/users/@me/harvest", null, null).body).toMatchObject({ backends: ["Account", "Zendesk"] });
  expect(await fetchDataRequest()).toBe(next);
  expect(next).toBe(Date.parse("2026-04-02T11:25:00Z"));
  expect(requestEligibility(ME, next, next - 1)).toEqual({ reason: "rate_limited", next });
  await expect(requestData(["Messages"])).rejects.toMatchObject({ status: 429 });
  expect(requestEligibility(ME, next, next).reason).toBe("allowed");
});

test("email verification and either staff flag still apply after the cooldown", () => {
  expect(requestEligibility({ ...ME, verified: false }, null, 0).reason).toBe("not_verified");
  expect(requestEligibility({ ...ME, flags: 1 }, 500, 501).reason).toBe("staff");
  expect(requestEligibility({ ...ME, public_flags: 3 }, null, 0).reason).toBe("staff");
});

test("status errors cannot unlock a request and ambiguous responses do not confirm a new one", async () => {
  service.request.mockResolvedValueOnce({ status: 503, body: { message: "Service unavailable" } });
  await expect(fetchDataRequest()).rejects.toThrow("Service unavailable");
  service.request.mockResolvedValueOnce({ status: 200, body: { created_at: "invalid" } });
  await expect(fetchDataRequest()).rejects.toThrow();
  for (const body of [null, {}, { created_at: "2001-01-01T00:00:00Z" }]) {
    service.request.mockResolvedValueOnce({ status: 200, body });
    await expect(requestData(["Messages"])).rejects.toThrow();
  }
});
