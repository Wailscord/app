import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ApplicationRecord } from "@/discord/games";
import { ME } from "@/platform/mock/fixtures/users";
import { loadApplication } from "./applications";
import { loadDeveloperShelf } from "./developerShelf";
import { mergeSettingsLocal } from "./userSettings";
import { emit } from "./dispatcher";
import { useUserStore } from "./user";
import {
  authorizeActivityOverride, authorizeApplicationTestMode, isApplicationInTestMode, resetApplicationTestMode, resetApplicationTestModeError,
  testModeOrigin, useApplicationTestMode,
} from "./testMode";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
const desktop: ApplicationRecord = { id: "10", name: "Desktop application", flags: 131072, embedded_surfaces: [] };
const embedded: ApplicationRecord = { id: "20", name: "Embedded application", embedded_surfaces: [0], primary_sku_id: "21" };
const branch = { id: "11", name: "beta", created_at: "2026-01-01T00:00:00.000Z" };
const state = useApplicationTestMode.getState;
let storage: Map<string, string>;
const key = (account = ME.id) => `TestModeStore:${account}`;
const ready = (account = ME.id, sessionId = "test-mode") => emit("READY", {
  user: { ...ME, id: account }, guilds: [], session_id: sessionId, auth_session_id_hash: `auth-${sessionId}`,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function allow(application: ApplicationRecord) {
  service.request.mockResolvedValueOnce({ status: 204 }).mockResolvedValueOnce({ status: 200, body: application });
}

function branchesSettled() {
  if (!state().branchesLoading) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const unsubscribe = useApplicationTestMode.subscribe((next) => {
      if (next.branchesLoading) return;
      unsubscribe();
      resolve();
    });
  });
}

function restored(applicationId: string) {
  return new Promise<void>((resolve) => {
    const unsubscribe = useApplicationTestMode.subscribe(() => {
      if (!isApplicationInTestMode(applicationId)) return;
      unsubscribe();
      resolve();
    });
  });
}

function failed() {
  return new Promise<void>((resolve) => {
    const unsubscribe = useApplicationTestMode.subscribe((next) => {
      if (!next.error) return;
      unsubscribe();
      resolve();
    });
  });
}

beforeEach(() => {
  emit("LOGOUT", null);
  service.request.mockReset();
  storage = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (name: string) => storage.get(name) ?? null,
    setItem: (name: string, value: string) => { storage.set(name, value); },
    removeItem: (name: string) => { storage.delete(name); },
  });
  ready();
});
afterEach(() => {
  emit("LOGOUT", null);
  service.request.mockReset();
  vi.unstubAllGlobals();
});

async function teamActivity() {
  mergeSettingsLocal({ appearance: { developerMode: true } });
  service.request.mockResolvedValueOnce({ status: 200, body: [embedded] });
  const shelf = await loadDeveloperShelf();
  if (!shelf) throw new Error("Missing team activity");
  return shelf;
}

test("a team card or cached app is not a test grant; switching requires both permission and fresh MAIN metadata", async () => {
  const shelf = await teamActivity();
  const origin = "https://localhost:3000";
  expect(await authorizeActivityOverride(shelf, desktop.id, origin)).toBeNull();
  expect(service.request).toHaveBeenCalledTimes(1);
  allow(desktop);
  await authorizeApplicationTestMode(desktop.id);
  service.request.mockResolvedValueOnce({ status: 200, body: [embedded] });
  await loadApplication(embedded.id);
  service.request.mockResolvedValueOnce({ status: 403 });
  expect(await authorizeActivityOverride(shelf, embedded.id, origin)).toBeNull();
  expect(isApplicationInTestMode(desktop.id)).toBe(true);
  allow({ ...embedded, embedded_surfaces: [1] });
  expect(await authorizeActivityOverride(shelf, embedded.id, origin)).toBeNull();
  expect(isApplicationInTestMode(desktop.id)).toBe(true);
  const app = { ...embedded, embedded_activity_config: { supported_platforms: ["web"] } };
  allow(app);
  expect(await authorizeActivityOverride(shelf, embedded.id, origin)).toEqual(app);
  expect(testModeOrigin(embedded.id)).toBe(origin);
  expect(isApplicationInTestMode(desktop.id)).toBe(false);
  expect(JSON.parse(storage.get(key()) ?? "null")).toEqual({ applicationId: embedded.id, originURL: origin });
  resetApplicationTestMode();
  expect(testModeOrigin(embedded.id)).toBeUndefined();
  expect(storage.has(key())).toBe(false);
});

