import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import * as state from "@/platform/mock/state";
import { sf } from "@/platform/mock/util";
import { emit } from "@/stores/dispatcher";
import { authorizeApplicationTestMode, resetApplicationTestMode } from "@/stores/testMode";
import { pendingSubscription, SubscriptionPurchase } from "../billing/subscriptionSettlement";
import { prepareActivityOrder } from "../activities/purchase";
import { directoryProducts, serverTierWindows } from "./storeData";
import { appSelection, AppPriceChanged, eligibleAppGuilds, prepareAppCheckout } from "./subscription";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, isMock: true, proxied: (url: string) => url }));
const id = (n: number) => sf(Date.UTC(2025, 6, 12), n);
const app = id(1000), guildId = G.lounge.id;
const root = "/users/@me/billing/subscriptions", eligible = "/users/@me/billing/eligible-application-subscription-guilds";
const writes = () => service.request.mock.calls.filter(([method, path]) => method !== "GET" && path.startsWith(root) && !path.endsWith("/preview"));
const current = () => state.mockState().gameCommerce;
async function order(n = 33) {
  const { plans } = await directoryProducts(app, ME.id);
  const tier = plans.find((row) => row.sku.id === id(n));
  if (!tier) throw new Error("Missing app subscription fixture");
  return appSelection(tier, ME.id);
}
beforeEach(() => {
  const snapshot = state.createState();
  vi.spyOn(state, "mockState").mockReturnValue(snapshot);
  service.request.mockReset().mockImplementation(request);
  emit("READY", buildSnapshot(snapshot));
});
afterEach(() => { resetApplicationTestMode(); emit("LOGOUT", {}); vi.restoreAllMocks(); });

function gameRequest(skuId: string) {
  return { accountId: ME.id, application: { id: app, name: "Pixel Foundry" }, skuId, testMode: false };
}
function gameReview() {
  const controller = new AbortController();
  return { controller, signal: controller.signal, check: () => controller.signal.throwIfAborted(), verify: vi.fn().mockResolvedValue(undefined) };
}

test("an activity can request a published item or a personal tier without buying or switching anything", async () => {
  const review = gameReview();
  const item = await prepareActivityOrder(gameRequest(id(30)), review);
  expect(item).toMatchObject({ sku: { id: id(30), application_id: app, name: "Forest tiles" } });
  const checkout = await prepareActivityOrder(gameRequest(id(33)), review);
  expect(checkout).toMatchObject({ active: null, guildId: null, tier: { scope: "user" }, plan: { id: id(32) } });
  expect(writes()).toHaveLength(0);
  expect(current().purchases.size).toBe(0);
  if (!("tier" in checkout)) throw new Error("Missing subscription");
  const purchase = new SubscriptionPurchase(checkout);
  await purchase.submit(true, review);
  expect(purchase.state).toBe("complete");
  for (const tier of [33, 44]) await expect(prepareActivityOrder(gameRequest(id(tier)), review)).rejects.toThrow();
  expect(writes()).toHaveLength(1);
});

test.each(["server", "unknown", "different name", "account", "sandbox", "closed"])("rejects an invalid Activity checkout before fetching payment sources: %s", async (reason) => {
  const target = gameRequest(id(reason === "server" ? 41 : reason === "unknown" ? 500 : 33));
  const review = gameReview();
  if (reason === "different name") target.application.name = "Another game";
  if (reason === "account") target.accountId = "20";
  if (reason === "sandbox") target.testMode = true;
  if (reason === "closed") review.verify.mockImplementationOnce(async () => review.controller.abort());
  await expect(prepareActivityOrder(target, review)).rejects.toThrow();
  expect(service.request.mock.calls.some(([, path]) => path.endsWith("/payment-sources") || path === eligible || path.endsWith("/preview"))).toBe(false);
  expect(writes()).toHaveLength(0);
});

