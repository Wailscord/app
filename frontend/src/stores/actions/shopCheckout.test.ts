import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { applyShopProduct, canApplyShopProduct, claimShopProduct, fetchOwnedCollectibles, fetchShop, type ShopProduct } from "./shop";
import { createState, type MockState } from "@/platform/mock/state";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { shopRoutes } from "@/platform/mock/rest/shop";
import { peopleRoutes } from "@/platform/mock/rest/people";
import type { Req } from "@/platform/mock/rest/core";
import { ME } from "@/platform/mock/fixtures/users";
import { emit } from "@/stores/dispatcher";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, isMock: false, proxied: (url: string) => url }));
const original = { decoration: structuredClone(ME.avatar_decoration_data), collectibles: structuredClone(ME.collectibles), premium: ME.premium_type };
let state: MockState;
const routes = [...shopRoutes, ...peopleRoutes];
function respond(method: string, path: string, query: Record<string, string[]> | undefined, body: Record<string, unknown> | undefined) {
  for (const route of routes) {
    if (route.method !== method) continue;
    const match = route.pattern.exec(path);
    if (!match) continue;
    const req: Req = { method, path, params: match.slice(1), query: query ?? {}, body: body ?? {} };
    if (route.matches && !route.matches(req, state)) continue;
    return route.handler(req, state);
  }
  throw new Error(`Unexpected shop request ${method} ${path}`);
}
beforeEach(() => {
  state = createState();
  emit("READY", buildSnapshot(state));
  service.request.mockReset().mockImplementation(respond);
  service.requestWithOptions.mockReset().mockImplementation((method, path, query, body) => service.request(method, path, query, body));
});
afterEach(() => {
  ME.avatar_decoration_data = original.decoration; ME.collectibles = original.collectibles; ME.premium_type = original.premium;
  emit("LOGOUT", {});
});
async function product(type: number) {
  const { categories } = await fetchShop("catalog");
  const found = categories.flatMap((category) => category.products.flatMap((product) => product.variants ?? [product])).find((product) => product.type === type && !product.premium_type);
  if (!found) throw new Error("Missing offline collectible fixture");
  return found;
}
function own(product: ShopProduct) {
  state.shop.purchases.set(product.sku_id, { ...product, purchased_at: new Date().toISOString(), expires_at: null, purchase_type: 1 });
}

test("applying a purchased effect preserves a different owned profile slot", async () => {
  const effect = await product(1);
  own(effect);
  const frame: ShopProduct = { sku_id: "999", name: "Offline frame", type: 3, items: [{ type: 3, sku_id: "999" }] };
  own(frame); state.shop.profileCollectibles = [{ type: 3, sku_id: frame.sku_id }];
  await applyShopProduct(effect.sku_id);
  expect(state.shop.profileCollectibles).toEqual([{ type: 3, sku_id: frame.sku_id }, { type: 1, sku_id: effect.sku_id }]);
});
test("an item removed from the collection cannot be applied", async () => {
  const effect = await product(1);
  await expect(applyShopProduct(effect.sku_id)).rejects.toThrow("no longer own");
  expect(state.shop.profileCollectibles).toEqual([]);
});
test("a bundle with competing slots requires individual profile selections", () => {
  expect(canApplyShopProduct({ sku_id: "900", name: "Offline choices", type: 1000, items: [{ type: 0, sku_id: "901" }, { type: 0, sku_id: "902" }] })).toBe(false);
});
test("concurrent apply clicks save a single authoritative profile update", async () => {
  const effect = await product(1); own(effect);
  let writes = 0;
  service.request.mockImplementation((method, path, query, body) => { if (method === "PATCH") writes++; return respond(method, path, query, body); });
  const first = applyShopProduct(effect.sku_id), second = applyShopProduct(effect.sku_id);
  expect(second).toBe(first); await first;
  expect(writes).toBe(1);
  expect(state.shop.profileCollectibles).toEqual([{ type: 1, sku_id: effect.sku_id }]);
});
test("a READY replacement while reading profile selections prevents the apply write", async () => {
  const effect = await product(1); own(effect);
  let release: (() => void) | undefined, notify: (() => void) | undefined;
  const started = new Promise<void>((resolve) => { notify = resolve; });
  service.request.mockImplementation((method, path, query, body) => {
    const response = respond(method, path, query, body);
    if (method === "GET" && path.endsWith("/profile")) return new Promise((resolve) => { release = () => resolve(response); notify?.(); });
    return response;
  });
  const pending = applyShopProduct(effect.sku_id);
  await started;
  if (!release) throw new Error("Profile response was not held");
  emit("READY", buildSnapshot(createState())); release();
  await expect(pending).rejects.toThrow();
  expect(state.shop.profileCollectibles).toEqual([]);
});
test("a successful HTTP response without the selected decoration is not reported as applied", async () => {
  const decoration = await product(0); own(decoration);
  service.request.mockImplementation((method, path, query, body) => method === "PATCH" ? { status: 200, body: { id: ME.id } } : respond(method, path, query, body));
  await expect(applyShopProduct(decoration.sku_id)).rejects.toThrow("not confirmed");
  expect(ME.avatar_decoration_data).toEqual(original.decoration);
});
test("Nitro claims become owned only through the purchases resource", async () => {
  ME.premium_type = 2; emit("READY", buildSnapshot(state));
  const { categories } = await fetchShop("catalog");
  const reward = categories.flatMap((category) => category.products).find((product) => product.premium_type === 2);
  if (!reward) throw new Error("Missing offline Nitro collectible");
  await claimShopProduct(reward.sku_id);
  expect((await fetchOwnedCollectibles()).has(reward.sku_id)).toBe(true);
});

test("a gift with a recipient names that person and the note in its one purchase request", async () => {
  const { GamePurchaseTransaction, prepareGameCheckout } = await import("@/views/gameProfile/commerce/data");
  const { request } = await import("@/platform/mock");
  service.request.mockImplementation(request);
  const item = await product(1);
  const checkout = await prepareGameCheckout("1096190356233670716", item.sku_id, true, "collectibles");
  checkout.delivery = { recipientId: "42", message: "Enjoy" };
  checkout.sourceId ??= checkout.sources[0].id;
  await new GamePurchaseTransaction(checkout).submit(true).catch(() => undefined);
  const purchases = [...service.request.mock.calls, ...service.requestWithOptions.mock.calls].filter(([method, path]) => method === "POST" && path === `/store/skus/${item.sku_id}/purchase`);
  expect(purchases[0]?.[3]).toMatchObject({ gift: true, gift_info_options: { recipient_id: "42", custom_message: "Enjoy" } });
});
