import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import { emit } from "@/stores/dispatcher";
import { fetchCheckoutSKU, commerceAccount, readStorefront, readStorefrontPricing, storefrontPrice, type StoreListing, type Storefront } from "./data";
import { useOrbStore } from "@/stores/orbs";
import { gameOrbOffer, orbGate } from "./offers";
import { productMedia } from "./productMedia";
import { checkGameEligibility, gameEligibility } from "./eligibility";
import { authorizeApplicationTestMode, resetApplicationTestMode } from "@/stores/testMode";
import { assertOrbOffer, loadCommerceConfig, loadCommerceListing, loadProductPricing, productPricing, loadStorefront, loadStorefrontEntries, refreshCommerceEntitlements, selectStorefrontPreview, useCommerceStore } from "./store";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
const app = "1400000000000081000", other = "1400000000000081001", skuId = "1400000000000081010";
const live = "1400000000000081020", draft = "1400000000000081021", scheduled = "1400000000000081022";
const listing = (name: string, published: boolean) => ({ id: published ? "1400000000000081040" : "1400000000000081041", published, sku: { id: skuId, application_id: app, name, flags: 4 } });
const storefront = (id: string, name: string, published = true) => ({ id, application_id: app, title: name, pages: [{ sku_ids: [skuId] }], assets: [], store_listings: [listing(name, published)] });
const entries = [{ id: live, title: "Live", published_at: "2026-01-01T00:00:00Z" }, { id: draft, title: "Draft", published_at: null }, { id: scheduled, title: "Scheduled", published_at: "2099-01-01T00:00:00Z" }];
const ready = (account = ME.id) => emit("READY", { user: { ...ME, id: account }, guilds: [], session_id: `catalog-${account}`, auth_session_id_hash: `catalog-${account}` });
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("Deferred promise was not initialized"); };
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
const state = useCommerceStore.getState;
async function authorizeCatalog(applicationId: string): Promise<void> {
  const application = await authorizeApplicationTestMode(applicationId);
  expect(application?.id).toBe(applicationId);
}
beforeEach(() => {
  emit("LOGOUT", null);
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
  service.request.mockReset().mockImplementation(async (_method: string, path: string) => {
    if (/\/activities\/\d+\/test-mode$/.test(path)) return { status: 204 };
    if (path === `/applications/${app}/public`) return { status: 200, body: { id: app, name: "Catalog", embedded_surfaces: [] } };
    if (path === `/applications/${other}/public`) return { status: 200, body: { id: other, name: "Other", embedded_surfaces: [] } };
    if (path.endsWith("/entitlements")) return { status: 200, body: [{ id: "1400000000000082000", application_id: app, sku_id: skuId, user_id: ME.id }] };
    if (path.endsWith("/application-storefront")) return { status: 200, body: storefront(live, "Live") };
    if (path.endsWith("/storefronts/preview")) return { status: 200, body: entries };
    if (path.endsWith(`/storefront/${draft}/preview`)) return { status: 200, body: storefront(draft, "Draft", false) };
    if (path.endsWith(`/storefront/${scheduled}/preview`)) return { status: 200, body: storefront(scheduled, "Scheduled", false) };
    if (path.endsWith(`/storefront/skus/${skuId}`)) return { status: 200, body: { store_listing: listing("Draft", false) } };
    throw new Error(`Unexpected request ${path}`);
  });
  ready();
});
afterEach(() => { emit("LOGOUT", null); vi.unstubAllGlobals(); });

const grant = { id: "1400000000000082000", application_id: app, sku_id: skuId, user_id: ME.id, type: 1 };

function assignedPrices() {
  return {
    sku_price_map: { [skuId]: { pricing_result_id: "regular", offer_result_ids: ["gift", "discount", "redemption"] } },
    pricing_result_id_map: { regular: { 0: { user_price: [{ currency: "discord_orb", amount: 1200 }, { currency: "eur", amount: 449 }] },
      1: { user_price: [{ currency: "usd", amount: 599 }] } } },
    offer_result_id_map: {
      gift: { type: 1, promotion_id: "gift", reward_status: 1, purchase_types: [1] },
      discount: { type: 3, promotion_id: "discount", reward_status: 1, purchase_types: [0] },
      redemption: { type: 1, promotion_id: "nitro", reward_status: 1, purchase_types: [0] },
    },
  };
}