test("the launcher accepts only an explicit HTTPS or loopback origin and never inherits the client origin", async () => {
  vi.stubGlobal("location", new URL("https://client.example/app"));
  const shelf = await teamActivity();
  for (const origin of ["http://remote.example", "https://client.example", "https://local.example?query=private", "https://example.com/a",
    "https://a:b@host.example", "https://example.com#fragment", "data:text/html,test", "", "http://localhost:8080/../"]) {
    expect(await authorizeActivityOverride(shelf, embedded.id, origin)).toBeNull();
  }
  expect(service.request).toHaveBeenCalledTimes(1);
  for (const origin of ["https://dev.example", "http://localhost:3000", "http://127.0.0.1:8000", "http://[::1]:9090"]) {
    allow({ ...embedded, embedded_activity_config: { supported_platforms: ["web"] } });
    await authorizeActivityOverride(shelf, embedded.id, origin);
    expect(testModeOrigin(embedded.id)).toBe(origin);
  }
});

test("retiring the shelf cancels pending overrides without granting a stale selection", async () => {
  const shelf = await teamActivity(), origin = "https://localhost:3000";
  const pending = deferred<{ status: number }>();
  service.request.mockReturnValueOnce(pending.promise);
  const result = authorizeActivityOverride(shelf, embedded.id, origin);
  mergeSettingsLocal({ appearance: { developerMode: false } });
  pending.resolve({ status: 204 });
  expect(await result).toBeNull();
  expect(await authorizeActivityOverride(shelf, embedded.id, origin)).toBeNull();
  expect(service.request).toHaveBeenCalledTimes(2);
  expect(storage.has(key())).toBe(false);
  expect(isApplicationInTestMode(embedded.id)).toBe(false);
  expect(state().authorizing.size).toBe(0);
});

test.each([0, 302, 403, 500])("only a successful 2xx permission response can authorize (%s)", async (status) => {
  service.request.mockResolvedValueOnce({ status, body: { message: "Denied" } });
  expect(await authorizeApplicationTestMode(desktop.id)).toBeNull();
  expect(service.request).toHaveBeenCalledExactlyOnceWith("GET", "/activities/10/test-mode", null, undefined);
  expect(state()).toMatchObject({ applicationId: null, application: undefined, originURL: null, error: "Do not have access!" });
  expect(state().authorizing.size).toBe(0);
  expect(isApplicationInTestMode(desktop.id)).toBe(false);
  expect(storage.has(key())).toBe(false);
});

test.each([200, 201, 204, 299])("native successful 2xx permission responses authorize (%s)", async (status) => {
  service.request.mockResolvedValueOnce({ status }).mockResolvedValueOnce({ status: 200, body: desktop });
  expect(await authorizeApplicationTestMode(desktop.id)).toEqual(desktop);
  expect(isApplicationInTestMode(desktop.id)).toBe(true);
});

test("a failed permission request is contained and the error reset does not grant access", async () => {
  service.request.mockRejectedValueOnce(new Error("Offline"));
  expect(await authorizeApplicationTestMode(desktop.id)).toBeNull();
  expect(state().error).toBe("Do not have access!");
  resetApplicationTestModeError();
  expect(state().error).toBeNull();
  expect(isApplicationInTestMode(desktop.id)).toBe(false);
  expect(state().authorizing.size).toBe(0);
});

