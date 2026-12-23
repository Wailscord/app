import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { PurchasePreview, PurchaseResult, Storefront } from "@/views/gameProfile/commerce/data";
import type { OrbOrder } from "@/views/gameProfile/commerce/orbs";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

async function open(mode?: string, extra = "") {
  vi.resetModules();
  vi.stubGlobal("location", new URL(`?mock${mode ? `&testMode=${mode}` : ""}${extra}`, "http://localhost/"));
  const { request } = await import("../index");
  const { appCall } = await import("../app");
  const { mockState } = await import("../state");
  const { on } = await import("../emitter");
  const { GAME_COMMERCE_FIXTURE: ids, APPLICATION_TEST_MODE_FIXTURE: testIds } = await import("../fixtures/gameCommerce");
  appCall("Boot", []);
  const events: unknown[] = [];
  on("discord:dispatch", (event) => events.push(event));
  const state = mockState().gameCommerce;
  const get = (path: string) => request("GET", path, null, null);
  const post = (path: string, body: unknown) => request("POST", path, null, body);
  const gate = (id = ids.applicationId) => get(`/activities/${id}/test-mode`);
  const shop = `/partner-sdk/applications/${ids.applicationId}`;
  const purchase = `/store/skus/${ids.skuId}/purchase`;
  return { request, state, ids, testIds, get, post, gate, shop, purchase, events };
}

test.each(["on", "off"])("Game Shop chat preview (%s) shares published products in general and a friend's DM", async (mode) => {
  const { get, ids, shop, gate } = await open(undefined, `&gameShopEmbeds=${mode}`);
  const { appCall } = await import("../app");
  const { emit } = await import("@/stores/dispatcher");
  const { getUserExperimentBucket } = await import("@/stores/experiments");
  const { murmurhash3 } = await import("@/utils/murmurhash");
  emit("READY", appCall("Snapshot", []));
  expect(getUserExperimentBucket(murmurhash3("2026-09-multi-sku-embed-rendering"))).toBe(mode === "on" ? 1 : -1);
  const guildId = "716803198156800000";
  expect(get("/partner-sdk/storefront-config").body).toMatchObject({ storefronts: [{ application_id: ids.applicationId, guild_id: guildId }] });
  expect(get(`${shop}/application-storefront`).body).toMatchObject({ store_listings: [{ sku: { id: ids.skuId } }, { sku: { id: ids.bundleId } }] });
  const guildShop = `/partner-sdk/guilds/${guildId}/application-storefront`;
  expect(get(guildShop).body).toEqual(get(`${shop}/application-storefront`).body);
  expect(get(`${guildShop}/skus/${ids.skuId}`).body).toMatchObject({ store_listing: { sku: { id: ids.skuId, application_id: ids.applicationId } } });
  expect(get(`/partner-sdk/guilds/${ids.applicationId}/application-storefront/skus/${ids.skuId}`).status).toBe(404);
  expect(gate(ids.applicationId).status).toBe(404);
  const single = { type: 0, content: `https://discord.com/shop?tab=game-shops&applicationId=${ids.applicationId}&skuIds=${ids.skuId}` };
  for (const channelId of ["716804464836608105", "716805219811328108"]) {
    expect(get(`/channels/${channelId}/messages?limit=2`).body).toMatchObject([
      { type: 0, content: `https://discord.com/game-shop/${guildId}?skuIds=${ids.skuId}%2C${ids.bundleId}` },
      single,
    ]);
  }
  expect(get("/channels/1066145100595200001/messages?limit=1").body).toMatchObject([single]);
});

test("a temporary app entitlement prevents a duplicate payment only while active", async () => {
  const { state, request } = await open(undefined, "&appStore=timed");
  const [grant] = state.appEntitlements;
  const path = `/store/skus/${grant.sku_id}/purchase`;
  const body = { load_id: "after-expiry", gift: false, expected_amount: 399, expected_currency: "usd", apply_wallet_balance: true,
    expected_payment_legs: [{ payment_gateway: 10, amount: 399 }] };
  state.walletBalance = 500;
  vi.advanceTimersByTime(5_000);
  expect(request("POST", path, { gift: ["false"] }, body).status).toBe(400);
  expect(state.walletBalance).toBe(500);
  vi.advanceTimersByTime(5_000);
  expect(request("POST", path, { gift: ["false"] }, body).status).toBe(200);
  expect(state.walletBalance).toBe(101);
});

