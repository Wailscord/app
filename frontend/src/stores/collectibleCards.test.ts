import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { COLLECTIBLES_APPLICATION_ID } from "./actions/shop";
import { loadCardOwnership, useCollectibleCards, watchCollectible } from "./collectibleCards";
import { emit } from "./dispatcher";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));
const visible = () => true;
const ids = Array.from({ length: 60 }, (_, i) => String(i + 100));
const application_id = COLLECTIBLES_APPLICATION_ID;
const products = ids.map((id) => ({ application_id, name: `Item ${id}`, tenant_metadata: { collectibles: { primary_collection_id: "11" } },
  skus: [{ id, name: `Product ${id}`, tenant_metadata: { collectibles: { type: 0, item: { type: 0 } } } }] }));
const entries = () => useCollectibleCards.getState().entries;
const batches = () => service.request.mock.calls.filter(([, path]) => path === "/storefront/products/skus").map(([, , query]) => query.sku_ids);
let now = 0;
beforeEach(() => {
  now += 86_400_000;
  vi.useFakeTimers({ now });
  emit("READY", { user: { id: "1" }, guilds: [], session_id: "s", auth_session_id_hash: "account" });
  service.request.mockReset().mockImplementation(async (_method: string, path: string) => {
    if (path === "/storefront/products/skus") return { status: 200, body: { products } };
    if (path === "/storefront/collections") return { status: 200, body: { collections: [{ id: "11", name: "Moon", application_id, products }] } };
    if (path === "/users/@me/collectibles-purchases") return { status: 200, body: [{ sku_id: "100" }] };
    throw new Error(`Unexpected request ${path}`);
  });
});
afterEach(() => { emit("LOGOUT", null); vi.useRealTimers(); });

test("coalesces for 300 ms, admits ten SKUs initially, refills by one every two seconds and bounds the queue", async () => {
  for (const id of ids) watchCollectible(id, visible);
  watchCollectible(ids[0], visible);
  await vi.advanceTimersByTimeAsync(299);
  expect(service.request).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(batches()).toEqual([ids.slice(0, 10)]);
  expect(entries().get(ids[0])?.selection?.product.name).toBe("Item 100");
  await vi.advanceTimersByTimeAsync(1999);
  expect(batches()).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(batches()[1]).toEqual([ids[10]]);
  await vi.advanceTimersByTimeAsync(90_000);
  expect(batches().flat()).toEqual(ids.slice(0, 50));
});

test("dropping the last visible reference cancels queued work and a successful result is reusable for twelve hours", async () => {
  let shown = true;
  const one = watchCollectible("100", visible);
  watchCollectible("100", visible);
  one?.();
  watchCollectible("101", visible)?.();
  watchCollectible("102", () => shown);
  shown = false;
  watchCollectible("0001", visible);
  await vi.advanceTimersByTimeAsync(300);
  expect(batches()).toEqual([["100"]]);
  await vi.advanceTimersByTimeAsync(12 * 3600_000 - 1);
  watchCollectible("100", visible);
  await vi.advanceTimersByTimeAsync(300);
  expect(batches()).toHaveLength(1);
  watchCollectible("100", visible);
  await vi.advanceTimersByTimeAsync(300);
  expect(batches()).toHaveLength(2);
});

test("missing products cool down for ten minutes and never request an arbitrary collection", async () => {
  watchCollectible("999", visible);
  await vi.advanceTimersByTimeAsync(300);
  expect(entries().get("999")?.selection).toBeUndefined();
  await vi.advanceTimersByTimeAsync(600_000 - 1);
  watchCollectible("999", visible);
  await vi.advanceTimersByTimeAsync(300);
  expect(service.request).toHaveBeenCalledOnce();
  watchCollectible("999", visible);
  await vi.advanceTimersByTimeAsync(300);
  expect(batches()).toHaveLength(2);
});

test.each(["hidden", "login", "logout"])("does not resolve a second request or update the cache after %s", async (reason) => {
  let shown = true;
  service.request.mockImplementationOnce(async () => {
    if (reason === "hidden") shown = false;
    if (reason === "login") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
    if (reason === "logout") emit("LOGOUT", null);
    return { status: 200, body: { products } };
  });
  watchCollectible("100", () => shown);
  await vi.advanceTimersByTimeAsync(300);
  expect(service.request).toHaveBeenCalledOnce();
  expect(entries().size).toBe(0);
});

test("several visible cards use one ownership read and a newer entitlement change wins", async () => {
  let finish: (value: unknown) => void = () => { throw new Error("Ownership not requested"); };
  service.request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const first = loadCardOwnership();
  void loadCardOwnership();
  expect(service.request).toHaveBeenCalledOnce();
  emit("ENTITLEMENT_CREATE", { application_id, id: "55", sku_id: "100", user_id: "1" });
  await loadCardOwnership();
  finish({ status: 200, body: [] });
  await first;
  expect(useCollectibleCards.getState().owned).toEqual(new Set(["100"]));
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "other" });
  expect(useCollectibleCards.getState().owned).toBeUndefined();
});
