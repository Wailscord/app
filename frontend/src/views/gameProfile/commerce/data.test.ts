import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { ME } from "@/platform/mock/fixtures/users";
import { G } from "@/platform/mock/fixtures/guilds";
import { downloadProductFile, serverPurchase } from "@/views/serverShop/purchase";
import type { GuildProduct } from "@/views/serverShop/data";
import { emit } from "@/stores/dispatcher";
import { loadLibrary, useLibraryStore } from "@/stores/library";
import { GamePriceChanged, GamePurchaseTransaction, gameAmountDue, pendingGamePurchase, prepareGameCheckout, readPreview, selectGamePayment, selectGameWallet, storefrontApplication, type CommerceSKU, type Entitlement, type PurchasePreview } from "./data";
import { OrbOrderChanged, OrbPurchase, pendingOrbPurchase, type OrbOrder } from "./orbs";
import { fetchGameRecommendations, loadCommerceConfig, useCommerceStore } from "./store";
import { checkGameEligibility } from "./eligibility";
import { loadMyWishlist } from "@/stores/actions/wishlist";
import { PaymentRedirectVerificationPending } from "@/views/billing/provider";
import { billingError, billingOrderConstraint, billingSessionId, BillingOrderFailure, currentBillingError } from "@/views/billing/data";
import { DiscordAPIError } from "@/stores/actions/messages";
import { authorizeApplicationTestMode, resetApplicationTestMode } from "@/stores/testMode";
import { appPurchase, type Listing } from "@/views/discoverApps/listings";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn(), createStripe: vi.fn(), createPaymentMethod: vi.fn(), confirmGiropayPayment: vi.fn(), readStripePaymentIntent: vi.fn(), openURL: vi.fn(), destroy: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, isMock: false, proxied: (url: string) => url }));
vi.mock("@/views/billing/isolatedStripe", () => ({ IsolatedStripe: { create: service.createStripe } }));
vi.mock("@/views/billing/isolatedStripeAPI", () => ({ readStripePaymentIntent: service.readStripePaymentIntent }));
vi.mock("@wailsio/runtime", () => ({ Browser: { OpenURL: service.openURL } }));
const stepUp = vi.hoisted(() => vi.fn());
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: stepUp }));
const applicationId = "1400000000000081000", skuId = "1400000000000081010", sourceId = "1400000000000081050";
let amount: number, currency: string, entitlements: Entitlement[], purchases: Record<string, unknown>[], requestHold: (() => void) | undefined;
let orbBalance: number, availableSKU: boolean;
let purchaseResponse: unknown, previewResponse: unknown, walletBalance: number, orphaned: boolean, purchaseStatus: number, skuType: number;
let order: OrbOrder, signed: number, orderEntitlements: Entitlement[];
let sandboxOrder: boolean;
let orderFailure: { status: number; body: unknown } | undefined;
let collectiblesResponse: unknown;
let libraryResponse: unknown[];
const guildId = G.lounge.id;
const productPath = `/guilds/${guildId}/products/listings/${skuId}`;
const serverItem: GuildProduct = { guild_id: guildId, application_id: applicationId, id: skuId, name: "Offline collectible", description: "Studio files",
  price_tier: 2, price: { amount: 499, currency: "usd" }, published: true, attachments_count: 1, attachments: [{ id: "713", filename: "guide.pdf" }] };
let listing: GuildProduct, downloadUrl: string;
let appListing: Listing | undefined;
let appAvailable: boolean;
let afterPurchaseStatus: number, receiptStatus: number;
const entitlement = (): Entitlement => ({ id: "1400000000000082000", application_id: applicationId, sku_id: skuId, user_id: ME.id });
const redirectIntent = () => ({ id: "pi_game", object: "payment_intent", status: "requires_action",
  next_action: { type: "redirect_to_url", redirect_to_url: { url: "https://hooks.stripe.com/redirect/authenticate/src_game" } } });

test("adding a gift wallet preserves the explicitly selected backup payment method", async () => {
  const checkout = await prepareGameCheckout(applicationId, skuId);
  const wallet = checkout.sources.find((source) => source.type === 19);
  if (!wallet) throw new Error("Missing offline gift wallet");
  const payment = { id: "1400000000000081055", type: 2, payment_gateway: 2 };
  const selected = { ...checkout, sources: [...checkout.sources, payment], sourceId: payment.id };
  expect((await selectGamePayment(selected, wallet.id)).sourceId).toBe(payment.id);
});

test("resolved storefront configuration reveals the mapped game shop after its loading snapshot was published", async () => {
  let resolve!: (value: unknown) => void;
  service.request.mockImplementationOnce(() => new Promise<unknown>((done) => { resolve = done; }));
  const pending = loadCommerceConfig(true);
  resolve({ status: 200, body: { storefronts: [{ application_id: applicationId, game_id: "700" }] } });
  await pending;
  expect(storefrontApplication({ id: "700", name: "Offline game" }, useCommerceStore.getState().config?.value)).toBe(applicationId);
});

test("game recommendations reuse the owner's list and lead with unowned items from this game only", async () => {
  const product = (id: string) => ({ id, application_id: applicationId, name: `Game item ${id}`, flags: 4 });
  const wishlistItem = (sku: CommerceSKU) => ({ sku_id: sku.id, sku_name: sku.name, sku_product_line: 14, sku });
  service.request.mockImplementation(async (_method, path) => {
    if (path === `/users/${ME.id}/profile`) return { status: 200, body: { user: ME, wishlist_settings: { "123": { visibility: 1 } } } };
    if (path === "/wishlists/123") return { status: 200, body: { id: "123", user_id: ME.id, wishlist_items: [
      wishlistItem(product("9")), { ...wishlistItem(product("8")), is_owned: true },
      wishlistItem({ ...product("7"), application_id: "777" }), wishlistItem(product("4")),
    ] } };
    if (path === "/wishlist/gift-recommendations") return { status: 200, body: { skus: ["1", "2", "3", "4", "5", "6"].map(product) } };
    if (path === "/applications/public") return { status: 200, body: [{ id: applicationId, guild_id: "456" }] };
    throw new Error(`Unexpected request ${path}`);
  });
  const [, items] = await Promise.all([loadMyWishlist(), fetchGameRecommendations(applicationId)]);
  expect(items.map((item) => item.id)).toEqual(["9", "4", "1", "2", "3", "5"]);
  expect(service.request.mock.calls.filter(([, path]) => path === `/users/${ME.id}/profile` || path === "/wishlists/123")).toHaveLength(2);
});

test("a failed storefront configuration can be retried without retaining the loading snapshot", async () => {
  service.request.mockRejectedValueOnce(new Error("Shop unavailable"));
  await loadCommerceConfig(true);
  expect(useCommerceStore.getState().config).toMatchObject({ state: "error", error: "Shop unavailable" });
  service.request.mockResolvedValueOnce({ status: 200, body: { storefronts: [{ application_id: applicationId, game_id: "700" }] } });
  await loadCommerceConfig(true);
  expect(storefrontApplication({ id: "700", name: "Offline game" }, useCommerceStore.getState().config?.value)).toBe(applicationId);
});

test("an old session's failed storefront request cannot replace the next READY snapshot", async () => {
  let reject!: (error: Error) => void;
  service.request.mockImplementationOnce(() => new Promise<unknown>((_resolve, fail) => { reject = fail; }));
  const pending = loadCommerceConfig(true);
  emit("READY", buildSnapshot(createState()));
  reject(new Error("Old session failure"));
  await pending;
  expect(useCommerceStore.getState().config).toBeUndefined();
});