test("only a self-purchase redemption offer and the assigned Orbs price can open a review", () => {
  const shop = storefront(live, "Live"), sku = shop.store_listings[0].sku;
  const prices = assignedPrices();
  expect(storefrontPrice(prices, sku)).toEqual({ currency: "eur", amount: 449 });
  expect(storefrontPrice(prices, sku, true)).toEqual({ currency: "usd", amount: 599 });
  const earned = gameOrbOffer(shop, sku, readStorefrontPricing(prices));
  expect(orbGate(earned, null)).toBe("earn");
  expect(orbGate(earned, 1199)).toBe("earn");
  expect(orbGate(earned, 1200)).toBe("redeem");
  expect(orbGate(earned, 1201)).toBe("redeem");
  expect(gameOrbOffer(shop, { ...sku, application_id: other }, prices)).toBeUndefined();
  for (const status of [2, 3, 4]) {
    prices.offer_result_id_map.redemption.reward_status = status;
    expect(orbGate(gameOrbOffer(shop, sku, prices), 1200)).toBe("needsNitro");
  }
  prices.sku_price_map[skuId].offer_result_ids = ["gift", "discount", "missing"];
  expect(orbGate(gameOrbOffer(shop, sku, prices), 9999)).toBe("hidden");
  prices.sku_price_map[skuId].offer_result_ids = ["redemption"];
  prices.pricing_result_id_map.regular[0].user_price.shift();
  expect(gameOrbOffer(shop, sku, prices)).toBeUndefined();
  expect(storefrontPrice(undefined, { ...sku, price: { currency: "discord_orb", amount: 10 } })).toBeUndefined();
});

test("malformed offer bindings cannot enable a redemption, and promotions expire exactly at their deadline", () => {
  const pricing = assignedPrices();
  const shop = { ...storefront(live, "Live"), storefront_pricing: pricing, promotions: { nitro: { id: "nitro", ends_at: new Date(5000).toISOString() } } };
  const sku = shop.store_listings[0].sku;
  expect(gameOrbOffer(shop, sku, pricing, 4999)?.amount).toBe(1200);
  expect(gameOrbOffer(shop, sku, pricing, 5000)).toBeUndefined();
  expect(() => readStorefrontPricing({ ...pricing, offer_result_id_map: { bad: { ...pricing.offer_result_id_map.redemption, purchase_types: "0" } } })).toThrow("incomplete");
  expect(() => readStorefrontPricing({ ...pricing, sku_price_map: { [skuId]: { pricing_result_id: "regular", offer_result_ids: [0] } } })).toThrow("incomplete");
  pricing.pricing_result_id_map.regular[0].user_price[0].amount = -1;
  expect(() => readStorefront(shop, app)).toThrow("incomplete");
});

function activeShop(): Storefront {
  const shop = state().storefronts.get(app)?.value;
  if (!shop) throw new Error("Missing catalog");
  return shop;
}

test("embedded assignments are fresh for one minute and a withdrawal replaces the prior price and offer", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(100_000);
  try {
    emit("READY", { user: ME, guilds: [], session_id: "prices", country_code: "NL" });
    service.request.mockResolvedValueOnce({ status: 200, body: { ...storefront(live, "Live"), storefront_pricing: assignedPrices() } });
    await loadStorefront(app);
    const shop = activeShop();
    useOrbStore.setState({ balance: 1200 });
    assertOrbOffer(shop, skuId);
    useOrbStore.setState({ balance: 1199 });
    expect(() => assertOrbOffer(shop, skuId)).toThrow("no longer available");
    useOrbStore.setState({ balance: 1200 });
    service.request.mockClear().mockResolvedValueOnce({ status: 200, body: { sku_price_map: {}, pricing_result_id_map: {} } });
    now.mockReturnValue(159_999);
    await loadProductPricing(shop, skuId);
    expect(service.request).not.toHaveBeenCalled();
    now.mockReturnValue(160_000);
    await Promise.all([loadProductPricing(shop, skuId), loadProductPricing(shop, skuId)]);
    expect(service.request.mock.calls).toEqual([["GET", "/storefront/pricing", { sku_ids: [skuId], country_code: ["NL"] }, undefined]]);
    expect(productPricing(shop, skuId)?.sku_price_map[skuId]).toBeUndefined();
    expect(() => assertOrbOffer(shop, skuId)).toThrow("no longer available");
  } finally { now.mockRestore(); }
});

