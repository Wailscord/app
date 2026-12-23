import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import { emailSettingsRoutes } from "@/platform/mock/rest/emailSettings";
import { fail, type Req } from "@/platform/mock/rest/core";
import { createState, type MockState } from "@/platform/mock/state";
import type { APIResponse } from "@/platform/types";
import { emit } from "./dispatcher";
import { useLurkingStore } from "./lurking";
import { useUserStore } from "./user";
import {
  fetchEmailSettings, unsubscribeMarketingEmails, updateEmailCategory, useEmailSettings,
} from "./emailSettings";

const native = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: { request: native.request }, isMock: false, proxied: (url: string) => url }));

let state: MockState;
function request(method: string, path: string, query: Record<string, string[]> | null, body: unknown): APIResponse {
  for (const route of emailSettingsRoutes) {
    const match = route.pattern.exec(path);
    if (method !== route.method || !match) continue;
    const req: Req = { method, path, query: query ?? {}, body: (body ?? {}) as Record<string, unknown>, params: match.slice(1) };
    return structuredClone(route.handler(req, state));
  }
  return fail(404, 0, "Unknown offline route.");
}

function deferred() {
  let resolve!: (response: APIResponse) => void;
  const promise = new Promise<APIResponse>((done) => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  emit("LOGOUT", null);
  state = createState();
  useUserStore.setState({ currentUserId: ME.id, authSession: null });
  useLurkingStore.setState({ generation: useLurkingStore.getState().generation + 1, sessionId: "email-test", connected: true });
  native.request.mockReset().mockImplementation(request);
});
afterEach(() => { emit("LOGOUT", null); });

test("reads and updates through the native wire envelope, preserving a family digest when unsubscribing", async () => {
  await fetchEmailSettings();
  await updateEmailCategory("family_center_digest", true);
  await updateEmailCategory("tips", true);
  expect(native.request).toHaveBeenLastCalledWith("PATCH", "/users/@me/email-settings", null, { settings: { categories: { tips: true } } });
  await unsubscribeMarketingEmails();
  expect(native.request).toHaveBeenLastCalledWith("PATCH", "/users/@me/email-settings", null, { settings: { categories: {
    communication: false, social: false, updates_and_announcements: false, tips: false, recommendations_and_events: false,
  } } });
  const settings = await fetchEmailSettings();
  expect(settings.categories).toEqual({
    communication: false, social: false, updates_and_announcements: false, tips: false,
    recommendations_and_events: false, family_center_digest: true,
  });
});

test("family digest remains server-owned while its update is pending", async () => {
  await fetchEmailSettings();
  const pending = deferred();
  native.request.mockReturnValueOnce(pending.promise);
  const update = updateEmailCategory("family_center_digest", true);
  expect(useEmailSettings.getState().isUpdating).toBe(true);
  expect(useEmailSettings.getState().settings?.categories.family_center_digest).toBe(false);
  pending.resolve(request("PATCH", "/users/@me/email-settings", null, { settings: { categories: { family_center_digest: true } } }));
  await update;
  expect(useEmailSettings.getState().settings?.categories.family_center_digest).toBe(true);
  expect((await fetchEmailSettings()).categories.family_center_digest).toBe(true);
});

test("an uninitialized response remains readable and PATCH replaces categories using the server's canonical response", async () => {
  native.request.mockResolvedValueOnce({ status: 200, body: { initialized: false, categories: { social: true } } });
  expect(await fetchEmailSettings()).toEqual({ initialized: false, categories: { social: true } });
  native.request.mockResolvedValueOnce({ status: 200, body: { initialized: true, categories: { tips: false } } });
  await updateEmailCategory("tips", true);
  expect(useEmailSettings.getState().settings).toEqual({ initialized: false, categories: { tips: false } });
});