beforeEach(() => {
  emit("READY", buildSnapshot(createState()));
  service.destroy.mockReset();
  service.openURL.mockReset().mockResolvedValue(undefined);
  service.createPaymentMethod.mockReset().mockResolvedValue({ paymentMethod: { id: "pm_game" } });
  service.confirmGiropayPayment.mockReset().mockResolvedValue({ paymentIntent: redirectIntent() });
  service.readStripePaymentIntent.mockReset().mockResolvedValue(redirectIntent())
    .mockResolvedValueOnce({ id: "pi_game", object: "payment_intent", status: "requires_confirmation" });
  service.createStripe.mockReset().mockResolvedValue({ createPaymentMethod: service.createPaymentMethod, confirmGiropayPayment: service.confirmGiropayPayment, destroy: service.destroy });
  amount = 499; currency = "usd"; entitlements = []; purchases = []; requestHold = undefined; walletBalance = 200; orphaned = false;
  orbBalance = 4000; availableSKU = true; sandboxOrder = false;
  purchaseResponse = undefined; previewResponse = undefined; signed = 0; orderEntitlements = []; purchaseStatus = 200; skuType = 1;
  collectiblesResponse = undefined; orderFailure = undefined;
  libraryResponse = [];
  appListing = undefined; appAvailable = true; afterPurchaseStatus = receiptStatus = 200;
  listing = { ...serverItem, has_entitlement: false };
  downloadUrl = "https://cdn.discordapp.com/attachments/713/guide.pdf?expires=123";
  order = { id: "1400000000000084000", revision: 1, status: 1, order_line_items: [{ id: "1400000000000084001", sku_id: skuId, quantity: 1, purchase_type: 1 }], billing_facet: { payment_gateway: 8, invoice_preview: { total: 1200, subtotal: 1200, tax: 0, currency: "discord_orb" } }, unsatisfied_constraints: [] };
  service.request.mockReset().mockImplementation(async (method: string, path: string, query: Record<string, string[]>, body: Record<string, unknown>) => {
    if (method === "GET" && path === `/activities/${applicationId}/test-mode`) return { status: 204, body: undefined };
    if (method === "GET" && path === "/users/@me/library") return { status: 200, body: libraryResponse };
    if (method === "GET" && path === productPath) return { status: purchases.length ? afterPurchaseStatus : 200, body: listing };
    if (method === "POST" && path === `${productPath}/attachments/713/download`) return { status: 200, body: { url: downloadUrl } };
    if (path === `/applications/${applicationId}/public`) return { status: 200, body: { id: applicationId, name: "Offline game", storefront_available: appAvailable } };
    if (path === `/applications/${applicationId}/store-layout`) return { status: 200, body: { otps: appListing ? [appListing] : [], subscriptions: [] } };
    if (path === "/store/published-listings/skus") return { status: 200, body: appListing ? [appListing] : [] };
    if (path === "/applications/public") return { status: 200, body: [{ id: applicationId, name: "Offline game" }] };
    if (path === `/store/skus/${skuId}`) return { status: 200, body: { id: skuId, application_id: applicationId, name: "Offline collectible", flags: 4, type: 2 } };
    if (path === "/users/@me/collectibles-purchases") return { status: 200, body: collectiblesResponse !== undefined ? collectiblesResponse : entitlements.map((entry) => ({ sku_id: entry.sku_id, expires_at: null })) };
    if (path.endsWith(`/storefront/skus/${skuId}`)) return { status: 200, body: { store_listing: { id: "1400000000000081040", sku: { id: skuId, application_id: applicationId, name: "Offline lantern", flags: availableSKU ? 4 : 0, type: skuType } } } };
    if (path.endsWith("/payment-sources")) return { status: 200, body: [{ id: sourceId, type: 1, payment_gateway: 1, default: true }, { id: "1400000000000081030", type: 19, payment_gateway: 10 }] };
    if (method === "GET" && path.includes("/payment-intents/payments/")) return { status: 200, body: { stripe_payment_intent_client_secret: "pi_game_secret_authentication" } };
    if (method === "POST" && path === "/billing/popup-bridge/3") return { status: 200, body: { state: "game-return-state" } };
    if (path.endsWith("/information")) return { status: 200, body: { balance: walletBalance, currency: "usd" } };
    if (path.endsWith(`/applications/${applicationId}/entitlements`)) return { status: purchases.length || signed ? afterPurchaseStatus : 200, body: entitlements };
    if (method === "GET" && path === `/store/skus/${skuId}/purchase`) {
      if (previewResponse !== undefined) return { status: 200, body: previewResponse };
      const applied = query.apply_wallet_balance?.[0] === "true";
      return { status: 200, body: { amount, subtotal: amount, tax: 0, tax_inclusive: false, currency,
        apply_wallet_balance: applied, ...(applied ? { payment_legs: [{ payment_gateway: 10, currency, amount: Math.min(walletBalance, amount) }, { payment_gateway: 1, currency, amount: Math.max(amount - walletBalance, 0) }] } : {}) } };
    }
    if (method === "POST" && path === `/store/skus/${skuId}/purchase`) {
      purchases.push(body);
      if (requestHold) await new Promise<void>((resolve) => { requestHold = resolve; });
      if (purchaseResponse !== undefined) return { status: purchaseStatus, body: purchaseResponse };
      if (!orphaned) entitlements = [{ ...entitlement(), type: body.test_mode ? 4 : 1 }];
      return { status: 200, body: { entitlements } };
    }
    if (path === "/users/@me/virtual-currency/balance") return { status: 200, body: { balance: orbBalance } };
    if (method === "POST" && path === "/billing/orders") {
      sandboxOrder = (body.application_facet as { test_mode?: boolean } | undefined)?.test_mode === true;
      return { status: 200, body: structuredClone(order) };
    }
    if (method === "GET" && path === `/billing/orders/${order.id}`) return { status: 200, body: structuredClone(order) };
    if (method === "POST" && path === `/billing/orders/${order.id}/sign`) {
      signed++;
      if (orderFailure) return orderFailure;
      if (!orphaned) { entitlements = [{ ...entitlement(), type: sandboxOrder ? 4 : 1 }]; orderEntitlements = entitlements; order.status = 2; }
      return { status: 200, body: structuredClone(order) };
    }
    if (method === "GET" && path === `/billing/orders/${order.id}/entitlements`) return { status: receiptStatus, body: orderEntitlements };
    throw new Error(`Unexpected request ${method} ${path}`);
  });
  service.requestWithOptions.mockReset().mockImplementation((method, path, query, body) => service.request(method, path, query, body));
});
afterEach(() => { emit("LOGOUT", {}); });

async function delayedEligibility() {
  service.request.mockResolvedValueOnce({ status: 200, body: { interaction_id: "510" } });
  vi.useFakeTimers();
  try {
    await checkGameEligibility(applicationId, skuId);
    vi.advanceTimersByTime(5000);
  } finally { vi.useRealTimers(); }
  return () => emit("SOCIAL_LAYER_SKU_PURCHASE_ELIGIBILITY_RESPONSE", { application_id: applicationId, sku_id: skuId, recipient_id: ME.id, interaction_id: "510", eligible: false });
}

test.each(["cash", "orbs"])("a late denial during %s revalidation prevents submission but leaves gifts available", async (method) => {
  const cash = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId));
  const orbs = new OrbPurchase(applicationId, skuId);
  await orbs.prepare();
  const deny = await delayedEligibility();
  const pending = method === "cash" ? cash.submit(true) : orbs.submit();
  deny();
  await expect(pending).rejects.toThrow(/already own|not supported/);
  expect(signed).toBe(0);
  expect(purchases).toEqual([]);
  expect(pendingGamePurchase(applicationId, skuId)).toBeUndefined();
  expect(pendingOrbPurchase(applicationId, skuId)).toBeUndefined();
  const gift = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId, true));
  purchaseResponse = { gift_code: "offline-gift" };
  await gift.submit(true);
  expect(purchases).toMatchObject([{ gift: true }]);
});