test("a failed price read backs off for ten minutes and an old response cannot attach to a replacement storefront", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(100_000);
  try {
    await loadStorefront(app);
    const shop = activeShop(), response = deferred<unknown>();
    service.request.mockClear().mockResolvedValueOnce({ status: 503 }).mockImplementationOnce(() => response.promise);
    await loadProductPricing(shop, skuId);
    now.mockReturnValue(699_999);
    await loadProductPricing(shop, skuId);
    expect(service.request).toHaveBeenCalledOnce();
    now.mockReturnValue(700_000);
    const pending = loadProductPricing(shop, skuId);
    expect(service.request).toHaveBeenCalledTimes(2);
    ready();
    await loadStorefront(app);
    response.resolve({ status: 200, body: assignedPrices() });
    await pending;
    expect(productPricing(activeShop(), skuId)).toBeUndefined();
    expect(() => assertOrbOffer(shop, skuId)).toThrow("no longer available");
  } finally { now.mockRestore(); }
});

function answer(interaction_id: string, eligible: boolean, fields = {}) {
  emit("SOCIAL_LAYER_SKU_PURCHASE_ELIGIBILITY_RESPONSE", { application_id: app, sku_id: skuId, recipient_id: ME.id, interaction_id, eligible, ...fields });
}

test("only the first decision for the current account, game, item and interaction counts", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: { interaction_id: "411" } });
  await checkGameEligibility(app, skuId);
  for (const fields of [{ interaction_id: "412" }, { recipient_id: other }, { application_id: other }, { sku_id: other },
    { interaction_id: undefined }, { eligible: "true" }]) answer("411", true, fields);
  expect(gameEligibility(app, skuId)).toBe("checking");
  answer("411", false);
  answer("411", true);
  emit("INTERACTION_FAILURE", { id: "411" });
  expect(gameEligibility(app, skuId)).toBe("ineligible");
  expect(gameEligibility(other, skuId)).toBeUndefined();
  await checkGameEligibility(app, skuId);
  expect(service.request).toHaveBeenCalledOnce();
});

test("an early acknowledgement is not approval, and an early failure only retires the matching request", async () => {
  const first = deferred<unknown>();
  service.request.mockImplementationOnce(() => first.promise).mockResolvedValueOnce({ status: 200, body: { interaction_id: "422" } });
  const request = checkGameEligibility(app, skuId);
  await checkGameEligibility(app, skuId);
  emit("INTERACTION_FAILURE", { id: "421" });
  answer("423", true);
  first.resolve({ status: 200, body: { interaction_id: "421" } });
  await request;
  expect(gameEligibility(app, skuId)).toBe("error");
  const second = checkGameEligibility(app, skuId);
  emit("INTERACTION_SUCCESS", { id: "422" });
  await second;
  emit("INTERACTION_FAILURE", { id: "422" });
  answer("421", true);
  expect(gameEligibility(app, skuId)).toBe("checking");
  answer("422", false);
  expect(gameEligibility(app, skuId)).toBe("ineligible");
});

test("an early game decision waits for its REST receipt and survives unrelated replies", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: { interaction_id: "431" } });
  const request = checkGameEligibility(app, skuId);
  answer("431", true);
  answer("432", false);
  expect(gameEligibility(app, skuId)).toBe("checking");
  await request;
  expect(gameEligibility(app, skuId)).toBe("eligible");
});

test.each(["renewal", "entitlement", "preview"])("%s retires old checks even if the SKU and account are unchanged", async (reason) => {
  const first = deferred<unknown>();
  service.request.mockImplementationOnce(() => first.promise);
  const request = checkGameEligibility(app, skuId);
  if (reason === "renewal") ready();
  else if (reason === "preview") await authorizeCatalog(app);
  else emit("ENTITLEMENT_DELETE", grant);
  expect(gameEligibility(app, skuId)).toBeUndefined();
  service.request.mockResolvedValueOnce({ status: 200, body: { interaction_id: "442" } });
  const next = checkGameEligibility(app, skuId);
  answer("441", true);
  first.resolve({ status: 200, body: { interaction_id: "441" } });
  await Promise.all([request, next]);
  answer("441", true);
  expect(gameEligibility(app, skuId)).toBe("checking");
  answer("442", false);
  expect(gameEligibility(app, skuId)).toBe("ineligible");
});