test("a failed optimistic update restores the previous settings and rejects concurrent mutations", async () => {
  const previous = await fetchEmailSettings();
  const pending = deferred();
  native.request.mockReturnValueOnce(pending.promise);
  const update = updateEmailCategory("tips", true);
  expect(useEmailSettings.getState().settings?.categories.tips).toBe(true);
  expect(useEmailSettings.getState().isUpdating).toBe(true);
  await expect(updateEmailCategory("social", false)).rejects.toThrow("aren't ready");
  pending.resolve(fail(403, 50013, "Missing Permissions"));
  await expect(update).rejects.toThrow("Missing Permissions");
  expect(useEmailSettings.getState()).toMatchObject({ settings: previous, isUpdating: false, error: "update" });
  expect((await fetchEmailSettings()).categories.tips).toBe(false);
});

test.each([null, {}, { categories: null }, { categories: { social: "false" } }])("a malformed PATCH response rolls back instead of claiming persistence: %j", async (body) => {
  const previous = await fetchEmailSettings();
  native.request.mockResolvedValueOnce({ status: 200, body });
  await expect(updateEmailCategory("tips", true)).rejects.toThrow("valid email settings");
  expect(useEmailSettings.getState()).toMatchObject({ settings: previous, isUpdating: false, error: "update" });
});

test.each([null, { categories: {} }, { initialized: "false", categories: {} }, { initialized: true, categories: [] }])("a malformed GET response remains unloaded and retryable: %j", async (body) => {
  native.request.mockResolvedValueOnce({ status: 200, body });
  await expect(fetchEmailSettings()).rejects.toThrow();
  expect(useEmailSettings.getState()).toMatchObject({ settings: null, isFetching: false, error: "fetch" });
  expect((await fetchEmailSettings()).categories.communication).toBe(true);
});

test("concurrent reads share one request", async () => {
  const pending = deferred();
  native.request.mockReturnValueOnce(pending.promise);
  const first = fetchEmailSettings();
  const second = fetchEmailSettings();
  expect(native.request).toHaveBeenCalledTimes(1);
  pending.resolve({ status: 200, body: { initialized: false, categories: {} } });
  await expect(first).resolves.toEqual({ initialized: false, categories: {} });
  await expect(second).resolves.toEqual({ initialized: false, categories: {} });
});

test("a previous account's delayed read cannot replace the new account's preferences", async () => {
  const pending = deferred();
  native.request.mockReturnValueOnce(pending.promise);
  const old = fetchEmailSettings();
  useUserStore.setState({ currentUserId: "other-account" });
  const current = await fetchEmailSettings();
  pending.resolve({ status: 200, body: { initialized: true, categories: { family_center_digest: true } } });
  await expect(old).rejects.toMatchObject({ name: "AbortError" });
  expect(useEmailSettings.getState()).toMatchObject({ settings: current, isFetching: false, error: null });
});

test.each([
  ["auth session", () => useUserStore.setState({ authSession: { hash: "replacement" } })],
  ["gateway session", () => useLurkingStore.setState({ sessionId: "replacement" })],
  ["gateway generation", () => useLurkingStore.setState({ generation: useLurkingStore.getState().generation + 1 })],
  ["disconnect", () => emit("CONNECTION_CLOSED", null)],
  ["connection open", () => emit("CONNECTION_OPEN", null)],
  ["logout", () => emit("LOGOUT", null)],
] as const)("a changed %s discards a pending optimistic update without leaking or rolling back into the next session", async (_, change) => {
  await fetchEmailSettings();
  const pending = deferred();
  native.request.mockReturnValueOnce(pending.promise);
  const update = updateEmailCategory("tips", true);
  change();
  expect(useEmailSettings.getState().settings).toBeNull();
  pending.resolve({ status: 200, body: { categories: { tips: true } } });
  await expect(update).rejects.toMatchObject({ name: "AbortError" });
  expect(useEmailSettings.getState()).toMatchObject({ settings: null, isFetching: false, isUpdating: false, error: null });
});

test("signed-out or disconnected consumers cannot issue private preference requests", async () => {
  useUserStore.setState({ currentUserId: null });
  await expect(fetchEmailSettings()).rejects.toMatchObject({ name: "AbortError" });
  await expect(updateEmailCategory("social", true)).rejects.toMatchObject({ name: "AbortError" });
  useUserStore.setState({ currentUserId: ME.id });
  useLurkingStore.setState({ connected: false });
  await expect(fetchEmailSettings()).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request).not.toHaveBeenCalled();
});