test("a delivered game gift names its recipient, note, emoji and sound", async () => {
  const checkout = await prepareGameCheckout(applicationId, skuId, true);
  checkout.delivery = { recipientId: "200", message: "Have fun", emoji: { name: "\u{1F389}" }, soundId: "7" };
  await new GamePurchaseTransaction(checkout).submit(true).catch(() => undefined);
  const purchase = service.request.mock.calls.find(([method, path]) => method === "POST" && path.endsWith("/purchase"));
  expect(purchase?.[3]).toMatchObject({ gift: true, gateway_checkout_context: null,
    gift_info_options: { recipient_id: "200", custom_message: "Have fun", reward_sku_ids: [], emoji_name: "\u{1F389}", sound_id: "7" } });
});
test("retiring a reviewed SKU during the final quote cancels that payment", async () => {
  const cash = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId));
  await delayedEligibility();
  const pending = cash.submit(true);
  emit("ENTITLEMENT_UPDATE", { ...entitlement(), consumed: true });
  await expect(pending).rejects.toThrow("Eligibility changed");
  expect(purchases).toEqual([]);
});

test("a game denial after a charge cannot suppress its receipt or repeat the purchase", async () => {
  const cash = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId));
  const deny = await delayedEligibility();
  purchaseResponse = {};
  await cash.submit(true);
  expect(cash.state).toBe("pending");
  deny();
  entitlements = [entitlement()];
  await cash.resume();
  expect(cash.state).toBe("completed");
  expect(purchases).toHaveLength(1);
});
test("server checkout waits for the member's product grant, even after an accepted charge and a failed receipt check", async () => {
  const order = serverPurchase(serverItem);
  const tx = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId, false, order));
  expect(purchases).toEqual([]);
  afterPurchaseStatus = 503;
  await expect(tx.submit(true)).rejects.toThrow();
  expect(tx.state).toBe("pending");
  expect(pendingGamePurchase(applicationId, skuId, serverPurchase(serverItem))).toBe(tx);
  expect(pendingGamePurchase(applicationId, skuId)).toBeUndefined();
  afterPurchaseStatus = 200;
  await tx.resume();
  expect(tx.state).toBe("pending");
  expect(order.ownedProduct).toBeUndefined();
  listing.has_entitlement = true;
  await tx.resume();
  expect(tx.state).toBe("completed");
  expect(order.ownedProduct?.attachments?.[0].filename).toBe("guide.pdf");
  expect(purchases).toEqual([expect.objectContaining({ expected_amount: 499, gift: false })]);
});

test("server sales cannot switch to an application sandbox or issue a live charge from it", async () => {
  await authorizeApplicationTestMode(applicationId);
  await expect(prepareGameCheckout(applicationId, skuId, false, serverPurchase(serverItem))).rejects.toThrow(/test mode/);
  expect(service.request.mock.calls.some(([, path]) => path.endsWith("/payment-sources") || path.endsWith("/purchase"))).toBe(false);
  resetApplicationTestMode();
  const tx = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId, false, serverPurchase(serverItem)));
  await authorizeApplicationTestMode(applicationId);
  expect(() => tx.submit(true)).toThrow(/test mode/);
  expect(purchases).toEqual([]);
});

test.each(["unpublished", "different guild", "different role", "different files", "already owned", "membership", "credential", "admin"])(
  "a server product cannot be charged after a change to %s", async (kind) => {
    const tx = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId, false, serverPurchase(serverItem)));
    if (kind === "unpublished") listing.published = false;
    if (kind === "different guild") listing.guild_id = G.pixel.id;
    if (kind === "different role") listing.role_id = G.lounge.role.Supporter;
    if (kind === "different files") listing.attachments = [{ id: "919", filename: "guide.pdf" }];
    if (kind === "already owned") listing.has_entitlement = true;
    if (kind === "membership") emit("GUILD_DELETE", { id: guildId });
    if (kind === "credential") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: buildSnapshot(createState()).auth_session_id_hash });
    if (kind === "admin") emit("GUILD_UPDATE", { id: guildId, owner_id: ME.id });
    await expect(async () => tx.submit(true)).rejects.toThrow();
    expect(purchases).toEqual([]);
  });

test("file access requires a fresh guild grant, exact attachment and safe CDN URL", async () => {
  const download = (id: string) => downloadProductFile(serverItem, id, new AbortController().signal);
  await expect(download("713")).rejects.toThrow();
  listing.has_entitlement = true;
  await expect(download("714")).rejects.toThrow();
  expect(service.request.mock.calls.some(([method]) => method === "POST")).toBe(false);
  const url = downloadUrl;
  for (const invalid of ["https://cdn.discordapp.com.attacker.invalid/guide.pdf", "http://cdn.discordapp.com/guide.pdf", "https://u@cdn.discordapp.com/guide.pdf", "file:///guide.pdf"]) {
    downloadUrl = invalid;
    await expect(download("713")).rejects.toThrow("Invalid download");
  }
  expect(service.openURL).not.toHaveBeenCalled();
  downloadUrl = url;
  await download("713");
  expect(service.openURL).toHaveBeenCalledWith(url);
});

function reviewAppItem(type = 2) {
  appListing = { id: "1400000000000081040", published: true,
    sku: { id: skuId, application_id: applicationId, type, name: "Lantern", flags: 4, price: { amount, currency } } };
  return prepareGameCheckout(applicationId, skuId, false, appPurchase(appListing.id, appListing.sku));
}

test("app checkout requires a current personal durable entitlement, not a guild, someone else's or just a receipt", async () => {
  entitlements = [{ ...entitlement(), guild_id: "10" }, { ...entitlement(), id: "20", user_id: "2" }];
  const transaction = new GamePurchaseTransaction(await reviewAppItem());
  await expect(transaction.submit(false)).rejects.toThrow("terms");
  expect(purchases).toEqual([]);
  purchaseResponse = { entitlements: [entitlement()] };
  await transaction.submit(true);
  expect(transaction.state).toBe("pending");
  entitlements = [entitlement()];
  await transaction.resume();
  expect(transaction.state).toBe("completed");
  expect(purchases).toHaveLength(1);
  expect(purchases[0]).toMatchObject({ gift: false, expected_amount: 499, expected_currency: "usd", payment_source_id: sourceId });
  expect(purchases[0]).not.toHaveProperty("test_mode");
  expect(service.request.mock.calls.some(([, path]) => /partner-sdk|collectibles|subscription-plans/.test(path))).toBe(false);
  await expect(reviewAppItem()).rejects.toThrow("already own");
});

test("a consumable SDK receipt includes only fresh personal grants from the exact purchase", async () => {
  entitlements = [entitlement()];
  const tx = new GamePurchaseTransaction(await reviewAppItem(3));
  const fresh = { ...entitlement(), type: 1, id: "80" };
  purchaseResponse = { entitlements: [entitlement(), fresh, { ...fresh, id: "81", user_id: "71" }, { ...fresh, id: "82", type: 4 },
    { ...fresh, id: "83", guild_id: "61" }, { ...fresh, id: "84", sku_id: "62" }, { ...fresh, id: "85", consumed: true }] };
  const controller = new AbortController();
  const review = { check: () => controller.signal.throwIfAborted(), signal: controller.signal, verify: vi.fn().mockResolvedValue(undefined) };
  await tx.submit(true, review);
  expect(tx.state).toBe("pending");
  expect(tx.activityReceipt()).toEqual([]);
  entitlements.push(fresh);
  await tx.resume();
  expect(tx.activityReceipt()).toEqual(["80"]);
  expect(purchases).toHaveLength(1);
});