test("Test Mode fixtures are opt-in and leave the ordinary live storefront unchanged", async () => {
  const { state, get, gate, shop, purchase } = await open();
  expect(state.testMode).toBeUndefined();
  expect(gate().status).toBe(404);
  expect(get(`${shop}/storefronts/preview`).status).toBe(404);
  expect(get(`${shop}/application-storefront`).body).toEqual(state.storefront);
  expect(get(purchase).body).toMatchObject({ amount: 499, currency: "usd" });
});

test("the offline camp bundle adds a single library game for the purchaser, not the sender of a gift", async () => {
  const { get, post, ids } = await open();
  const source = (get("/users/@me/billing/payment-sources").body as { id: string; default?: boolean }[]).find((row) => row.default);
  const body = { expected_amount: 799, expected_currency: "usd", payment_source_id: source?.id };
  const path = `/store/skus/${ids.bundleId}/purchase`;
  expect(post(path, { ...body, gift: true, load_id: "gift" }).status).toBe(200);
  expect(get("/users/@me/library").body).toEqual([]);
  const receipt = post(path, { ...body, gift: false, load_id: "purchase" });
  expect(receipt.body).toMatchObject({ library_applications: [{ application: { id: ids.gameId }, branch_id: ids.gameId }] });
  expect(post(path, { ...body, gift: false, load_id: "purchase" })).toEqual(receipt);
  expect(get("/users/@me/library").body).toEqual((receipt.body as PurchaseResult).library_applications);
});

test("an offline directory test needs approval, excludes payment sources and leaves the ordinary item available", async () => {
  const { get, post, gate, state } = await open("directory");
  const { pixelStore } = await import("../fixtures/channelActivity");
  const path = `/store/skus/${pixelStore.item}/purchase`;
  const preview = `${path}?gift=false&test_mode=true`;
  const body = { test_mode: true, gift: false, load_id: "test", expected_amount: 399, expected_currency: "usd" };
  expect(get(preview).status).toBe(403);
  expect(post(path, body).status).toBe(403);
  expect(gate(pixelStore.id).status).toBe(204);
  expect(get(preview).body).toMatchObject({ amount: 399 });
  const source = (get("/users/@me/billing/payment-sources").body as { id: string; default?: boolean }[]).find((row) => row.default);
  expect(post(path, { ...body, payment_source_id: source?.id }).status).toBe(403);
  expect(post(path, body).body).toMatchObject({ entitlements: [{ type: 4, sku_id: pixelStore.item }] });
  expect(post(path, { gift: false, load_id: "live", expected_amount: 399, expected_currency: "usd", payment_source_id: source?.id }).body)
    .toMatchObject({ entitlements: [{ type: 1, sku_id: pixelStore.item }] });
  expect(state.purchases.size).toBe(2);
});

test("developer membership and public SDK metadata cannot grant sandbox access", async () => {
  const { get, ids, shop, request } = await open("allowed");
  expect(get("/applications?with_team_applications=true").body).toEqual([{ id: ids.applicationId }]);
  expect(request("GET", "/applications/public", { application_ids: [ids.applicationId] }, null).body).toMatchObject([
    { id: ids.applicationId, parent_id: ids.parentId, linked_games: [{ id: ids.gameId }] },
  ]);
  expect(get(`${shop}/storefronts/preview`).status).toBe(403);
  const denied = await open("denied");
  expect(denied.get("/applications?with_team_applications=true").body).toEqual([]);
});