test("authorized Activity tests see only their own active test items and never request live subscription data", async () => {
  service.request.mockImplementation((...args: Parameters<typeof request>) =>
    args[1] === `/activities/${app}/test-mode` ? { status: 204 } : request(...args));
  expect(await authorizeApplicationTestMode(app)).toMatchObject({ id: app });
  const grant = { id: "142", application_id: app, sku_id: id(30), user_id: ME.id, type: 4 };
  current().appEntitlements.push({ ...grant, consumed: true }, { ...grant, user_id: "5" });
  const review = gameReview();
  const target = { ...gameRequest(id(30)), testMode: true };
  expect(await prepareActivityOrder(target, review)).toMatchObject({ sku: { id: id(30) } });
  current().appEntitlements.push(grant);
  await expect(prepareActivityOrder(target, review)).rejects.toThrow();
  await expect(prepareActivityOrder({ ...target, skuId: id(33) }, review)).rejects.toThrow();
  expect((await directoryProducts(app, ME.id)).items.find((row) => row.sku.id === id(30))?.state).toBe("acquired");
  expect(service.request.mock.calls.some(([, path]) => path.includes("/billing/"))).toBe(false);
  const late = directoryProducts(app, ME.id);
  resetApplicationTestMode();
  await expect(late).rejects.toMatchObject({ name: "AbortError" });
  expect((await directoryProducts(app, ME.id)).items.find((row) => row.sku.id === id(30))?.state).toBe("available");
  expect(writes()).toHaveLength(0);
});

test("revoking a game after reviewing a subscription prevents the recurring charge", async () => {
  const review = gameReview();
  const checkout = await prepareActivityOrder(gameRequest(id(33)), review);
  if (!("tier" in checkout)) throw new Error("Missing subscription");
  review.verify.mockRejectedValueOnce(new Error("expired frame"));
  const purchase = new SubscriptionPurchase(checkout);
  await expect(purchase.submit(true, review)).rejects.toThrow("expired frame");
  expect(writes()).toHaveLength(0);
  expect(pendingSubscription(checkout)).toBeUndefined();
});

test("personal quotes never use a server, wallet or item purchase, and an upgrade targets the same billing record", async () => {
  const checkout = await prepareAppCheckout(await order(), null);
  expect(checkout.paymentSources.some((source) => source.type === 19)).toBe(false);
  const quotes = service.request.mock.calls.filter(([, path]) => path.endsWith("/preview"));
  expect(quotes.map(([method, path, , body]) => [method, path, body.renewal, body.apply_entitlements])).toEqual([
    ["POST", `${root}/preview`, false, true], ["POST", `${root}/preview`, true, false],
  ]);
  const purchase = new SubscriptionPurchase(checkout);
  await expect(purchase.submit(false)).rejects.toThrow();
  expect(writes()).toHaveLength(0);
  await Promise.all([purchase.submit(true), purchase.submit(true)]);
  expect(purchase.state).toBe("complete");
  expect(writes()).toHaveLength(1);
  const body = writes()[0][3];
  expect(body).toMatchObject({ load_id: checkout.loadId, items: [{ plan_id: id(32), quantity: 1 }], expected_invoice_price: { amount: 219, currency: "usd" },
    expected_renewal_price: { amount: 199, currency: "usd" }, payment_source_id: checkout.paymentSourceId });
  expect(body).not.toHaveProperty("metadata");
  expect(service.request.mock.calls.some(([, path]) => path === eligible || path.startsWith("/guilds/") || path.endsWith("/purchase"))).toBe(false);
  const upgrade = await prepareAppCheckout(await order(44), null);
  expect(upgrade.active?.id).toBe(purchase.subscription?.id);
  const change = new SubscriptionPurchase(upgrade);
  await change.submit(true);
  expect(upgrade.invoice.total).toBe(330);
  expect(change.subscription?.items).toEqual([{ plan_id: id(43), quantity: 1 }]);
  expect(current().appEntitlements[0].sku_id).toBe(id(44));
  expect(writes()[1].slice(0, 2)).toEqual(["PATCH", `${root}/${purchase.subscription?.id}`]);
  expect(writes()[1][3]).not.toHaveProperty("metadata");
  const downgrade = await prepareAppCheckout(await order(), null);
  expect(downgrade.invoice.total).toBe(0);
  const schedule = new SubscriptionPurchase(downgrade);
  await schedule.submit(true);
  expect(schedule.subscription?.renewal_mutations?.items).toEqual([{ plan_id: id(32), quantity: 1 }]);
  const { plans } = await directoryProducts(app, ME.id);
  expect(plans.map((tier) => [tier.sku.id, tier.state])).toEqual([[id(33), "upcoming"], [id(44), "current"], [id(41), "available"]]);
  expect(plans[1].changeAt).toBe(Date.parse(current().appSubscriptions[0].current_period_end));
  await expect(prepareAppCheckout(downgrade, null)).rejects.toThrow();
  expect(writes()).toHaveLength(3);
});