test("an activity revoked at final verification cannot charge or reserve the SKU", async () => {
  const tx = new GamePurchaseTransaction(await reviewAppItem());
  const controller = new AbortController();
  const review = { check: () => controller.signal.throwIfAborted(), signal: controller.signal, verify: async () => controller.abort() };
  await expect(tx.submit(true, review)).rejects.toMatchObject({ name: "AbortError" });
  expect(purchases).toHaveLength(0);
  expect(pendingGamePurchase(applicationId, skuId)).toBeUndefined();
});

test("a revoked Activity cannot retry the item purchase after a server step-up challenge", async () => {
  const tx = new GamePurchaseTransaction(await reviewAppItem());
  const controller = new AbortController();
  const review = { check: () => controller.signal.throwIfAborted(), signal: controller.signal,
    verify: vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("revoked")) };
  purchaseStatus = 401;
  purchaseResponse = { code: 60003, mfa: { ticket: "review", methods: [{ type: "totp" }] } };
  stepUp.mockImplementationOnce((_challenge, retry) => retry({ ticket: "review", mfa_type: "totp", data: "fixture" }));
  await expect(tx.submit(true, review)).rejects.toThrow("revoked");
  expect(purchases).toHaveLength(1);
  expect(service.requestWithOptions).not.toHaveBeenCalled();
  expect(tx.state).toBe("review");
  expect(pendingGamePurchase(applicationId, skuId)).toBeUndefined();
});

test("an ambiguous item timeout leaves the original transaction locked for reconciliation", async () => {
  const tx = new GamePurchaseTransaction(await reviewAppItem());
  purchaseStatus = 408; purchaseResponse = {};
  await expect(tx.submit(true)).rejects.toMatchObject({ status: 408 });
  expect(tx.state).toBe("pending");
  await expect(tx.submit(true)).rejects.toThrow("awaiting confirmation");
  entitlements.push(entitlement());
  await tx.resume();
  expect(tx.state).toBe("completed");
  expect(purchases).toHaveLength(1);
});

test("app consumables require a fresh grant and checking a failed settlement never charges twice", async () => {
  entitlements = [entitlement()];
  const transaction = new GamePurchaseTransaction(await reviewAppItem(3));
  afterPurchaseStatus = 403;
  await expect(transaction.submit(true)).rejects.toMatchObject({ status: 403 });
  expect(transaction.state).toBe("pending");
  expect(pendingGamePurchase(applicationId, skuId)).toBe(transaction);
  await expect(transaction.submit(true)).rejects.toThrow("awaiting confirmation");
  afterPurchaseStatus = 200;
  await transaction.resume();
  expect(transaction.state).toBe("pending");
  entitlements.push({ ...entitlement(), id: "1400000000000082001" });
  await transaction.resume();
  expect(transaction.state).toBe("completed");
  expect(purchases).toHaveLength(1);
});

test.each(["removed", "unpublished", "external", "subscription", "different listing", "different name", "closed", "payment method", "owned"])(
  "app checkout rejects a changed product before charging: %s", async (change) => {
    const transaction = new GamePurchaseTransaction(await reviewAppItem());
    if (!appListing) throw new Error("Missing test listing");
    const { sku } = appListing;
    switch (change) {
      case "removed": appListing = undefined; break;
      case "unpublished": appListing.published = false; break;
      case "external": appListing.sku = { ...sku, external_purchase_url: "https://example.org/" }; break;
      case "subscription": appListing.sku = { ...sku, type: 5 }; break;
      case "different listing": appListing.id = "1400000000000081041"; break;
      case "different name": appListing.sku = { ...sku, name: "Another product" }; break;
      case "closed": appAvailable = false; break;
      case "payment method": appListing.sku = { ...sku, eligible_payment_gateways: [2] }; break;
      case "owned": entitlements = [entitlement()]; break;
    }
    await expect(transaction.submit(true)).rejects.toThrow(/available|already own/);
    expect(purchases).toEqual([]);
  });

test("the app's review is retired on credential replacement even with the same account and device", async () => {
  const transaction = new GamePurchaseTransaction(await reviewAppItem());
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: buildSnapshot(createState()).auth_session_id_hash });
  expect(() => transaction.submit(true)).toThrow(/Reopen/);
  expect(purchases).toEqual([]);
});

test("app price changes need a fresh confirmation and cannot be accepted by a prior click", async () => {
  const transaction = new GamePurchaseTransaction(await reviewAppItem());
  amount = 599;
  await expect(transaction.submit(true)).rejects.toBeInstanceOf(GamePriceChanged);
  expect(purchases).toEqual([]);
  await transaction.submit(true);
  expect(purchases).toHaveLength(1);
  expect(purchases[0].expected_amount).toBe(599);
});

test.each(["disabled", "reauthorized", "enabled"])("a store selection cannot cross %s Test Mode before checkout loads", async (change) => {
  if (change !== "enabled") await authorizeApplicationTestMode(applicationId);
  const selected = appPurchase("1400000000000081040", { id: skuId, application_id: applicationId, type: 2, name: "Lantern", flags: 4 });
  if (change === "disabled") resetApplicationTestMode();
  else await authorizeApplicationTestMode(applicationId);
  service.request.mockClear();
  await expect(prepareGameCheckout(applicationId, skuId, false, selected)).rejects.toMatchObject({ name: "AbortError" });
  expect(service.request).not.toHaveBeenCalled();
});

test("a payment challenge during Test Mode cannot start live authentication", async () => {
  await authorizeApplicationTestMode(applicationId);
  const checkout = await reviewAppItem();
  await expect(selectGamePayment(checkout, sourceId, { id: sourceId, type: 1, payment_gateway: 1 })).rejects.toThrow(/Test mode/);
  const purchase = new GamePurchaseTransaction(checkout);
  purchaseStatus = 400;
  purchaseResponse = { code: 100047, payment_id: "1400000000000086000", message: "Confirmation required" };
  await expect(purchase.submit(true)).rejects.toThrow();
  expect(service.request.mock.calls.some(([, path]) => path.includes("payment-intents") || path.includes("popup-bridge"))).toBe(false);
  expect(service.createStripe).not.toHaveBeenCalled();
  expect(purchase.state).toBe("review");
});

test.each([2, 3])("a concurrent live grant cannot settle a sandbox item of type %i", async (type) => {
  await authorizeApplicationTestMode(applicationId);
  orphaned = true;
  const purchase = new GamePurchaseTransaction(await reviewAppItem(type));
  await purchase.submit(true);
  entitlements = [{ ...entitlement(), type: 1 }];
  await purchase.resume();
  expect(purchase.state).toBe("pending");
  entitlements.push({ ...entitlement(), type: 4, id: "22" });
  await purchase.resume();
  expect(purchase.state).toBe("completed");
  expect(purchases).toHaveLength(1);
});

test("app sandbox review never reads or charges a payment source and cannot fall back to a real purchase", async () => {
  await authorizeApplicationTestMode(applicationId);
  const review = await reviewAppItem();
  expect(review.sources).toEqual([]);
  const transaction = new GamePurchaseTransaction(review);
  await transaction.submit(true);
  expect(purchases).toHaveLength(1);
  expect(purchases[0].test_mode).toBe(true);
  expect(purchases[0].payment_source_id).toBeUndefined();
  expect(service.request.mock.calls.some(([, path]) => path.endsWith("/payment-sources") || path.endsWith("/information"))).toBe(false);
  resetApplicationTestMode();
  expect(() => new GamePurchaseTransaction(review).submit(true)).toThrow(/Test mode/);
});

