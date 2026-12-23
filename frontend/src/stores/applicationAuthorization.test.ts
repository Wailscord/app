import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { emit } from "./dispatcher";
import { fetchAuthorizations, fetchLatestAuthorization, revokeAuthorization } from "./actions/connections";
import { applicationAuthorization, hasApplicationGrant, loadApplicationAuthorization } from "./applicationAuthorization";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, isMock: false, proxied: (url: string) => url }));
const grant = { id: "900", application: { id: "200", name: "Parent application" }, scopes: ["identify"] };
function deferredGrant() {
  type Result = { status: number; body: typeof grant[] };
  let resolve!: (value: Result) => void;
  const promise = new Promise<Result>((done) => { resolve = done; });
  return { promise, resolve };
}
beforeEach(() => {
  emit("READY", buildSnapshot(createState()));
  service.request.mockReset().mockImplementation(async (method: string, path: string) => {
    if (method === "GET" && path === "/applications/public") return { status: 200, body: [{ id: "100", name: "Game", parent_id: "200" }] };
    if (method === "GET" && path === "/oauth2/tokens") return { status: 200, body: [grant] };
    if (method === "DELETE" && path === "/oauth2/tokens/900") return { status: 204, body: null };
    throw new Error("Unexpected fake authorization request");
  });
});
afterEach(() => emit("LOGOUT", {}));

test("linked status comes from the actual parent authorization, never the game's app association", async () => {
  expect(applicationAuthorization("100")).toEqual({ fetched: false, hasAlreadyLinked: false });
  await loadApplicationAuthorization("100");
  expect(applicationAuthorization("100")).toEqual({ fetched: true, hasAlreadyLinked: true });
  expect(service.request.mock.calls.find(([, path]) => path === "/oauth2/tokens")?.[2]).toEqual({ application_ids: ["200"] });
  emit("OAUTH2_TOKEN_CREATE", { ...grant, id: "901" });
  emit("OAUTH2_TOKEN_DELETE", { id: "900", applicationId: "200" });
  expect(applicationAuthorization("100").hasAlreadyLinked).toBe(true);
  emit("OAUTH2_TOKEN_DELETE", { id: "901", application_id: "200" });
  expect(applicationAuthorization("100").hasAlreadyLinked).toBe(false);
});

test("full settings fetch is reused and revocation immediately changes the linked disclaimer", async () => {
  const [authorization] = await fetchAuthorizations();
  await loadApplicationAuthorization("100");
  expect(service.request.mock.calls.filter(([, path]) => path === "/oauth2/tokens")).toHaveLength(1);
  expect(applicationAuthorization("100").hasAlreadyLinked).toBe(true);
  await revokeAuthorization(authorization);
  expect(applicationAuthorization("100")).toEqual({ fetched: true, hasAlreadyLinked: false });
});

test("an unrelated grant cannot authorize a game and failed fetches never fabricate a link", async () => {
  service.request.mockImplementation(async (_method: string, path: string) => ({ status: 200, body: path === "/applications/public"
    ? [{ id: "100", name: "Game", parent_id: "200" }] : [{ ...grant, application: { id: "300", name: "Other app" } }] }));
  await loadApplicationAuthorization("100");
  expect(applicationAuthorization("100")).toEqual({ fetched: true, hasAlreadyLinked: false });
  emit("READY", buildSnapshot(createState()));
  service.request.mockRejectedValue(new Error("Offline"));
  await loadApplicationAuthorization("100");
  expect(applicationAuthorization("100")).toEqual({ fetched: false, hasAlreadyLinked: false });
});

test("a game record links through its official application's parent instead of the game ID", async () => {
  service.request.mockImplementation(async (_method: string, path: string, query?: Record<string, string[]>) => {
    if (path === "/applications/public") {
      const id = query?.application_ids?.[0];
      return { status: 200, body: id === "100"
        ? [{ id: "100", name: "Game record", type: 5, linked_games: [{ id: "150", type: 2 }, { id: "175", type: 1 }] }]
        : [{ id: "150", name: "Official application", parent_id: "200" }] };
    }
    return { status: 200, body: [grant] };
  });
  await loadApplicationAuthorization("100");
  expect(applicationAuthorization("100")).toEqual({ fetched: true, hasAlreadyLinked: true });
  expect(service.request.mock.calls.filter(([, path]) => path === "/oauth2/tokens").map((call) => call[2])).toEqual([{ application_ids: ["200"] }]);
});