test("only the permitted known app receives the 204 gate and real-shaped branches", async () => {
  const { state, ids, testIds, get, gate } = await open("allowed");
  expect(gate(ids.gameId).status).toBe(403);
  expect(gate(testIds.embeddedApplicationId).status).toBe(403);
  expect(gate("123456789012345678").status).toBe(403);
  expect(gate()).toEqual({ status: 204, body: null });
  expect(get(`/applications/${ids.applicationId}/public`).body).toMatchObject({ id: ids.applicationId, embedded_surfaces: [], primary_sku_id: ids.skuId });
  expect(get(`/applications/${ids.applicationId}/branches`).body).toEqual([
    { id: ids.applicationId, name: "master", created_at: "2025-07-12T12:00:00.000Z", primary_sku_id: ids.skuId },
    { id: testIds.betaBranchId, name: "Lantern workshop beta", created_at: "2025-07-13T12:00:00.000Z", primary_sku_id: ids.bundleId },
  ]);
  expect(state.testMode?.requests).toContainEqual({ method: "GET", path: `/activities/${ids.applicationId}/test-mode`, query: {}, body: {} });
});

test("denied and signed-out fixtures never grant sandbox access", async () => {
  const denied = await open("denied");
  expect(denied.gate().status).toBe(403);
  expect(denied.get(`${denied.shop}/storefronts/preview`).status).toBe(403);
  expect(denied.get(`${denied.purchase}?test_mode=true`).status).toBe(403);
  expect(denied.post(denied.purchase, { test_mode: true }).status).toBe(403);
  expect(denied.state.testMode?.authorized).toBe(false);
  const signedOut = await open("allowed", "&stage=login");
  expect(signedOut.gate().status).toBe(403);
});

test("the existing embedded activity uses embedded_surfaces, not application flags", async () => {
  const { ids, testIds, gate, get, request, state } = await open("embedded");
  expect(get("/applications-with-assets").body).toEqual([]);
  expect(request("GET", "/applications-with-assets", { with_team_applications: ["true"] }, null).body).toMatchObject([
    { id: testIds.embeddedApplicationId, embedded_surfaces: [0] },
  ]);
  expect(state.testMode?.authorized).toBe(false);
  expect(gate().status).toBe(403);
  expect(gate(testIds.embeddedApplicationId)).toEqual({ status: 204, body: null });
  expect(get(`/applications/${testIds.embeddedApplicationId}/public`).body).toMatchObject({
    id: testIds.embeddedApplicationId, name: "Orbit Ranch", flags: 0, embedded_surfaces: [0],
    embedded_activity_config: { supported_platforms: ["web"] },
  });
  expect(get(`/applications/${testIds.embeddedApplicationId}/branches`).body).toEqual([]);
  expect(get(`/applications/${ids.applicationId}/public`).body).toMatchObject({ embedded_surfaces: [] });
});

test("a successful authorization can return the explicit branch service failure", async () => {
  const { gate, get, ids } = await open("branches-error");
  expect(gate().status).toBe(204);
  expect(get(`/applications/${ids.applicationId}/branches`)).toMatchObject({ status: 503, body: { message: "Offline branches are temporarily unavailable." } });
});

test("native preview entries distinguish live, unpublished draft and scheduled storefronts", async () => {
  const { state, gate, get, shop, ids, testIds } = await open("allowed");
  const preview = `${shop}/storefront/${testIds.draftStorefrontId}/preview`;
  expect(get(`${preview}?test_mode=true`).status).toBe(403);
  gate();
  expect(get(preview).status).toBe(400);
  expect(get(`${shop}/storefronts/preview`).body).toEqual([
    { id: ids.storefrontId, title: "Moonvale offline shop", published_at: "2025-07-12T12:00:00.000Z", logo_asset_id: null, light_theme_logo_asset_id: null },
    { id: testIds.draftStorefrontId, title: "Moonvale lantern workshop (offline draft)", published_at: null, logo_asset_id: null, light_theme_logo_asset_id: null },
    { id: testIds.scheduledStorefrontId, title: "Moonvale winter camp (offline scheduled)", published_at: "2099-12-24T12:00:00.000Z", logo_asset_id: null, light_theme_logo_asset_id: null },
  ]);
  const draft = get(`${preview}?test_mode=true`).body as Storefront;
  expect(draft).toMatchObject({ id: testIds.draftStorefrontId, application_id: ids.applicationId, pages: [{ title: "Draft workshop", sku_ids: [ids.skuId, ids.bundleId] }] });
  expect(draft.assets).toEqual(state.storefront.assets);
  expect(draft.store_listings?.[0]).toMatchObject({ published: false, sku: { id: ids.skuId, application_id: ids.applicationId }, description: "Unpublished offline preview. Test purchases do not charge a payment method." });
  expect(draft.store_listings?.[0]?.id).not.toBe(state.listings[0].id);
  expect(get(`${shop}/storefront/${testIds.scheduledStorefrontId}/preview?test_mode=true`).body).toMatchObject({ published_at: "2099-12-24T12:00:00.000Z" });
  expect(get(`${shop}/storefront/123456789012345678/preview?test_mode=true`).status).toBe(404);
  expect(get(`${shop}/application-storefront`).body).toMatchObject({ id: ids.storefrontId });
  expect(state.testMode?.requests).toContainEqual({ method: "GET", path: preview, query: { test_mode: ["true"] }, body: {} });
});