test("authorized sandbox checkout carries test mode to preview and purchase without collecting payment details", async () => {
  await authorizeApplicationTestMode(applicationId);
  availableSKU = false;
  const checkout = await prepareGameCheckout(applicationId, skuId);
  expect(checkout.testMode).toBe(true);
  expect(checkout.sources).toEqual([]);
  expect(service.request.mock.calls.some(([, path]) => path.endsWith("/payment-sources") || path.endsWith("/information"))).toBe(false);
  const purchase = new GamePurchaseTransaction(checkout);
  await purchase.submit(true);
  expect(purchases).toHaveLength(1);
  expect(purchases[0]).toMatchObject({ test_mode: true, expected_amount: 499, expected_currency: "usd" });
  expect(purchases[0].payment_source_id).toBeUndefined();
  expect(service.createStripe).not.toHaveBeenCalled();
  expect(service.request.mock.calls.filter(([method, path]) => method === "GET" && path.endsWith(`/${skuId}/purchase`))
    .every(([, , query]) => query.test_mode?.[0] === "true")).toBe(true);
  expect(purchase.state).toBe("completed");
});

test("a sandbox receipt cannot settle a live purchase, and a pending live order survives a sandbox session", async () => {
  const live = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId));
  orphaned = true;
  await live.submit(true);
  expect(live.state).toBe("pending");
  await authorizeApplicationTestMode(applicationId);
  expect(pendingGamePurchase(applicationId, skuId)).toBeUndefined();
  const sandbox = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId));
  await sandbox.submit(true);
  expect(pendingGamePurchase(applicationId, skuId)).toBe(sandbox);
  await authorizeApplicationTestMode(applicationId);
  expect(pendingGamePurchase(applicationId, skuId)).toBeUndefined();
  expect(() => sandbox.resume()).toThrow(/Test mode/);
  resetApplicationTestMode();
  expect(pendingGamePurchase(applicationId, skuId)).toBe(live);
  entitlements = [{ ...entitlement(), type: 4 }];
  await live.resume();
  expect(live.state).toBe("pending");
  entitlements = [{ ...entitlement(), type: 6, gifter_user_id: "77" }];
  await live.resume();
  expect(live.state).toBe("completed");
  expect(purchases.map((row) => row.test_mode)).toEqual([undefined, true]);
});

test("a gift for someone else, a server grant and an unbound grant cannot complete personal checkout", async () => {
  const purchase = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId));
  orphaned = true;
  await purchase.submit(true);
  for (const change of [{ type: 6, gifter_user_id: null }, { user_id: undefined }, { user_id: "55" }, { guild_id: "999" }]) {
    entitlements = [{ ...entitlement(), ...change }];
    await purchase.resume();
    expect(purchase.state).toBe("pending");
  }
  expect(purchases).toHaveLength(1);
});

test("ordinary purchases never opt into test mode and unpublished items stay unavailable", async () => {
  const purchase = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId));
  await purchase.submit(true);
  expect(purchases[0].test_mode).toBeUndefined();
  entitlements = []; availableSKU = false;
  await expect(prepareGameCheckout(applicationId, skuId)).rejects.toThrow("no longer available");
});

test("changing test mode never turns an existing review into a different kind of purchase", async () => {
  const paid = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId));
  await authorizeApplicationTestMode(applicationId);
  expect(() => paid.submit(true)).toThrow("Test mode changed");
  const sandbox = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId));
  resetApplicationTestMode();
  expect(() => sandbox.submit(true)).toThrow("Test mode changed");
  expect(purchases).toEqual([]);
});

test("losing test access invalidates a reviewed sandbox order without switching it to a paid order", async () => {
  await authorizeApplicationTestMode(applicationId);
  const review = await prepareGameCheckout(applicationId, skuId);
  expect(review.testMode).toBe(true);
  service.request.mockResolvedValueOnce({ status: 403, body: { code: 50001 } });
  expect(await authorizeApplicationTestMode(applicationId)).toBeNull();
  expect(() => new GamePurchaseTransaction(review).submit(true)).toThrow(/Test mode/);
  expect(purchases).toEqual([]);
});

test("reauthorizing the same application retires the previous sandbox review", async () => {
  await authorizeApplicationTestMode(applicationId);
  const purchase = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId));
  await authorizeApplicationTestMode(applicationId);
  expect(() => purchase.submit(true)).toThrow("Test mode changed");
  expect(purchases).toEqual([]);
});

test("authorized Orbs sandbox orders use the native test facet and do not require a funded balance", async () => {
  await authorizeApplicationTestMode(applicationId);
  orbBalance = 0;
  const purchase = new OrbPurchase(applicationId, skuId);
  await purchase.prepare();
  const creation = service.request.mock.calls.find(([method, path]) => method === "POST" && path === "/billing/orders");
  expect(creation?.[3]).toMatchObject({ application_facet: { test_mode: true } });
  await purchase.submit();
  expect(signed).toBe(1);
  expect(purchase.state).toBe("completed");
});

test("both receipt and inventory must identify a sandbox Orbs grant", async () => {
  await authorizeApplicationTestMode(applicationId);
  const purchase = new OrbPurchase(applicationId, skuId);
  await purchase.prepare();
  orderFailure = { status: 409, body: { ...order, revision: 2, status: 4 } };
  await purchase.submit();
  orderEntitlements = entitlements = [{ ...entitlement(), type: 1 }];
  await purchase.check();
  expect(purchase.state).toBe("pending");
  orderEntitlements = [{ ...entitlement(), type: 4 }];
  await purchase.check();
  expect(purchase.state).toBe("pending");
  entitlements = orderEntitlements;
  await purchase.check();
  expect(purchase.state).toBe("completed");
  expect(signed).toBe(1);
});

test("ordinary Orbs orders cannot redeem without balance or silently switch into sandbox mode", async () => {
  orbBalance = 0;
  const purchase = new OrbPurchase(applicationId, skuId);
  await purchase.prepare();
  await expect(purchase.submit()).rejects.toThrow("not have enough Orbs");
  const creation = service.request.mock.calls.find(([method, path]) => method === "POST" && path === "/billing/orders");
  expect(creation?.[3].application_facet).toBeUndefined();
  await authorizeApplicationTestMode(applicationId);
  expect(() => purchase.submit()).toThrow("Test mode changed");
  expect(signed).toBe(0);
});

test("retiring a sandbox authorization prevents an already prepared Orbs order from being signed", async () => {
  await authorizeApplicationTestMode(applicationId);
  const purchase = new OrbPurchase(applicationId, skuId);
  await purchase.prepare();
  resetApplicationTestMode();
  expect(() => purchase.submit()).toThrow("Test mode changed");
  expect(signed).toBe(0);
});