test("a server subscription is quoted for exactly the selected eligible guild and can be bought independently in another", async () => {
  const selected = await order(41);
  expect(await eligibleAppGuilds(selected)).toContain(guildId);
  expect(service.request.mock.calls.find(([, path]) => path === eligible)?.[2]).toEqual({ application_id: [app], sku_id: [id(41)] });
  await expect(prepareAppCheckout(selected, null)).rejects.toThrow();
  await expect(prepareAppCheckout(await order(), guildId)).rejects.toThrow();
  expect(service.request.mock.calls.some(([, path]) => path.startsWith("/guilds/"))).toBe(false);
  const checkout = await prepareAppCheckout(selected, guildId);
  expect(service.request.mock.calls.find(([, path]) => path === `/guilds/${guildId}/entitlements`)?.[2]).toEqual({ with_sku: ["true"], with_application: ["true"] });
  const purchase = new SubscriptionPurchase(checkout);
  await purchase.submit(true);
  expect(purchase.subscription).toMatchObject({ type: 3, metadata: { application_subscription_guild_id: guildId } });
  const charges = service.request.mock.calls.filter(([method, path]) => method === "POST" && path.startsWith(root));
  for (const [, , , body] of charges) expect(body).toMatchObject({ metadata: { guild_id: guildId }, load_id: checkout.loadId, items: [{ plan_id: id(40), quantity: 1 }] });
  await expect(prepareAppCheckout(selected, guildId)).rejects.toThrow();
  const second = new SubscriptionPurchase(await prepareAppCheckout(selected, G.pixel.id));
  await second.submit(true);
  expect(second.subscription).toMatchObject({ metadata: { application_subscription_guild_id: G.pixel.id } });
  expect(writes()).toHaveLength(2);
});

test("current-server badges use only matching server tiers and never mark the viewer as the subscriber", async () => {
  const grant = { id: id(202), application_id: app, sku_id: id(41), user_id: id(200), type: 8, guild_id: guildId };
  const now = Date.now();
  const start = new Date(now - 30_000).toISOString(), end = new Date(now + 90_000).toISOString();
  current().appEntitlements.push({ ...grant, starts_at: start, ends_at: end }, { ...grant, id: id(203), deleted: true },
    { ...grant, id: id(204), type: 4 }, { ...grant, id: id(205), consumed: true }, { ...grant, id: id(206), sku_id: id(33) },
    { ...grant, id: id(207), ends_at: start }, { ...grant, id: id(208), application_id: id(1001) },
    { ...grant, id: id(209), starts_at: end, ends_at: start }, { ...grant, id: id(210), starts_at: "invalid" });
  const { plans } = await directoryProducts(app, ME.id);
  expect(service.request.mock.calls.some(([, path]) => path.startsWith("/guilds/"))).toBe(false);
  expect(await serverTierWindows(app, ME.id, G.pixel.id, plans)).toEqual([]);
  expect(await serverTierWindows(app, ME.id, guildId, plans)).toEqual([{ skuId: grant.sku_id, start: Date.parse(start), end: Date.parse(end) }]);
  expect(plans.every((row) => row.state === "available")).toBe(true);
  expect(service.request.mock.calls.every(([method]) => method === "GET")).toBe(true);
});

test.each(["membership", "credential"])("server status cannot arrive after a %s change", async (reason) => {
  const { plans } = await directoryProducts(app, ME.id);
  const pending = serverTierWindows(app, ME.id, guildId, plans);
  if (reason === "membership") emit("GUILD_DELETE", { id: guildId });
  else emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: buildSnapshot(state.mockState()).auth_session_id_hash });
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  service.request.mockClear();
  await expect(serverTierWindows(app, ME.id, id(303), plans)).rejects.toMatchObject({ name: "AbortError" });
  expect(service.request).not.toHaveBeenCalled();
});

test("another member's active server entitlement blocks checkout but a deleted grant or another guild's does not", async () => {
  const selected = await order(41);
  const grant = { id: id(202), application_id: app, sku_id: id(41), user_id: id(200), guild_id: guildId };
  current().appEntitlements.push({ ...grant, deleted: true }, { ...grant, id: id(203), guild_id: G.pixel.id });
  const purchase = new SubscriptionPurchase(await prepareAppCheckout(selected, guildId));
  current().appEntitlements.push(grant);
  await expect(purchase.submit(true)).rejects.toThrow(/already active/);
  expect(writes()).toEqual([]);
});