test("eligibility times out after five seconds, accepts a current late denial and discards a superseded one", async () => {
  vi.useFakeTimers();
  try {
    service.request.mockResolvedValueOnce({ status: 200, body: { interaction_id: "451" } }).mockResolvedValueOnce({ status: 200, body: { interaction_id: "452" } });
    await checkGameEligibility(app, skuId);
    vi.advanceTimersByTime(4999);
    expect(gameEligibility(app, skuId)).toBe("checking");
    vi.advanceTimersByTime(1);
    expect(gameEligibility(app, skuId)).toBe("timeout");
    await checkGameEligibility(app, skuId);
    vi.advanceTimersByTime(5000);
    answer("451", true);
    expect(gameEligibility(app, skuId)).toBe("timeout");
    answer("452", false);
    expect(gameEligibility(app, skuId)).toBe("ineligible");
  } finally { vi.useRealTimers(); }
});

test("failed HTTP reads, malformed receipts and failed interactions allow a new check, not unsolicited approval", async () => {
  for (const reply of [{ status: 503 }, { status: 200, body: { interaction_id: "bad" } }, { status: 200, body: { interaction_id: "455" } }]) {
    service.request.mockResolvedValueOnce(reply);
    await checkGameEligibility(app, skuId);
    emit("INTERACTION_FAILURE", { id: "455" });
    answer("455", true);
    expect(gameEligibility(app, skuId)).toBe("error");
  }
  expect(service.request).toHaveBeenCalledTimes(3);
});

test("bundle media uses only the reviewed store and listing, with labels kept on their original slides", () => {
  vi.stubGlobal("devicePixelRatio", 2);
  const shop = { ...storefront(live, "Live"), assets: [{ id: "11", mime_type: "image/webp" }, { id: "12", mime_type: "image/png" }] };
  const entry: StoreListing = listing("Kit", true);
  entry.sku.tenant_metadata = { social_layer: { carousel_items: [
    { asset_id: "10", label: "Not in this shop" }, { asset_id: "11", label: "Lantern", thumbnail_asset_id: "13", label_icon_asset_id: "14" },
    { asset_id: "12", label: "Demo", background_asset_id: "15", thumbnail_asset_id: "16/other" }, { asset_id: "99" },
  ] } };
  entry.assets = [{ id: "12", mime_type: "video/mp4" }, { id: "99", mime_type: "application/json" }];
  const root = `https://cdn.discordapp.com/app-assets/${app}/store/`;
  expect(productMedia(shop, entry)).toMatchObject([
    { item: { label: "Lantern" }, image: `${root}11.webp?size=1536`, thumbnail: `${root}13.webp?size=240`, icon: `${root}14.webp`, video: undefined },
    { item: { label: "Demo" }, image: `${root}12.webp?size=1536`, thumbnail: `${root}12.webp?size=1536`, video: `${root}12.mp4?size=1536`, background: `${root}15.webp?size=1536` },
  ]);
  expect(productMedia({ ...shop, application_id: other }, entry)).toEqual([]);
  expect(productMedia({ ...shop, assets: [] }, { ...entry, assets: [] })).toEqual([]);
  expect(() => readStorefront({ ...shop, store_listings: [{ ...entry, assets: [{ id: "12", mime_type: 1 }] }] }, app)).toThrow("incomplete shop data");
});