test.each([[599, "usd"], [499, "eur"]])("collectible checkout requires consent again after a price or currency change", async (nextAmount, nextCurrency) => {
  const purchase = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId, false, "collectibles"));
  amount = nextAmount; currency = nextCurrency;
  await expect(purchase.submit(true)).rejects.toBeInstanceOf(GamePriceChanged);
  expect(purchases).toEqual([]);
});
test("collectible receipts do not grant ownership before the purchases resource confirms it", async () => {
  const purchase = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId, false, "collectibles"));
  orphaned = true; purchaseResponse = { entitlements: [entitlement()] };
  await purchase.submit(true);
  expect(purchase.state).toBe("pending");
  collectiblesResponse = [{ sku_id: skuId, expires_at: null }];
  await purchase.resume();
  expect(purchase.state).toBe("completed");
  expect(purchases).toHaveLength(1);
});
test("collectible ownership changes prevent a second charge", async () => {
  const purchase = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId, false, "collectibles"));
  collectiblesResponse = [{ sku_id: skuId, expires_at: null }];
  await expect(purchase.submit(true)).rejects.toThrow("already own");
  expect(purchases).toEqual([]);
});
test.each([null, {}, [{ sku_id: skuId, expires_at: "invalid" }]])("incomplete collectible ownership cannot authorize a purchase", async (response) => {
  collectiblesResponse = response;
  await expect(prepareGameCheckout(applicationId, skuId, false, "collectibles")).rejects.toThrow("incomplete collection");
  expect(purchases).toEqual([]);
});
test("collectible Orbs receipt and collection ownership must both settle without re-signing", async () => {
  const purchase = new OrbPurchase(applicationId, skuId, "collectibles");
  await purchase.prepare();
  orphaned = true; order.status = 4; orderEntitlements = [entitlement()];
  await purchase.submit();
  expect(purchase.state).toBe("pending");
  collectiblesResponse = [{ sku_id: skuId, expires_at: null }];
  await purchase.check();
  expect(purchase.state).toBe("completed");
  expect(signed).toBe(0);
});
test("a new READY cannot charge a collectible reviewed in the previous session", async () => {
  const purchase = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId, false, "collectibles"));
  emit("READY", buildSnapshot(createState()));
  expect(() => purchase.submit(true)).toThrow();
  expect(purchases).toEqual([]);
});
test("only a configured official linked application can supply the fallback shop", () => {
  const game = { id: "101", name: "Game", linked_applications: [{ id: "202", type: 1 }, { id: "303", type: 2 }] };
  expect(storefrontApplication(game, { storefronts: [{ application_id: "202" }] })).toBeNull();
  expect(storefrontApplication(game, { storefronts: [{ application_id: "303" }] })).toBe("303");
  expect(storefrontApplication(game, { storefronts: [{ application_id: "404", game_id: "101" }, { application_id: "303" }] })).toBe("404");
});
test.each([[599, "usd"], [499, "eur"]])("requires fresh consent after total or currency changes", async (nextAmount, nextCurrency) => {
  const checkout = await prepareGameCheckout(applicationId, skuId);
  const transaction = new GamePurchaseTransaction(checkout);
  amount = nextAmount; currency = nextCurrency;
  await expect(transaction.submit(true)).rejects.toBeInstanceOf(GamePriceChanged);
  expect(purchases).toEqual([]);
  expect(transaction.checkout.preview).toMatchObject({ amount: nextAmount, currency: nextCurrency });
});
test("rechecks ownership before submitting a purchase", async () => {
  const checkout = await prepareGameCheckout(applicationId, skuId);
  entitlements = [entitlement()];
  await expect(new GamePurchaseTransaction(checkout).submit(true)).rejects.toThrow("already own");
  expect(purchases).toEqual([]);
});
test("a settled bundle refreshes Library from Discord, never from a pending or mismatched receipt", async () => {
  await loadLibrary();
  const reads = () => service.request.mock.calls.filter(([, path]) => path === "/users/@me/library");
  const purchase = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId));
  const game = { application: { id: applicationId, name: "Server catalog" }, sku: { id: skuId }, branch_id: applicationId, flags: 2,
    entitlements: [{ ...entitlement(), type: 1 }] };
  purchaseResponse = { library_applications: [null, { ...game, flags: 0 }] };
  await purchase.submit(true);
  expect(purchase.state).toBe("pending");
  expect(reads()).toHaveLength(1);
  expect(useLibraryStore.getState().entries.size).toBe(0);
  entitlements = [entitlement()];
  libraryResponse = [game];
  await purchase.resume();
  await loadLibrary();
  expect(purchase.state).toBe("completed");
  expect(reads()).toHaveLength(2);
  expect([...useLibraryStore.getState().entries.values()]).toEqual([game]);
  expect(purchases).toHaveLength(1);
});

test.each(["empty", "gift", "sandbox"])("a %s purchase receipt cannot initiate a Library refresh", async (kind) => {
  if (kind === "sandbox") await authorizeApplicationTestMode(applicationId);
  const purchase = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId, kind === "gift"));
  purchaseResponse = { gift_code: "offline", library_applications: kind === "empty" ? [null] : [{}] };
  await purchase.submit(true);
  if (kind !== "gift") {
    entitlements = [{ ...entitlement(), type: kind === "sandbox" ? 4 : 1 }];
    await purchase.resume();
  }
  expect(purchase.state).toBe("completed");
  expect(service.request.mock.calls.some(([, path]) => path === "/users/@me/library")).toBe(false);
});

test("a replaced READY session cannot submit an earlier review", async () => {
  const checkout = await prepareGameCheckout(applicationId, skuId);
  emit("READY", buildSnapshot(createState()));
  expect(() => new GamePurchaseTransaction(checkout).submit(true)).toThrow();
  expect(purchases).toEqual([]);
});
test("an incomplete purchase result remains pending without a second charge", async () => {
  const transaction = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId));
  purchaseResponse = null;
  await transaction.submit(true);
  expect(transaction.state).toBe("pending");
  await transaction.resume();
  expect(transaction.state).toBe("pending");
  await expect(transaction.submit(true)).rejects.toThrow("awaiting confirmation");
  expect(purchases).toHaveLength(1);
});
test("concurrent purchase clicks share one authoritative submission", async () => {
  const transaction = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId));
  requestHold = () => {};
  const first = transaction.submit(true), second = transaction.submit(true);
  expect(second).toBe(first);
  await vi.waitFor(() => expect(purchases).toHaveLength(1));
  requestHold?.();
  await first;
  expect(transaction.state).toBe("completed");
  expect(purchases).toHaveLength(1);
});
test.each([null, {}, { amount: NaN, subtotal: 1, tax: 0, currency: "usd", tax_inclusive: false }, { amount: 10, subtotal: 10, tax: 0, currency: "usd", tax_inclusive: false, apply_wallet_balance: true }])("rejects incomplete price previews before exposing a purchase", async (response) => {
  previewResponse = response;
  await expect(prepareGameCheckout(applicationId, skuId)).rejects.toThrow("incomplete");
  expect(purchases).toEqual([]);
});
test("gift-card split legs determine the remainder and are bound to submission", async () => {
  const checkout = await selectGameWallet(await prepareGameCheckout(applicationId, skuId), true);
  expect(gameAmountDue(checkout.preview)).toBe(299);
  const transaction = new GamePurchaseTransaction(checkout);
  await transaction.submit(true);
  expect(transaction.state).toBe("completed");
  expect(purchases[0]).toMatchObject({ apply_wallet_balance: true, expected_amount: 499, expected_currency: "usd", expected_payment_legs: [{ payment_gateway: 10, amount: 200 }, { payment_gateway: 1, amount: 299 }] });
});
test("wallet depletion requires reviewing the new split before charging", async () => {
  const transaction = new GamePurchaseTransaction(await selectGameWallet(await prepareGameCheckout(applicationId, skuId), true));
  walletBalance = 0;
  await expect(transaction.submit(true)).rejects.toBeInstanceOf(GamePriceChanged);
  expect(purchases).toEqual([]);
});
test("wallet shortfalls cannot make the displayed balance pay more than the invoice", () => {
  const preview: PurchasePreview = readPreview({ amount: 499, subtotal: 499, tax: 0, tax_inclusive: false, currency: "usd", apply_wallet_balance: true, payment_legs: [{ payment_gateway: 10, amount: 499, amount_short: 50, currency: "usd" }] });
  expect(gameAmountDue(preview)).toBe(50);
  expect(() => readPreview({ ...preview, payment_legs: [{ payment_gateway: 10, amount: 499, amount_short: 500, currency: "usd" }] })).toThrow();
});
test.each([
  [100150, "This purchase would put you over your monthly spending cap. Ask your guardian to increase it, or try again next month."],
  [100151, "This purchase would put you over your monthly spending cap. Ask your guardian to increase it, or try again next month."],
  [100166, "Purchases are currently unavailable for your account due to regional age requirements."],
] as const)("game purchase restriction %s retains the reviewed invoice and never grants ownership", async (code, message) => {
  const checkout = await prepareGameCheckout(applicationId, skuId);
  purchaseStatus = 400; purchaseResponse = { code, message: "Offline purchase denied" };
  const transaction = new GamePurchaseTransaction(checkout);
  const failure = await transaction.submit(true).catch((error: unknown) => error);
  expect(failure).toMatchObject({ code, status: 400 });
  expect(billingError(failure)).toBe(message);
  expect(transaction.state).not.toBe("completed");
  expect(entitlements).toEqual([]);
  expect(purchases).toHaveLength(1);
  expect(purchases[0]).toMatchObject({ expected_amount: 499, expected_currency: "usd" });
});