test("sandbox purchases require and record query/body markers without debiting or dispatching", async () => {
  const { state, gate, get, post, purchase, ids, events } = await open("allowed");
  gate();
  const wallet = state.walletBalance;
  expect(get(purchase).status).toBe(400);
  expect(get(`${purchase}?test_mode=false`).status).toBe(400);
  const quote = get(`${purchase}?test_mode=true&apply_wallet_balance=true`).body as PurchasePreview;
  expect(quote).toMatchObject({ amount: 499, currency: "usd", payment_legs: [{ payment_gateway: 10, amount: wallet }, { payment_gateway: 1, amount: 499 - wallet }] });
  const body = { load_id: "sandbox-purchase", expected_amount: 499, expected_currency: "usd", apply_wallet_balance: true, expected_payment_legs: quote.payment_legs };
  expect(post(purchase, body).status).toBe(400);
  expect(post(`${purchase}?test_mode=true`, body).status).toBe(400);
  const result = post(purchase, { ...body, test_mode: true });
  expect(result.status).toBe(200);
  expect(result.body).toMatchObject({ entitlements: [{ sku_id: ids.skuId, application_id: ids.applicationId, type: 4, ends_at: null }] });
  expect(post(purchase, { ...body, test_mode: true })).toEqual(result);
  const receipt = result.body as PurchaseResult;
  expect(get(`/users/@me/applications/${ids.applicationId}/entitlements`).body).toEqual(receipt.entitlements);
  expect(state.walletBalance).toBe(wallet);
  vi.runOnlyPendingTimers();
  expect(events).toEqual([]);
  expect(state.testMode?.requests).toContainEqual({ method: "POST", path: purchase, query: {}, body: { ...body, test_mode: true } });
});

test("sandbox billing orders require application_facet.test_mode and settle canonical entitlements without spending Orbs", async () => {
  const { state, gate, get, post, ids, events } = await open("allowed");
  gate();
  state.orbs.balance = 0;
  const redeemed = state.orbs.totalRedeemed;
  const body = { order_line_items: [{ sku_id: ids.skuId, quantity: 1, purchase_type: 1 }], billing_facet: { payment_gateway: 8 } };
  expect(post("/billing/orders", body).status).toBe(400);
  expect(post("/billing/orders", { ...body, test_mode: true }).status).toBe(400);
  const result = post("/billing/orders", { ...body, application_facet: { test_mode: true } });
  expect(result.status).toBe(200);
  const order = result.body as OrbOrder;
  expect(order).toMatchObject({ status: 1, unsatisfied_constraints: [], billing_facet: { invoice_preview: { total: 1200, currency: "discord_orb" } } });
  const signed = post(`/billing/orders/${order.id}/sign`, { expected_revision: order.revision });
  expect(signed.body).toMatchObject({ id: order.id, status: 2 });
  expect(post(`/billing/orders/${order.id}/sign`, { expected_revision: order.revision })).toEqual(signed);
  expect(get(`/billing/orders/${order.id}/entitlements`).body).toMatchObject([{ sku_id: ids.skuId, application_id: ids.applicationId, type: 4 }]);
  expect(state.orbs.balance).toBe(0);
  expect(state.orbs.totalRedeemed).toBe(redeemed);
  vi.runOnlyPendingTimers();
  expect(events).toEqual([]);
  expect(state.testMode?.requests).toContainEqual({ method: "POST", path: "/billing/orders", query: {}, body: { ...body, application_facet: { test_mode: true } } });
});