test("failed configuration suppresses repeated automatic reads for 30 seconds but a user retry is immediate", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(100_000);
  try {
    service.request.mockResolvedValue({ status: 503 }).mockClear();
    await loadCommerceConfig();
    now.mockReturnValue(129_999);
    await loadCommerceConfig();
    expect(service.request).toHaveBeenCalledOnce();
    now.mockReturnValue(130_000);
    await loadCommerceConfig();
    expect(service.request).toHaveBeenCalledTimes(2);
    service.request.mockResolvedValueOnce({ status: 200, body: { storefronts: [{ application_id: app }] } });
    await loadCommerceConfig(true);
    expect(state().config?.value?.storefronts[0].application_id).toBe(app);
  } finally { now.mockRestore(); }
});
test("a gateway change during the first catalog read supersedes that receipt, not other products", async () => {
  const response = deferred<unknown>();
  service.request.mockResolvedValueOnce({ status: 200, body: storefront(live, "Live") }).mockImplementationOnce(() => response.promise);
  const pending = loadStorefront(app);
  const otherGrant = { ...grant, id: "12", sku_id: "14" };
  emit("ENTITLEMENT_DELETE", grant);
  emit("ENTITLEMENT_CREATE", otherGrant);
  emit("ENTITLEMENT_UPDATE", { ...otherGrant, type: 6, gifter_user_id: "21" });
  response.resolve({ status: 200, body: [grant, { ...grant, id: "15", sku_id: "16" }] });
  await pending;
  expect(state().entitlements.get(app)).toEqual([{ ...grant, id: "15", sku_id: "16" }, { ...otherGrant, type: 6, gifter_user_id: "21" }]);
});

test("a late refresh cannot resurrect a consumed, deleted or revoked grant", async () => {
  await loadStorefront(app);
  for (const [name, fields] of [["ENTITLEMENT_UPDATE", { consumed: true }], ["ENTITLEMENT_UPDATE", { deleted: true }], ["ENTITLEMENT_DELETE", {}]] as const) {
    emit("ENTITLEMENT_CREATE", grant);
    expect(state().entitlements.get(app)).toEqual([grant]);
    const response = deferred<unknown>();
    service.request.mockImplementationOnce(() => response.promise);
    const pending = refreshCommerceEntitlements(app);
    emit(name, { ...grant, ...fields });
    expect(state().entitlements.get(app)).toEqual([]);
    response.resolve({ status: 200, body: [grant] });
    await pending;
    expect(state().entitlements.get(app)).toEqual([]);
  }
});

test("a superseded grant fetch cannot replace a newer snapshot or a new login", async () => {
  const earlier = deferred<unknown>();
  service.request.mockImplementationOnce(() => earlier.promise).mockResolvedValueOnce({ status: 200, body: [] });
  const pending = refreshCommerceEntitlements(app);
  await refreshCommerceEntitlements(app);
  earlier.resolve({ status: 200, body: [grant] });
  await pending;
  expect(state().entitlements.get(app)).toEqual([]);
  const late = deferred<unknown>();
  service.request.mockImplementationOnce(() => late.promise);
  const stale = refreshCommerceEntitlements(app);
  ready("200");
  late.resolve({ status: 200, body: [grant] });
  await expect(stale).rejects.toMatchObject({ name: "AbortError" });
  expect(state().entitlements.has(app)).toBe(false);
});

test("only the authorized app sees sandbox grants; foreign and malformed events cannot remove real ownership", async () => {
  await loadStorefront(app);
  const initial = state().entitlements.get(app);
  for (const change of [{ user_id: "777" }, { guild_id: "12" }, { sku_id: "333" }, { application_id: other }, { type: 4 }, { type: "4" }]) {
    emit("ENTITLEMENT_DELETE", { ...grant, ...change });
  }
  expect(state().entitlements.get(app)).toEqual(initial);
  await authorizeCatalog(app);
  const sandbox = { ...grant, id: "33", type: 4 };
  emit("ENTITLEMENT_CREATE", sandbox);
  expect(state().entitlements.get(app)).toContainEqual(sandbox);
  resetApplicationTestMode();
  expect(state().entitlements.get(app)).toEqual(initial);
  service.request.mockResolvedValueOnce({ status: 200, body: [grant, sandbox, { ...grant, user_id: "2" }, { ...grant, guild_id: "22" }] });
  await refreshCommerceEntitlements(app);
  expect(state().entitlements.get(app)).toEqual([grant]);
});