test("public metadata already in the shared cache is not permission", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: [desktop] });
  await loadApplication(desktop.id);
  service.request.mockClear();
  service.request.mockResolvedValueOnce({ status: 403 });
  expect(await authorizeApplicationTestMode(desktop.id)).toBeNull();
  expect(service.request).toHaveBeenCalledExactlyOnceWith("GET", "/activities/10/test-mode", null, undefined);
  expect(isApplicationInTestMode(desktop.id)).toBe(false);
  service.request.mockClear();
  service.request.mockResolvedValueOnce({ status: 204 });
  expect(await authorizeApplicationTestMode(desktop.id)).toEqual(desktop);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("GET", "/activities/10/test-mode", null, undefined);
  expect(isApplicationInTestMode(desktop.id)).toBe(true);
});

test.each([null, { ...desktop, id: "99" }, { id: desktop.id }])("mismatched or malformed public metadata cannot enable an application %#", async (body) => {
  service.request.mockResolvedValueOnce({ status: 204 }).mockResolvedValueOnce({ status: 200, body });
  expect(await authorizeApplicationTestMode(desktop.id)).toBeNull();
  expect(state().error).toBe("Discord did not return this application.");
  expect(state().applicationId).toBeNull();
  expect(state().branches).toEqual([]);
  expect(state().authorizing.size).toBe(0);
  expect(storage.has(key())).toBe(false);
});

test("metadata failures leave a previously authorized app intact", async () => {
  allow(desktop);
  await authorizeApplicationTestMode(desktop.id);
  service.request.mockResolvedValueOnce({ status: 204 }).mockResolvedValueOnce({ status: 503, body: { message: "Metadata unavailable" } });
  expect(await authorizeApplicationTestMode(embedded.id, "https://localhost:3000")).toBeNull();
  expect(state()).toMatchObject({ applicationId: desktop.id, application: desktop, error: "Metadata unavailable" });
  expect(isApplicationInTestMode(desktop.id)).toBe(true);
  expect(isApplicationInTestMode(embedded.id)).toBe(false);
});

test("nonembedded applications ignore origins and do not manufacture a master branch", async () => {
  allow(desktop);
  expect(await authorizeApplicationTestMode(desktop.id, "not an origin")).toEqual(desktop);
  expect(state()).toMatchObject({ applicationId: desktop.id, originURL: null, branches: [], branchesLoading: false, branchesError: null });
  expect(testModeOrigin(desktop.id)).toBeUndefined();
  expect(service.request.mock.calls.map((call) => call.slice(0, 2))).toEqual([
    ["GET", "/activities/10/test-mode"], ["GET", "/applications/10/public"],
  ]);
  expect(JSON.parse(storage.get(key()) ?? "")).toEqual({ applicationId: desktop.id, originURL: null });
});

test.each([undefined, "", "example.invalid", "javascript:alert(1)", "file:///tmp/index.html", "http://example.invalid", "https://name:password@example.invalid", " https://localhost:3000"])(
  "embedded applications require a valid web URL (%s)", async (origin) => {
    allow(embedded);
    expect(await authorizeApplicationTestMode(embedded.id, origin)).toBeNull();
    expect(state().error).toBe("Invalid Origin URL for embedded application");
    expect(testModeOrigin(embedded.id)).toBeUndefined();
    expect(state().branches).toEqual([]);
    expect(service.request).toHaveBeenCalledTimes(2);
    expect(storage.has(key())).toBe(false);
  });

test.each(["http://127.0.0.1:3000", "http://localhost:3000/path?debug=1", "http://[::1]:3000", "https://localhost:3000/path?debug=1"])("embedded origins apply only to the matching authorized app (%s)", async (origin) => {
  allow(embedded);
  expect(await authorizeApplicationTestMode(embedded.id, origin)).toEqual(embedded);
  expect(state()).toMatchObject({ applicationId: embedded.id, originURL: origin, branches: [], branchesLoading: false });
  expect(testModeOrigin(embedded.id)).toBe(origin);
  expect(testModeOrigin(desktop.id)).toBeUndefined();
  expect(service.request).toHaveBeenCalledTimes(2);
  expect(JSON.parse(storage.get(key()) ?? "")).toEqual({ applicationId: embedded.id, originURL: origin });
});

