import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { hasSocialLayerIntegration } from "@/discord/connections";
import { ME } from "@/platform/mock/fixtures/users";
import { loadApplication } from "./applications";
import { emit } from "./dispatcher";
import { activateSDKTools, closeSDKTools, currentSDKApplication, loadDeveloperApplications, toggleSDKTools, useSDKTools } from "./sdkTools";
import { isApplicationInTestMode, resetApplicationTestMode } from "./testMode";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
const application = { id: "100", name: "My game", flags: 1024, linked_games: [{ id: "101", application: { id: "101", type: 5 } }] };
const ready = (account = ME.id) => emit("READY", { user: { ...ME, id: account }, guilds: [], session_id: "gateway", auth_session_id_hash: "account" });
const panel = () => useSDKTools.getState().panel;

function deferred() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
  service.request.mockReset();
  ready();
});
afterEach(() => { emit("LOGOUT", null); vi.unstubAllGlobals(); });

test("the SDK Tools notice respects the new integration flag even when the legacy flag disagrees", () => {
  expect(hasSocialLayerIntegration(application)).toBe(true);
  expect(hasSocialLayerIntegration({ flags_new: String(1n << 27n) })).toBe(true);
  expect(hasSocialLayerIntegration({ ...application, flags_new: "0" })).toBe(false);
  expect(hasSocialLayerIntegration({ flags_new: "bad" })).toBe(false);
  expect(hasSocialLayerIntegration({ flags_new: String((1n << 64n) | (1n << 10n)) })).toBe(false);
  expect(hasSocialLayerIntegration({ flags_new: 2 ** 53 + 1024 })).toBe(false);
});

test("public metadata and a denied test gate cannot open the panel or request a game profile", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: [application] }).mockResolvedValueOnce({ status: 403 });
  await loadApplication(application.id);
  toggleSDKTools(application.id);
  expect(panel()).toBeNull();
  await activateSDKTools(application.id, true);
  expect(panel()).toBeNull();
  expect(isApplicationInTestMode(application.id)).toBe(false);
});

test("application membership opens tools for just that app, never sandbox access", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: [{ id: application.id }] })
    .mockResolvedValueOnce({ status: 200, body: [application] }).mockResolvedValueOnce({ status: 403 });
  await Promise.all([loadDeveloperApplications(), loadDeveloperApplications()]);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("GET", "/applications", { with_team_applications: ["true"] }, undefined);
  await loadApplication(application.id);
  toggleSDKTools("101");
  expect(panel()).toBeNull();
  toggleSDKTools(application.id);
  expect(currentSDKApplication(application.id)).toEqual(application);
  await activateSDKTools(application.id, true);
  expect(panel()?.openGameProfile).toBe(false);
  expect(isApplicationInTestMode(application.id)).toBe(false);
  closeSDKTools();
  expect(currentSDKApplication(application.id)).toBeUndefined();
});

test.each(["logout", "account", "gateway", "same-auth-hash"])("a late developer list cannot reopen the panel after %s", async (change) => {
  const request = deferred();
  service.request.mockReturnValueOnce(request.promise);
  const load = loadDeveloperApplications();
  if (change === "account") ready("200");
  else if (change === "gateway") { emit("CONNECTION_CLOSED", null); emit("CONNECTION_OPEN", null); }
  else if (change === "same-auth-hash") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" });
  else { emit("LOGOUT", null); ready(); }
  request.resolve({ status: 200, body: [{ id: application.id }] });
  await load;
  toggleSDKTools(application.id);
  expect(panel()).toBeNull();
});

test("only successful authorizations may auto-open the matching profile, and reset invalidates its actions", async () => {
  service.request.mockResolvedValueOnce({ status: 204 }).mockResolvedValueOnce({ status: 200, body: application });
  await activateSDKTools(application.id, true);
  expect(panel()).toEqual({ applicationId: application.id, openGameProfile: true });
  expect(currentSDKApplication(application.id)).toEqual(application);
  expect(currentSDKApplication("101")).toBeUndefined();
  resetApplicationTestMode();
  expect(currentSDKApplication(application.id)).toBeUndefined();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "account" });
  expect(panel()).toBeNull();
});

test("closing and reopening the same SDK panel discards its pending test permission", async () => {
  const delayed = deferred();
  service.request.mockResolvedValueOnce({ status: 200, body: [{ id: application.id }] }).mockReturnValueOnce(delayed.promise);
  await loadDeveloperApplications();
  toggleSDKTools(application.id);
  const pending = activateSDKTools(application.id, true);
  closeSDKTools();
  toggleSDKTools(application.id);
  delayed.resolve({ status: 204 });
  await pending;
  expect(isApplicationInTestMode(application.id)).toBe(false);
  expect(panel()).toEqual({ applicationId: application.id, openGameProfile: false });
  expect(service.request).toHaveBeenCalledTimes(2);
});

test("an earlier gate cannot replace a newer activation or inherit its profile opt-in", async () => {
  const delayed = deferred();
  service.request.mockReturnValueOnce(delayed.promise).mockResolvedValueOnce({ status: 204 })
    .mockResolvedValueOnce({ status: 200, body: application });
  const stale = activateSDKTools("200", true);
  await activateSDKTools(application.id, false);
  delayed.resolve({ status: 204 });
  await stale;
  expect(panel()).toEqual({ applicationId: application.id, openGameProfile: false });
  expect(currentSDKApplication(application.id)).toEqual(application);
});

test("an embedded activity activation cannot smuggle an unverified origin through an SDK link", async () => {
  service.request.mockResolvedValueOnce({ status: 204 }).mockResolvedValueOnce({ status: 200, body: { ...application, embedded_surfaces: [0] } });
  await activateSDKTools(application.id, true);
  expect(panel()).toBeNull();
  expect(isApplicationInTestMode(application.id)).toBe(false);
});