test("ordinary and other-app sessions never request preview entries or send test_mode", async () => {
  await loadStorefrontEntries(app);
  await loadStorefront(app);
  expect(service.request.mock.calls.some(([, path]) => path.endsWith("/storefronts/preview"))).toBe(false);
  expect(service.request.mock.calls.find(([, path]) => path.endsWith("/application-storefront"))?.[2]).toBeNull();
  await authorizeCatalog(other);
  service.request.mockClear();
  await loadStorefrontEntries(app);
  await selectStorefrontPreview(app, draft);
  await loadStorefront(app);
  expect(state().previewIds.size).toBe(0);
  expect(service.request.mock.calls.some(([, path]) => path.endsWith("/preview"))).toBe(false);
  expect(service.request.mock.calls.find(([, path]) => path.endsWith("/application-storefront"))?.[2]).toBeNull();
});

test("authorized draft and scheduled versions use exact native routes and retain real entitlements", async () => {
  await authorizeCatalog(app);
  await Promise.all([loadStorefront(app), loadStorefrontEntries(app)]);
  const realEntitlements = state().entitlements.get(app);
  expect(state().storefrontEntries.get(app)?.value).toEqual(entries);
  await selectStorefrontPreview(app, draft);
  expect(state().previews.get(app)?.value?.id).toBe(draft);
  expect((await loadCommerceListing(app, skuId)).sku.name).toBe("Draft");
  await selectStorefrontPreview(app, scheduled);
  expect(state().previews.get(app)?.value?.id).toBe(scheduled);
  expect(state().listings.get(skuId)?.sku.name).toBe("Scheduled");
  expect(state().entitlements.get(app)).toBe(realEntitlements);
  expect(service.request.mock.calls.find(([, path]) => path.endsWith("/storefronts/preview"))?.[2]).toBeNull();
  expect(service.request.mock.calls.find(([, path]) => path.endsWith(`/storefront/${draft}/preview`))?.[2]).toEqual({ test_mode: ["true"] });
  expect(service.request.mock.calls.find(([, path]) => path.endsWith("/application-storefront"))?.[2]).toEqual({ test_mode: ["true"] });
  await selectStorefrontPreview(app, null);
  expect(state().previewIds.has(app)).toBe(false);
  expect(state().listings.get(skuId)?.sku.name).toBe("Live");
});

test.each(["reset", "replacement", "account"])("late preview responses cannot repopulate catalogs after %s", async (change) => {
  await authorizeCatalog(app);
  await Promise.all([loadStorefront(app), loadStorefrontEntries(app)]);
  const response = deferred<unknown>();
  service.request.mockImplementationOnce(() => response.promise);
  const pending = selectStorefrontPreview(app, draft);
  if (change === "reset") resetApplicationTestMode();
  else if (change === "replacement") await authorizeCatalog(other);
  else ready("200");
  response.resolve({ status: 200, body: storefront(draft, "Late private draft", false) });
  await pending;
  expect(state().previewIds.size).toBe(0);
  expect(state().previews.size).toBe(0);
  expect(state().listings.size).toBe(0);
});

test("same-app reauthorization rejects an earlier generation's entry list", async () => {
  await authorizeCatalog(app);
  const response = deferred<unknown>();
  service.request.mockImplementationOnce(() => response.promise);
  const pending = loadStorefrontEntries(app);
  resetApplicationTestMode();
  await authorizeCatalog(app);
  response.resolve({ status: 200, body: entries });
  await pending;
  expect(state().storefrontEntries.size).toBe(0);
});

test("duplicate product embeds share a pending listing read, then details can refresh the SKU", async () => {
  const response = deferred<unknown>();
  service.request.mockClear().mockImplementationOnce(() => response.promise);
  const a = loadCommerceListing(app, skuId);
  const b = loadCommerceListing(app, skuId);
  response.resolve({ status: 200, body: { store_listing: listing("Shared", true) } });
  expect((await a).sku.name).toBe("Shared");
  expect(await b).toBe(await a);
  expect(service.request).toHaveBeenCalledTimes(1);
  service.request.mockResolvedValueOnce({ status: 200, body: { store_listing: listing("Updated", true) } });
  expect((await loadCommerceListing(app, skuId)).sku.name).toBe("Updated");
});

test("an unpublished listing cannot be bought through a stale share after Test Mode ends", async () => {
  await authorizeCatalog(app);
  const read = () => {
    service.request.mockResolvedValueOnce({ status: 200, body: { store_listing: listing("Private", false) } });
    return fetchCheckoutSKU(app, skuId, commerceAccount());
  };
  expect((await read()).name).toBe("Private");
  resetApplicationTestMode();
  await expect(read()).rejects.toThrow("not published");
});