test.each([[1035, 100151], [1036, 100150], [1030, 100166]] as const)("draft Orbs constraint %s is an authoritative restriction without signing", async (reason_code, code) => {
  order.unsatisfied_constraints = [{ reason_code }];
  const purchase = new OrbPurchase(applicationId, skuId);
  await purchase.prepare();
  await expect(purchase.submit()).rejects.toMatchObject({ code, status: 400 });
  expect(purchase.state).toBe("review");
  expect(signed).toBe(0);
  expect(entitlements).toEqual([]);
});

test("an Orbs signing failure preserves the returned revision and native spend notice priority", async () => {
  const purchase = new OrbPurchase(applicationId, skuId);
  await purchase.prepare();
  const rejected = structuredClone(order);
  rejected.revision = 2; rejected.status = 5;
  rejected.unsatisfied_constraints = [{ reason_code: 1030 }, { reason_code: 1036 }, { reason_code: 1035 }];
  orderFailure = { status: 400, body: rejected };
  const failure = await purchase.submit().catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(BillingOrderFailure);
  expect(failure).toMatchObject({ code: 100166, order: { revision: 2 } });
  expect(purchase.order?.revision).toBe(2);
  expect(billingOrderConstraint(purchase.order)?.reason_code).toBe(1036);
  expect(purchase.state).toBe("review");
  expect(signed).toBe(1);
  expect(entitlements).toEqual([]);
});

test("a constrained Orbs order can refresh after a guardian change without creating or signing another order", async () => {
  order.status = 5; order.unsatisfied_constraints = [{ reason_code: 1035 }];
  const purchase = new OrbPurchase(applicationId, skuId);
  await purchase.prepare();
  const failure = { error: await purchase.submit().catch((error: unknown) => error), account: ME.id, session: billingSessionId() };
  order.revision = 2; order.status = 1; order.unsatisfied_constraints = [];
  await purchase.refresh();
  expect(purchase.order?.revision).toBe(2);
  expect(billingOrderConstraint(purchase.order)).toBeUndefined();
  expect(currentBillingError(failure, ME.id, billingSessionId(), purchase.order)).toBe("");
  expect(purchase.state).toBe("review");
  expect(signed).toBe(0);
  expect(service.request.mock.calls.filter(([method, path]) => method === "POST" && path === "/billing/orders")).toHaveLength(1);
  expect(entitlements).toEqual([]);
});

test("an order-shaped conflict adopts the server order but cannot redeem before another review", async () => {
  const purchase = new OrbPurchase(applicationId, skuId);
  await purchase.prepare();
  orderFailure = { status: 409, body: { ...order, revision: 2, status: 5, unsatisfied_constraints: [{ reason_code: 1037 }] } };
  await expect(purchase.submit()).rejects.toBeInstanceOf(OrbOrderChanged);
  expect(purchase.order?.revision).toBe(2);
  expect(purchase.state).toBe("review");
  expect(signed).toBe(1);
  expect(entitlements).toEqual([]);
});

test.each([
  { code: 50035, message: "The server rejected this order." },
  { id: "incomplete", status: 5, code: 50035, message: "The server rejected this order." },
] as const)("invalid or unknown order failures preserve the actual API error", async (body) => {
  const purchase = new OrbPurchase(applicationId, skuId);
  await purchase.prepare();
  orderFailure = { status: 400, body };
  const failure = await purchase.submit().catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(DiscordAPIError);
  expect(failure).not.toBeInstanceOf(BillingOrderFailure);
  expect(failure).toMatchObject({ body, code: 50035 });
  expect(billingError(failure)).toBe("The server rejected this order.");
  expect(purchase.order?.revision).toBe(1);
  expect(purchase.state).toBe("review");
  expect(entitlements).toEqual([]);
});

test("Orbs redemption binds the server order revision and price", async () => {
  const purchase = new OrbPurchase(applicationId, skuId);
  await purchase.prepare();
  order.revision = 2; order.billing_facet.invoice_preview.total = 1300;
  await expect(purchase.submit()).rejects.toBeInstanceOf(OrbOrderChanged);
  expect(signed).toBe(0);
});
test("an unfulfilled Orbs order stays pending and status checks never sign it twice", async () => {
  const purchase = new OrbPurchase(applicationId, skuId);
  await purchase.prepare(); orphaned = true; order.status = 4;
  await purchase.submit();
  expect(purchase.state).toBe("pending");
  await purchase.check(); await purchase.check();
  expect(signed).toBe(0);
  expect(purchase.state).toBe("pending");
});
test("a full wallet payment does not submit a disabled backup card", async () => {
  walletBalance = 499;
  const checkout = await selectGameWallet(await prepareGameCheckout(applicationId, skuId), true);
  previewResponse = { ...checkout.preview, checkout_context: { payment_sources: [{ id: sourceId, enabled: false }] } };
  const transaction = new GamePurchaseTransaction(checkout);
  await transaction.submit(true);
  expect(transaction.state).toBe("completed");
  expect(purchases[0].payment_source_id).toBeUndefined();
  expect(purchases[0].apply_wallet_balance).toBe(true);
});
test.each(["browser", "verification"] as const)("a failed game redirect %s retries without another purchase or Stripe confirmation", async (failure) => {
  const checkout = await prepareGameCheckout(applicationId, skuId);
  checkout.sources = [{ id: sourceId, type: 3, payment_gateway: 1, billing_address: { name: "Buyer", country: "DE" } }];
  const transaction = new GamePurchaseTransaction(checkout);
  purchaseStatus = 400; purchaseResponse = { code: 100047, payment_id: "1400000000000086000", message: "Confirmation required" };
  if (failure === "browser") service.openURL.mockRejectedValueOnce(new Error("Browser launch failed"));
  else service.readStripePaymentIntent.mockReset().mockResolvedValueOnce({ id: "pi_game", object: "payment_intent", status: "requires_confirmation" })
    .mockRejectedValueOnce(new Error("Trusted intent unavailable")).mockResolvedValue(redirectIntent());
  if (failure === "browser") await expect(transaction.submit(true)).rejects.toThrow("Browser launch failed");
  else await expect(transaction.submit(true)).rejects.toBeInstanceOf(PaymentRedirectVerificationPending);
  expect(transaction.state).toBe("authentication");
  expect(pendingGamePurchase(applicationId, skuId)).toBe(transaction);
  await expect(transaction.submit(true)).rejects.toThrow();
  await expect(new GamePurchaseTransaction(checkout).submit(true)).rejects.toThrow();
  expect(entitlements).toEqual([]);
  await transaction.resume();
  expect(transaction.state).toBe("pending");
  const redirect = ["https://hooks.stripe.com/redirect/authenticate/src_game"];
  expect(service.openURL.mock.calls).toEqual(failure === "browser" ? [redirect, redirect] : [redirect]);
  await transaction.resume();
  expect(service.openURL).toHaveBeenCalledTimes(failure === "browser" ? 2 : 1);
  expect(service.confirmGiropayPayment).toHaveBeenCalledTimes(1);
  expect(service.createPaymentMethod).toHaveBeenCalledTimes(1);
  expect(purchases).toHaveLength(1);
  entitlements = [entitlement()];
  await transaction.resume();
  expect(transaction.state).toBe("completed");
  expect(pendingGamePurchase(applicationId, skuId)).toBeUndefined();
  expect(service.confirmGiropayPayment).toHaveBeenCalledTimes(1);
  expect(purchases).toHaveLength(1);
});