test("a failed grant read stays unsettled and can be retried without fabricating a link", async () => {
  service.request.mockImplementation(async (_method: string, path: string) => {
    if (path === "/applications/public") return { status: 200, body: [{ id: "100", name: "Game", parent_id: "200" }] };
    throw new Error("Offline");
  });
  await loadApplicationAuthorization("100");
  expect(applicationAuthorization("100")).toEqual({ fetched: false, hasAlreadyLinked: false });
  service.request.mockResolvedValue({ status: 200, body: [grant] });
  await loadApplicationAuthorization("100");
  expect(applicationAuthorization("100")).toEqual({ fetched: true, hasAlreadyLinked: true });
});

test("an in-flight grant list cannot restore a revoked personal app or remove a new grant", async () => {
  await fetchAuthorizations();
  service.request.mockImplementationOnce(async () => {
    emit("OAUTH2_TOKEN_DELETE", { id: grant.id, application_id: grant.application.id });
    emit("OAUTH2_TOKEN_CREATE", { ...grant, application: { id: "300", name: "Other" } });
    return { status: 200, body: [grant] };
  });
  await expect(fetchAuthorizations()).rejects.toMatchObject({ name: "AbortError" });
  expect(hasApplicationGrant("200")).toBe(false);
  expect(hasApplicationGrant("300")).toBe(true);
});

test.each([true, false])("a newer absence takes precedence over a delayed grant (full: %s)", async (full) => {
  const slow = deferredGrant();
  service.request.mockReturnValueOnce(slow.promise).mockResolvedValueOnce({ status: 200, body: [] });
  const pending = fetchLatestAuthorization("200");
  await fetchAuthorizations(full ? undefined : ["200"]);
  slow.resolve({ status: 200, body: [grant] });
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(hasApplicationGrant("200")).toBe(false);
});

test("disjoint lookups survive one another and a failed refresh cannot supersede a successful read", async () => {
  const slow = deferredGrant();
  service.request.mockReturnValueOnce(slow.promise).mockResolvedValueOnce({ status: 200, body: [] }).mockRejectedValueOnce(new Error("Offline"));
  const pending = fetchLatestAuthorization("200");
  await fetchAuthorizations(["300"]);
  await expect(fetchAuthorizations()).rejects.toThrow("Offline");
  slow.resolve({ status: 200, body: [grant] });
  expect((await pending)?.id).toBe(grant.id);
  expect(hasApplicationGrant("200", grant.id)).toBe(true);
});

test("automatic launches require a fresh grant even when the settings list is loading", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: [grant] }).mockResolvedValueOnce({ status: 200, body: [] });
  const [settings, automatic] = await Promise.all([fetchAuthorizations(), fetchLatestAuthorization("200")]);
  expect(settings[0].id).toBe(grant.id);
  expect(automatic).toBeNull();
  expect(hasApplicationGrant("200")).toBe(false);
  expect(service.request.mock.calls.at(-1)?.[2]).toEqual({ application_ids: ["200"] });
});

test("replacement login detaches a pending settings request and cancels its waiting launch", async () => {
  const slow = deferredGrant();
  service.request.mockReturnValueOnce(slow.promise).mockResolvedValueOnce({ status: 200, body: [] });
  const old = fetchAuthorizations();
  const automatic = fetchLatestAuthorization("200");
  emit("READY", buildSnapshot(createState()));
  expect(await fetchAuthorizations()).toEqual([]);
  slow.resolve({ status: 200, body: [grant] });
  await expect(old).rejects.toMatchObject({ name: "AbortError" });
  await expect(automatic).rejects.toMatchObject({ name: "AbortError" });
  expect(service.request).toHaveBeenCalledTimes(2);
  expect(hasApplicationGrant("200")).toBe(false);
});

test("a targeted read cannot publish a different application's authorization", async () => {
  expect(await fetchAuthorizations(["300"])).toEqual([]);
  expect(hasApplicationGrant("200")).toBe(false);
  expect(hasApplicationGrant("300")).toBe(false);
});

test("a replaced READY session cannot publish its authorization result", async () => {
  service.request.mockImplementation(async (_method: string, path: string) => {
    if (path === "/applications/public") return { status: 200, body: [{ id: "100", name: "Game", parent_id: "200" }] };
    emit("READY", buildSnapshot(createState()));
    return { status: 200, body: [grant] };
  });
  await loadApplicationAuthorization("100");
  expect(applicationAuthorization("100")).toEqual({ fetched: false, hasAlreadyLinked: false });
  service.request.mockImplementation(async (_method: string, path: string) => ({ status: 200, body: path === "/applications/public"
    ? [{ id: "100", name: "Game", parent_id: "200" }] : [] }));
  await loadApplicationAuthorization("100");
  expect(applicationAuthorization("100")).toEqual({ fetched: true, hasAlreadyLinked: false });
});