test("a desktop primary SKU loads only real branches after authorization", async () => {
  const response = deferred<{ status: number; body: unknown }>();
  allow({ ...desktop, primary_sku_id: "12" });
  service.request.mockReturnValueOnce(response.promise);
  await authorizeApplicationTestMode(desktop.id);
  expect(isApplicationInTestMode(desktop.id)).toBe(true);
  expect(state()).toMatchObject({ branches: [], branchesLoading: true, branchesError: null });
  expect(service.request).toHaveBeenLastCalledWith("GET", "/applications/10/branches", null, undefined);
  const settled = branchesSettled();
  response.resolve({ status: 200, body: [branch] });
  await settled;
  expect(state().branches).toEqual([branch]);
  expect(state().branchesError).toBeNull();
});

test.each([
  { status: 503, body: { message: "Branches unavailable" }, error: "Branches unavailable" },
  { status: 200, body: [{ ...branch, id: "11/path" }], error: "Discord did not return valid application branches." },
  { status: 200, body: { branches: [branch] }, error: "Discord did not return valid application branches." },
])("branch failures are visible without revoking authorization or minting branches %#", async ({ status, body, error }) => {
  const response = deferred<{ status: number; body: unknown }>();
  allow({ ...desktop, primary_sku_id: "12" });
  service.request.mockReturnValueOnce(response.promise);
  await authorizeApplicationTestMode(desktop.id);
  const settled = branchesSettled(), generation = state().authorizationGeneration;
  response.resolve({ status, body });
  await settled;
  expect(state().authorizationGeneration).toBe(generation);
  expect(state()).toMatchObject({ applicationId: desktop.id, branches: [], branchesError: error, error: null });
  expect(isApplicationInTestMode(desktop.id)).toBe(true);
});

test.each([401, 403, 404])("an explicit same-app denial (%s) revokes the active origin and saved choice", async (status) => {
  allow(embedded);
  await authorizeApplicationTestMode(embedded.id, "https://localhost:3000");
  const generation = state().authorizationGeneration;
  service.request.mockResolvedValueOnce({ status });
  expect(await authorizeApplicationTestMode(embedded.id, "https://localhost:3001")).toBeNull();
  expect(state().authorizationGeneration).toBeGreaterThan(generation);
  expect(state()).toMatchObject({ applicationId: null, branches: [], error: "Do not have access!" });
  expect(testModeOrigin(embedded.id)).toBeUndefined();
  expect(storage.has(key())).toBe(false);
});

test.each([{ status: 503 }, { status: 403, body: { code: 40117 } }])("a temporary failure does not forget the saved developer selection %#", async (response) => {
  allow(desktop);
  await authorizeApplicationTestMode(desktop.id);
  const saved = storage.get(key());
  service.request.mockResolvedValueOnce(response);
  expect(await authorizeApplicationTestMode(desktop.id)).toBeNull();
  expect(storage.get(key())).toBe(saved);
});

test("a retired denial cannot revoke a newer grant", async () => {
  const old = deferred<{ status: number }>();
  service.request.mockReturnValueOnce(old.promise);
  const original = authorizeApplicationTestMode(desktop.id);
  allow(desktop);
  await authorizeApplicationTestMode(desktop.id);
  const generation = state().authorizationGeneration;
  old.resolve({ status: 403 });
  expect(await original).toBeNull();
  expect(state().authorizationGeneration).toBe(generation);
  expect(isApplicationInTestMode(desktop.id)).toBe(true);
  expect(storage.has(key())).toBe(true);
});