test("a definite card decline leaves the review open without claiming ownership", async () => {
  const transaction = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId));
  purchaseStatus = 402; purchaseResponse = { message: "Card declined" };
  await expect(transaction.submit(true)).rejects.toThrow("Card declined");
  expect(transaction.state).toBe("review");
  expect(entitlements).toEqual([]);
  expect(purchases).toHaveLength(1);
});
test("a gift is completed by its native gift-code event, not an incomplete receipt", async () => {
  const transaction = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId, true));
  purchaseResponse = {};
  await transaction.submit(true);
  expect(transaction.state).toBe("pending");
  emit("GIFT_CODE_CREATE", { sku_id: "1400000000000081011", uses: 0, code: "other-gift" });
  expect(transaction.state).toBe("pending");
  emit("GIFT_CODE_CREATE", { sku_id: skuId, uses: 0, code: "offline-gift" });
  expect(transaction.state).toBe("completed");
  expect(transaction.result?.gift_code).toBe("offline-gift");
  expect(purchases).toHaveLength(1);
});
test("a later session cannot complete an earlier gift review", async () => {
  const transaction = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId, true));
  purchaseResponse = {};
  await transaction.submit(true);
  emit("READY", buildSnapshot(createState()));
  emit("GIFT_CODE_CREATE", { sku_id: skuId, uses: 0, code: "new-session-gift" });
  expect(transaction.state).toBe("pending");
});
test("a withdrawn redemption offer blocks order creation and a later withdrawal prevents signing", async () => {
  let active = false;
  const purchase = new OrbPurchase(applicationId, skuId, undefined, () => { if (!active) throw new Error("Offer withdrawn"); });
  await expect(purchase.prepare()).rejects.toThrow("Offer withdrawn");
  expect(service.request.mock.calls.some(([, path]) => path === "/billing/orders")).toBe(false);
  active = true;
  await purchase.prepare();
  const signing = purchase.submit();
  active = false;
  await expect(signing).rejects.toThrow("Offer withdrawn");
  expect(signed).toBe(0);
  expect(pendingOrbPurchase(applicationId, skuId)).toBeUndefined();
});
test("an order response for a different order cannot authorize a redemption", async () => {
  const purchase = new OrbPurchase(applicationId, skuId);
  await purchase.prepare();
  service.request.mockResolvedValueOnce({ status: 200, body: { ...order, id: "1400000000000084002" } });
  await expect(purchase.submit()).rejects.toThrow("different order");
  expect(signed).toBe(0);
});
test("a consumable purchase needs a new entitlement instead of a previous grant", async () => {
  skuType = 3; entitlements = [entitlement()];
  const transaction = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId));
  orphaned = true;
  await transaction.submit(true);
  expect(transaction.state).toBe("pending");
  entitlements.push({ ...entitlement(), id: "1400000000000082001" });
  await transaction.resume();
  expect(transaction.state).toBe("completed");
  expect(purchases).toHaveLength(1);
});
test("reopening a pending checkout resumes its original purchase instead of charging again", async () => {
  const transaction = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId));
  purchaseResponse = {};
  await transaction.submit(true);
  const reopened = pendingGamePurchase(applicationId, skuId);
  expect(reopened).toBeDefined();
  entitlements = [entitlement()];
  await reopened?.resume();
  expect(reopened?.state).toBe("completed");
  expect(purchases).toHaveLength(1);
  expect(pendingGamePurchase(applicationId, skuId)).toBeUndefined();
});
test.each(["receipt", "ownership"])("after signing, a denied %s read keeps the original redemption pending across payment methods", async (step) => {
  const cash = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId));
  const purchase = new OrbPurchase(applicationId, skuId);
  await purchase.prepare();
  if (step === "receipt") receiptStatus = 403;
  else afterPurchaseStatus = 403;
  await expect(purchase.submit()).rejects.toMatchObject({ status: 403 });
  expect(purchase.state).toBe("pending");
  expect(pendingOrbPurchase(applicationId, skuId)).toBe(purchase);
  await expect(purchase.submit()).rejects.toThrow("awaiting confirmation");
  await expect(cash.submit(true)).rejects.toThrow("awaiting confirmation");
  receiptStatus = afterPurchaseStatus = 200;
  await purchase.check();
  expect(purchase.state).toBe("completed");
  expect(pendingOrbPurchase(applicationId, skuId)).toBeUndefined();
  expect(signed).toBe(1);
  expect(purchases).toHaveLength(0);
});

test("a pending card purchase blocks the Orbs signature even if both reviews were opened", async () => {
  const purchase = new OrbPurchase(applicationId, skuId);
  await purchase.prepare();
  const cash = new GamePurchaseTransaction(await prepareGameCheckout(applicationId, skuId));
  orphaned = true;
  await cash.submit(true);
  await expect(purchase.submit()).rejects.toThrow("awaiting confirmation");
  expect(pendingGamePurchase(applicationId, skuId)).toBe(cash);
  expect(signed).toBe(0);
});

test.each(["refresh", "before signature", "conflict"])("an accepted Orbs revision returned during %s is never offered for a second signature", async (step) => {
  const purchase = new OrbPurchase(applicationId, skuId);
  await purchase.prepare();
  const accepted = { ...order, revision: 2, status: 4 };
  if (step === "conflict") orderFailure = { status: 409, body: accepted };
  else order = accepted;
  if (step === "refresh") await purchase.refresh();
  else await purchase.submit();
  expect(pendingOrbPurchase(applicationId, skuId)).toBe(purchase);
  expect(purchase.state).toBe("pending");
  await expect(purchase.submit()).rejects.toThrow("awaiting confirmation");
  entitlements = orderEntitlements = [entitlement()];
  await purchase.check();
  expect(purchase.state).toBe("completed");
  expect(signed).toBe(step === "conflict" ? 1 : 0);
});

test("an Orbs order needs the same valid personal SKU in both receipt and inventory", async () => {
  const purchase = new OrbPurchase(applicationId, skuId);
  await purchase.prepare();
  orphaned = true; order.status = 4;
  await purchase.submit();
  entitlements = [entitlement()];
  for (const change of [{ id: "22" }, { type: 4 }, { type: 6 }, { sku_id: "55" }, { user_id: "88" }, { guild_id: "99" }, { consumed: true }]) {
    orderEntitlements = [{ ...entitlement(), ...change }];
    await purchase.check();
    expect(purchase.state).toBe("pending");
  }
  orderEntitlements = [entitlement()];
  await purchase.check();
  expect(purchase.state).toBe("completed");
  expect(signed).toBe(0);
});

test("Orbs success needs the order entitlement and current-account entitlement", async () => {
  const purchase = new OrbPurchase(applicationId, skuId);
  await purchase.prepare();
  await purchase.submit();
  expect(signed).toBe(1);
  expect(purchase.state).toBe("completed");
});