test("changing a draft preserves other applications' live cards and restores the original product on return", async () => {
  await authorizeCatalog(app);
  await Promise.all([loadStorefront(app), loadStorefrontEntries(app)]);
  const liveOther = { ...storefront("345", "Other"), application_id: other,
    store_listings: [{ id: "987", sku: { id: "456", application_id: other, name: "Other", flags: 4 } }] };
  state().storefronts.set(other, { state: "success", value: liveOther, fetchedAt: Date.now() });
  await selectStorefrontPreview(app, draft);
  expect(state().listings.get(skuId)?.sku.name).toBe("Draft");
  expect(state().listings.get("456")?.sku.name).toBe("Other");
  await selectStorefrontPreview(app, null);
  expect(state().listings.get(skuId)?.sku.name).toBe("Live");
  expect(state().listings.get("456")?.sku.name).toBe("Other");
});

test("returning live while a private SKU read is pending cannot retain its unpublished listing", async () => {
  await authorizeCatalog(app);
  await Promise.all([loadStorefront(app), loadStorefrontEntries(app)]);
  const response = deferred<unknown>();
  service.request.mockImplementationOnce(() => response.promise);
  const pending = loadCommerceListing(app, skuId);
  await selectStorefrontPreview(app, draft);
  await selectStorefrontPreview(app, null);
  response.resolve({ status: 200, body: { store_listing: listing("Late private listing", false) } });
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(state().listings.get(skuId)?.sku.name).toBe("Live");
});

test("reset removes an already-cached private catalog and reloads live without test_mode", async () => {
  await authorizeCatalog(app);
  await Promise.all([loadStorefront(app), loadStorefrontEntries(app)]);
  await selectStorefrontPreview(app, draft);
  expect(state().listings.get(skuId)?.sku.name).toBe("Draft");
  resetApplicationTestMode();
  expect(state().listings.size).toBe(0);
  expect(state().storefrontEntries.size).toBe(0);
  expect(state().previewIds.size).toBe(0);
  service.request.mockClear();
  await loadStorefront(app);
  expect(state().listings.get(skuId)?.sku.name).toBe("Live");
  expect(service.request.mock.calls.find(([, path]) => path.endsWith("/application-storefront"))?.[2]).toBeNull();
});

test("only actual server entries can be selected", async () => {
  await authorizeCatalog(app);
  await Promise.all([loadStorefront(app), loadStorefrontEntries(app)]);
  service.request.mockClear();
  await selectStorefrontPreview(app, "999");
  expect(state().previewIds.has(app)).toBe(false);
  expect(service.request).not.toHaveBeenCalled();
});

test("entry-list failure is retryable without changing live catalog or entitlement data", async () => {
  await authorizeCatalog(app);
  await loadStorefront(app);
  const entitlements = state().entitlements.get(app);
  service.request.mockRejectedValueOnce(new Error("Versions unavailable"));
  await loadStorefrontEntries(app);
  expect(state().storefrontEntries.get(app)?.state).toBe("error");
  expect(state().listings.get(skuId)?.sku.name).toBe("Live");
  expect(state().entitlements.get(app)).toBe(entitlements);
  await loadStorefrontEntries(app, true);
  expect(state().storefrontEntries.get(app)?.value).toEqual(entries);
});

test("a late test-mode live response cannot repopulate catalogs after reset", async () => {
  await authorizeCatalog(app);
  const response = deferred<unknown>();
  service.request.mockImplementationOnce(() => response.promise);
  const pending = loadStorefront(app);
  resetApplicationTestMode();
  response.resolve({ status: 200, body: storefront(live, "Private live metadata", false) });
  await pending;
  expect(state().storefronts.size).toBe(0);
  expect(state().listings.size).toBe(0);
});

test("failed draft fetch returns to live without stale preview listings", async () => {
  await authorizeCatalog(app);
  await Promise.all([loadStorefront(app), loadStorefrontEntries(app)]);
  service.request.mockRejectedValueOnce(new Error("Preview removed"));
  await selectStorefrontPreview(app, draft);
  expect(state().previewIds.has(app)).toBe(false);
  expect(state().listings.get(skuId)?.sku.name).toBe("Live");
});