test("dismissed metadata cannot activate a new app or clear a newer pending selection", async () => {
  allow(embedded);
  await authorizeApplicationTestMode(embedded.id, "https://localhost:3000");
  const saved = storage.get(key());
  const metadata = deferred<{ status: number; body: unknown }>(), started = deferred<void>();
  service.request.mockResolvedValueOnce({ status: 204 }).mockImplementationOnce(() => { started.resolve(); return metadata.promise; });
  const controller = new AbortController();
  const first = authorizeApplicationTestMode(desktop.id, undefined, controller.signal);
  await started.promise;
  controller.abort();
  expect(state().authorizing.size).toBe(0);
  const next = deferred<{ status: number }>();
  service.request.mockReturnValueOnce(next.promise);
  const replacement = authorizeApplicationTestMode(desktop.id);
  metadata.resolve({ status: 200, body: { ...desktop, primary_sku_id: "12" } });
  expect(await first).toBeNull();
  expect(state().authorizing.has(desktop.id)).toBe(true);
  expect(storage.get(key())).toBe(saved);
  expect(isApplicationInTestMode(embedded.id)).toBe(true);
  next.resolve({ status: 403 });
  await replacement;
  expect(service.request).toHaveBeenCalledTimes(5);
});

test("a denied replacement preserves the active application and its branches", async () => {
  allow({ ...desktop, primary_sku_id: "12" });
  service.request.mockResolvedValueOnce({ status: 200, body: [branch] });
  await authorizeApplicationTestMode(desktop.id);
  await branchesSettled();
  const generation = state().authorizationGeneration;
  service.request.mockResolvedValueOnce({ status: 403 });
  expect(await authorizeApplicationTestMode(embedded.id, "https://localhost:3000")).toBeNull();
  expect(state().authorizationGeneration).toBe(generation);
  expect(state()).toMatchObject({ applicationId: desktop.id, branches: [branch], error: "Do not have access!" });
  expect(isApplicationInTestMode(desktop.id)).toBe(true);
  expect(isApplicationInTestMode(embedded.id)).toBe(false);
});

test("an older public response cannot replace the more recently requested application", async () => {
  const oldMetadata = deferred<{ status: number; body: unknown }>();
  const metadataStarted = deferred<void>();
  service.request.mockResolvedValueOnce({ status: 204 }).mockImplementationOnce(() => {
    metadataStarted.resolve();
    return oldMetadata.promise;
  });
  const old = authorizeApplicationTestMode(desktop.id);
  await metadataStarted.promise;
  allow(embedded);
  await authorizeApplicationTestMode(embedded.id, "http://localhost:3000");
  oldMetadata.resolve({ status: 200, body: desktop });
  expect(await old).toBeNull();
  expect(state()).toMatchObject({ applicationId: embedded.id, originURL: "http://localhost:3000", error: null });
  expect(isApplicationInTestMode(desktop.id)).toBe(false);
  expect(state().authorizing.size).toBe(0);
});

test("a retired authorization failure cannot overwrite the newer app or error", async () => {
  const oldAccess = deferred<{ status: number }>();
  service.request.mockReturnValueOnce(oldAccess.promise);
  const old = authorizeApplicationTestMode(desktop.id);
  allow(embedded);
  await authorizeApplicationTestMode(embedded.id, "http://localhost:3000");
  oldAccess.reject(new Error("Old failure"));
  expect(await old).toBeNull();
  expect(state()).toMatchObject({ applicationId: embedded.id, error: null });
});

test("an older same-app request cannot clear the replacement's pending state", async () => {
  const oldAccess = deferred<{ status: number }>(), newAccess = deferred<{ status: number }>();
  service.request.mockReturnValueOnce(oldAccess.promise).mockReturnValueOnce(newAccess.promise).mockResolvedValueOnce({ status: 200, body: desktop });
  const old = authorizeApplicationTestMode(desktop.id), replacement = authorizeApplicationTestMode(desktop.id);
  oldAccess.resolve({ status: 204 });
  expect(await old).toBeNull();
  expect(state().authorizing.has(desktop.id)).toBe(true);
  newAccess.resolve({ status: 204 });
  expect(await replacement).toEqual(desktop);
  expect(state().authorizing.size).toBe(0);
});

