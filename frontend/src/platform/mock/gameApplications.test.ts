import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { applicationAuthorization, loadApplicationAuthorization } from "@/stores/applicationAuthorization";
import { fetchAuthorizations, revokeAuthorization } from "@/stores/actions/connections";
import { dispatch, emit } from "@/stores/dispatcher";
import type { APIResponse, GatewayDispatch } from "../types";
import { on } from "./emitter";
import { GAME_COMMAND_FIXTURE as ids, completeMockGameAuthorization, gameApplicationCall, gameApplicationRoutes, mockGameApplications } from "./gameApplications";
import { ME } from "./fixtures/users";
import { libraryMasterSku } from "./rest/activity";
import { connectionRoutes } from "./rest/connections";
import { fail, type Req } from "./rest/core";
import { buildSnapshot } from "./snapshot";
import { SESSION_ID } from "./session";
import { createState, type MockState } from "./state";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, isMock: false, proxied: (url: string) => url }));
let state: MockState;
let unsubscribe: () => void;
beforeEach(() => {
  emit("LOGOUT", null);
  service.request.mockReset().mockImplementation((method: string, path: string, query: Record<string, string[]> | null, body: unknown): APIResponse => {
    for (const route of [...gameApplicationRoutes, ...connectionRoutes]) {
      const match = route.pattern.exec(path);
      if (route.method !== method || !match) continue;
      const req: Req = { method, path, query: query ?? {}, body: (body ?? {}) as Record<string, unknown>, params: match.slice(1) };
      if (route.matches && !route.matches(req, state)) continue;
      return structuredClone(route.handler(req, state));
    }
    return fail(404, 0, "Unknown offline game route.");
  });
  unsubscribe = on("discord:dispatch", (event) => dispatch(event as GatewayDispatch));
});
afterEach(() => { unsubscribe(); emit("LOGOUT", null); vi.unstubAllGlobals(); });
function start(mode: string) {
  vi.stubGlobal("location", { search: `?mock&gameCommands=${mode}` });
  state = createState();
  emit("READY", buildSnapshot(state));
}

test.each(["linked", "connected", "launch-fail"])("%s uses an actual revocable parent grant", async (mode) => {
  start(mode);
  await loadApplicationAuthorization(ids.applicationId);
  expect(applicationAuthorization(ids.applicationId)).toEqual({ fetched: true, hasAlreadyLinked: true });
  const grant = (await fetchAuthorizations()).find((entry) => entry.application.id === ids.parentId);
  assert.isDefined(grant);
  await revokeAuthorization(grant);
  expect(applicationAuthorization(ids.applicationId)).toEqual({ fetched: true, hasAlreadyLinked: false });
});

test.each(["web", "rpc", "launchable"])("%s capability cannot fabricate an account link", async (mode) => {
  start(mode);
  await loadApplicationAuthorization(ids.applicationId);
  expect(applicationAuthorization(ids.applicationId)).toEqual({ fetched: true, hasAlreadyLinked: false });
});

test.each(["connected", "launchable"])("Cloud Play defers to the %s alternate without opening it or requesting account access", (mode) => {
  start(mode);
  const local = (...applications: string[]) => gameApplicationCall("LaunchableGame", [ME.id, SESSION_ID, applications], state);
  expect(local("42")).toBeNull();
  expect(local("42", ids.applicationId)).toBe(ids.applicationId);
  expect(local(ids.gameId, ids.applicationId)).toBe(ids.gameId);
  expect(mockGameApplications(state).launches).toBe(0);
  expect(service.request).not.toHaveBeenCalled();
});

test("a registered game needs a current product to launch from Library, independently of profile launches", () => {
  start("launchable");
  const lookup = () => gameApplicationCall("LibraryLaunchers", [ME.id, SESSION_ID], state);
  const launch = (sku?: string) => gameApplicationCall("LaunchGame", [ME.id, SESSION_ID, ids.gameId, "", sku], state);
  expect(lookup()).toEqual({});
  expect(() => launch("20")).toThrow(/unavailable/);
  launch();
  expect(mockGameApplications(state).launches).toBe(1);
  start("launchable&library=owned");
  const sku = libraryMasterSku(state, ids.gameId);
  assert.isDefined(sku);
  expect(lookup()).toEqual({ [ids.gameId]: "registered" });
  expect(() => launch("other")).toThrow(/unavailable/);
  launch(sku);
  expect(mockGameApplications(state).launches).toBe(1);
});

test.each(["preview", "preorder"])("%s shows a matching running app but never exposes the master registration", (mode) => {
  const lookup = () => gameApplicationCall("LibraryLaunchers", [ME.id, SESSION_ID], state);
  start(`launchable&library=${mode}`);
  expect(lookup()).toEqual({});
  start(`connected&library=${mode}`);
  expect(lookup()).toEqual({ [ids.gameId]: "running" });
  expect(() => gameApplicationCall("LaunchGame", [ME.id, SESSION_ID, ids.gameId, "", ids.skuId], state)).toThrow(/unavailable/);
  expect(mockGameApplications(state).launches).toBe(0);
});

test("the canonical game cannot authorize an RPC subscription for a different official application", async () => {
  start("rpc");
  const authorize = (target: string) => gameApplicationCall("StartGameAuthorization", [ME.id, SESSION_ID, ids.gameId, "rpc", target], state);
  expect(() => authorize(ids.gameId)).toThrow(/subscription/);
  expect(() => authorize(ids.parentId)).toThrow(/subscription/);
  expect(authorize(ids.applicationId)).toBe("rpc");
  await loadApplicationAuthorization(ids.gameId);
  expect(applicationAuthorization(ids.gameId).hasAlreadyLinked).toBe(false);
});

test("starting authorization stays unlinked until the offline provider callback issues its parent grant", async () => {
  start("web");
  await loadApplicationAuthorization(ids.applicationId);
  gameApplicationCall("StartGameAuthorization", [ME.id, SESSION_ID, ids.applicationId, "web", ids.authorizationURL], state);
  expect(applicationAuthorization(ids.applicationId).hasAlreadyLinked).toBe(false);
  completeMockGameAuthorization(state);
  expect(applicationAuthorization(ids.applicationId).hasAlreadyLinked).toBe(true);
});