test.each(["revoked", "membership", "credential", "connection", "sandbox", "source", "declined method", "hidden", "wrong currency", "price"])(
  "a stale %s cannot submit a reviewed subscription", async (reason) => {
    const checkout = await prepareAppCheckout(await order(41), guildId);
    const purchase = new SubscriptionPurchase(checkout);
    if (reason === "membership") emit("GUILD_DELETE", { id: guildId });
    if (reason === "credential") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: buildSnapshot(state.mockState()).auth_session_id_hash });
    if (reason === "connection") emit("CONNECTION_CLOSED", {});
    if (reason === "source") state.mockState().paymentSources = [];
    service.request.mockImplementation((...args: Parameters<typeof request>) => {
      const [, path] = args;
      if (reason === "revoked" && path === eligible) return { status: 200, body: [G.pixel.id] };
      if (reason === "sandbox" && path === `/activities/${app}/test-mode`) return { status: 204 };
      const response = request(...args);
      if (reason === "hidden" && path.endsWith("/store-layout")) return { ...response, body: { subscriptions: [], otps: [] } };
      if (path.endsWith("/preview") && reason === "declined method") return { ...response, body: { ...checkout.invoice,
        checkout_context: { payment_sources: [{ id: checkout.paymentSourceId, enabled: false }] } } };
      if (path.endsWith("/preview") && reason === "wrong currency") return { ...response, body: { ...checkout.invoice, currency: "eur" } };
      if (path.endsWith("/preview") && reason === "price") return { ...response, body: { ...checkout.invoice, total: checkout.invoice.total + 1 } };
      return response;
    });
    if (reason === "sandbox") {
      expect(await authorizeApplicationTestMode(app)).toMatchObject({ id: app });
      await expect(prepareAppCheckout(await order(), null)).rejects.toThrow(/Test Mode/);
      resetApplicationTestMode();
    }
    const submit = async () => purchase.submit(true);
    if (reason === "price") await expect(submit()).rejects.toBeInstanceOf(AppPriceChanged);
    else await expect(submit()).rejects.toThrow();
    expect(writes()).toEqual([]);
    expect(pendingSubscription(checkout)).toBeUndefined();
  });

test("no saved source allows review, not a recurring charge even if a method appears later", async () => {
  const sources = state.mockState().paymentSources;
  state.mockState().paymentSources = sources.filter((row) => row.type === 19);
  const checkout = await prepareAppCheckout(await order(), null);
  expect(checkout.paymentSourceId).toBeNull();
  state.mockState().paymentSources = sources;
  await expect(new SubscriptionPurchase(checkout).submit(true)).rejects.toThrow();
  expect(writes()).toEqual([]);
});

test.each(["timeout", "wrong server", "wrong account", "wrong plan", "pending status"])("reopening after %s checks the actual app receipt without charging again", async (reason) => {
  const checkout = await prepareAppCheckout(await order(41), guildId);
  const purchase = new SubscriptionPurchase(checkout);
  service.request.mockImplementation((...args: Parameters<typeof request>) => {
    const response = request(...args);
    if (args[0] !== "POST" || args[1] !== root) return response;
    if (reason === "timeout") throw new Error("lost response");
    const receipt = structuredClone(current().appSubscriptions[0]);
    if (reason === "wrong server") receipt.metadata = { application_subscription_guild_id: G.pixel.id };
    if (reason === "wrong account") receipt.user_id = id(72);
    if (reason === "wrong plan") receipt.items[0].plan_id = id(32);
    if (reason === "pending status") receipt.status = 2;
    return { status: 200, body: receipt };
  });
  if (reason === "timeout") await expect(purchase.submit(true)).rejects.toThrow();
  else await purchase.submit(true);
  expect(purchase.state).toBe("pending");
  const pending = pendingSubscription(checkout);
  expect(pending).toBe(purchase);
  await expect(new SubscriptionPurchase(checkout).submit(true)).rejects.toThrow();
  const receipt = current().appSubscriptions[0];
  current().appSubscriptions = [{ ...receipt, metadata: { application_subscription_guild_id: G.pixel.id } }];
  await expect(purchase.verify()).rejects.toThrow();
  current().appSubscriptions = [receipt];
  await pending?.verify();
  expect(purchase.subscription?.id).toBe(receipt.id);
  expect(pendingSubscription(checkout)).toBeUndefined();
  expect(writes()).toHaveLength(1);
});

test("a new item on the active subscription prevents an upgrade from deleting it", async () => {
  const purchase = new SubscriptionPurchase(await prepareAppCheckout(await order(), null));
  await purchase.submit(true);
  const upgrade = new SubscriptionPurchase(await prepareAppCheckout(await order(44), null));
  current().appSubscriptions[0].items.push({ plan_id: id(204), quantity: 1 });
  await expect(upgrade.submit(true)).rejects.toThrow();
  expect(writes()).toHaveLength(1);
});