test("late branches from a replaced app cannot overwrite the current app's server branches", async () => {
  const oldBranches = deferred<{ status: number; body: unknown }>(), newBranches = deferred<{ status: number; body: unknown }>();
  allow({ ...desktop, primary_sku_id: "12" });
  service.request.mockReturnValueOnce(oldBranches.promise);
  await authorizeApplicationTestMode(desktop.id);
  const replacement = { id: "30", name: "Replacement", primary_sku_id: "32" };
  allow(replacement);
  service.request.mockReturnValueOnce(newBranches.promise);
  await authorizeApplicationTestMode(replacement.id);
  const settled = branchesSettled(), replacementBranch = { ...branch, id: "31", name: "replacement beta" };
  const published: string[] = [];
  const unsubscribe = useApplicationTestMode.subscribe((next) => { published.push(...next.branches.map((row) => row.id)); });
  oldBranches.resolve({ status: 200, body: [branch] });
  newBranches.resolve({ status: 200, body: [replacementBranch] });
  await settled;
  unsubscribe();
  expect(published).not.toContain(branch.id);
  expect(state()).toMatchObject({ applicationId: replacement.id, branches: [replacementBranch], branchesError: null });
});

test.each(["account", "auth", "gateway", "disconnect", "logout", "reset"])("late authorization responses are retired by %s changes", async (change) => {
  const metadata = deferred<{ status: number; body: unknown }>(), started = deferred<void>();
  service.request.mockResolvedValueOnce({ status: 204 }).mockImplementationOnce(() => {
    started.resolve();
    return metadata.promise;
  });
  const pending = authorizeApplicationTestMode(embedded.id, "http://localhost:3000");
  await started.promise;
  if (change === "account") useUserStore.setState({ currentUserId: "200" });
  if (change === "auth") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different-auth" });
  if (change === "gateway") ready(ME.id, "new-gateway");
  if (change === "disconnect") emit("CONNECTION_CLOSED", null);
  if (change === "logout") emit("LOGOUT", null);
  if (change === "reset") resetApplicationTestMode();
  metadata.resolve({ status: 200, body: embedded });
  expect(await pending).toBeNull();
  expect(state()).toMatchObject({ applicationId: null, originURL: null, branches: [], error: null });
  expect(state().authorizing.size).toBe(0);
  expect(isApplicationInTestMode(embedded.id)).toBe(false);
  expect(testModeOrigin(embedded.id)).toBeUndefined();
});

test("a saved account choice is revalidated with GET before any restored grant or origin", async () => {
  const origin = "http://localhost:3000";
  allow(embedded);
  await authorizeApplicationTestMode(embedded.id, origin);
  const saved = storage.get(key());
  emit("CONNECTION_CLOSED", null);
  const permission = deferred<{ status: number }>();
  service.request.mockClear();
  service.request.mockReturnValueOnce(permission.promise).mockResolvedValueOnce({ status: 200, body: embedded });
  const complete = restored(embedded.id);
  ready(ME.id, "restored");
  expect(state().applicationId).toBeNull();
  expect(isApplicationInTestMode(embedded.id)).toBe(false);
  expect(testModeOrigin(embedded.id)).toBeUndefined();
  expect(service.request).toHaveBeenCalledExactlyOnceWith("GET", "/activities/20/test-mode", null, undefined);
  permission.resolve({ status: 204 });
  await complete;
  expect(testModeOrigin(embedded.id)).toBe(origin);
  expect(storage.get(key())).toBe(saved);
  expect(service.request.mock.calls.every((call) => call[0] === "GET")).toBe(true);
});

test("a denied restored choice cannot authorize, fetch public metadata, or leak another account's origin", async () => {
  storage.set(key(), JSON.stringify({ applicationId: embedded.id, originURL: "http://localhost:3000" }));
  service.request.mockResolvedValueOnce({ status: 403 });
  const denied = failed();
  ready(ME.id, "restore-denied");
  await denied;
  expect(storage.has(key())).toBe(false);
  expect(state().applicationId).toBeNull();
  expect(testModeOrigin(embedded.id)).toBeUndefined();
  expect(service.request).toHaveBeenCalledTimes(1);
  service.request.mockClear();
  ready("200", "other-account");
  expect(service.request).not.toHaveBeenCalled();
  expect(state().error).toBeNull();
});

test("an auth-session replacement removes an active grant and revalidates the choice", async () => {
  allow(embedded);
  await authorizeApplicationTestMode(embedded.id, "https://localhost:3000");
  const permission = deferred<{ status: number }>();
  service.request.mockClear();
  service.request.mockReturnValueOnce(permission.promise);
  const denied = failed();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement-auth" });
  expect(isApplicationInTestMode(embedded.id)).toBe(false);
  expect(testModeOrigin(embedded.id)).toBeUndefined();
  expect(state().applicationId).toBeNull();
  permission.resolve({ status: 403 });
  await denied;
  expect(isApplicationInTestMode(embedded.id)).toBe(false);
  expect(service.request).toHaveBeenCalledTimes(1);
});

test("late account-bound branches cannot appear after a new account authorizes its own app", async () => {
  const oldBranches = deferred<{ status: number; body: unknown }>();
  allow({ ...desktop, primary_sku_id: "12" });
  service.request.mockReturnValueOnce(oldBranches.promise);
  await authorizeApplicationTestMode(desktop.id);
  ready("200", "other-account");
  expect(state().branches).toEqual([]);
  const newBranches = deferred<{ status: number; body: unknown }>();
  const replacement = { id: "30", name: "Other account application", primary_sku_id: "32" };
  allow(replacement);
  service.request.mockReturnValueOnce(newBranches.promise);
  await authorizeApplicationTestMode(replacement.id);
  const settled = branchesSettled(), replacementBranch = { ...branch, id: "31" };
  const published: string[] = [];
  const unsubscribe = useApplicationTestMode.subscribe((next) => { published.push(...next.branches.map((row) => row.id)); });
  oldBranches.resolve({ status: 200, body: [branch] });
  newBranches.resolve({ status: 200, body: [replacementBranch] });
  await settled;
  unsubscribe();
  expect(published).not.toContain(branch.id);
  expect(state()).toMatchObject({ applicationId: replacement.id, branches: [replacementBranch] });
});

test("reset and logout clear the persisted choice, active origin, pending requests and errors", async () => {
  allow(embedded);
  await authorizeApplicationTestMode(embedded.id, "http://localhost:3000");
  service.request.mockResolvedValueOnce({ status: 403 });
  await authorizeApplicationTestMode(desktop.id);
  resetApplicationTestMode();
  expect(state()).toMatchObject({ applicationId: null, originURL: null, error: null, branches: [], branchesError: null });
  expect(storage.has(key())).toBe(false);
  allow(embedded);
  await authorizeApplicationTestMode(embedded.id, "http://localhost:3000");
  emit("LOGOUT", null);
  expect(state()).toMatchObject({ applicationId: null, originURL: null, error: null, branches: [], branchesError: null });
  expect(state().authorizing.size).toBe(0);
  expect(testModeOrigin(embedded.id)).toBeUndefined();
  expect(storage.has(key())).toBe(false);
});

test("a failed newer request still retires an older authorization success", async () => {
  const metadata = deferred<{ status: number; body: unknown }>(), started = deferred<void>();
  service.request.mockResolvedValueOnce({ status: 204 }).mockImplementationOnce(() => {
    started.resolve();
    return metadata.promise;
  });
  const old = authorizeApplicationTestMode(desktop.id);
  await started.promise;
  service.request.mockResolvedValueOnce({ status: 403 });
  expect(await authorizeApplicationTestMode(embedded.id, "http://localhost:3000")).toBeNull();
  metadata.resolve({ status: 200, body: desktop });
  expect(await old).toBeNull();
  expect(state()).toMatchObject({ applicationId: null, error: "Do not have access!" });
});

test("successful same-app reauthorization retires consumers even when the shared metadata object is reused", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: [desktop] });
  await loadApplication(desktop.id);
  service.request.mockResolvedValueOnce({ status: 204 });
  await authorizeApplicationTestMode(desktop.id);
  const original = state().application, generation = state().authorizationGeneration;
  service.request.mockResolvedValueOnce({ status: 204 });
  await authorizeApplicationTestMode(desktop.id);
  expect(state().application).toBe(original);
  expect(state().authorizationGeneration).toBeGreaterThan(generation);
  expect(isApplicationInTestMode(desktop.id)).toBe(true);
  const reauthorized = state().authorizationGeneration;
  resetApplicationTestMode();
  expect(state().authorizationGeneration).toBeGreaterThan(reauthorized);
  expect(state().application).toBeUndefined();
});

test("an invalid replacement cannot allow an older public response to activate", async () => {
  const metadata = deferred<{ status: number; body: unknown }>(), started = deferred<void>();
  service.request.mockResolvedValueOnce({ status: 204 }).mockImplementationOnce(() => {
    started.resolve();
    return metadata.promise;
  });
  const old = authorizeApplicationTestMode(desktop.id);
  await started.promise;
  expect(await authorizeApplicationTestMode("10/invalid")).toBeNull();
  metadata.resolve({ status: 200, body: desktop });
  expect(await old).toBeNull();
  expect(state()).toMatchObject({ applicationId: null, error: "Invalid Application ID" });
});

test("a new explicit choice supersedes an in-flight restored choice", async () => {
  storage.set(key(), JSON.stringify({ applicationId: desktop.id, originURL: null }));
  const permission = deferred<{ status: number }>();
  service.request.mockReturnValueOnce(permission.promise);
  ready(ME.id, "restoring");
  expect(state().authorizing.has(desktop.id)).toBe(true);
  allow(embedded);
  await authorizeApplicationTestMode(embedded.id, "https://localhost:3000");
  const retired = new Promise<void>((resolve) => {
    const unsubscribe = useApplicationTestMode.subscribe((next) => {
      if (next.authorizing.has(desktop.id)) return;
      unsubscribe();
      resolve();
    });
  });
  permission.resolve({ status: 204 });
  await retired;
  expect(state()).toMatchObject({ applicationId: embedded.id, originURL: "https://localhost:3000", error: null });
  expect(service.request).toHaveBeenCalledTimes(3);
  expect(JSON.parse(storage.get(key()) ?? "")).toEqual({ applicationId: embedded.id, originURL: "https://localhost:3000" });
});

test.each([null, "10", [], { applicationId: "10/path", originURL: null }, { applicationId: "10", originURL: 12 }])(
  "malformed saved choices do not trigger requests or grants %#", (saved) => {
    storage.set(key(), JSON.stringify(saved));
    ready(ME.id, "malformed-choice");
    expect(service.request).not.toHaveBeenCalled();
    expect(state().applicationId).toBeNull();
    expect(isApplicationInTestMode(desktop.id)).toBe(false);
  });

test("unavailable optional persistence does not turn a confirmed authorization into a failure", async () => {
  const write = vi.spyOn(globalThis.localStorage, "setItem").mockImplementation(() => { throw new DOMException("Storage unavailable", "QuotaExceededError"); });
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    allow(desktop);
    expect(await authorizeApplicationTestMode(desktop.id)).toEqual(desktop);
    expect(isApplicationInTestMode(desktop.id)).toBe(true);
    expect(state().error).toBeNull();
    expect(warning).toHaveBeenCalledTimes(1);
  } finally {
    write.mockRestore();
    warning.mockRestore();
  }
});

test("logged-out and invalid-id attempts never request or grant test mode", async () => {
  expect(await authorizeApplicationTestMode("10/test-mode")).toBeNull();
  expect(service.request).not.toHaveBeenCalled();
  emit("LOGOUT", null);
  expect(await authorizeApplicationTestMode(desktop.id)).toBeNull();
  expect(service.request).not.toHaveBeenCalled();
  expect(isApplicationInTestMode(desktop.id)).toBe(false);
});
