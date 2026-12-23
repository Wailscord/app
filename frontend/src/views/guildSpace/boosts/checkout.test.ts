import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { emit } from "@/stores/dispatcher";
import { billingError, type InvoicePreview, type PaymentSource } from "@/views/billing/data";
import type { StripePaymentIntent } from "@/views/billing/isolatedStripeAPI";
import { assignBoostSlots, BoostCurrencyChanged, BoostPriceChanged, boostPurchaseCompleted, boostRecurringAmount, boostSubscriptionRestriction, prepareBoostCheckout, purchaseBoostSubscription, type BoostPlan, type BoostCheckout } from "./checkoutData";
import { BoostPurchaseTransaction, BoostSlotSettlement } from "./settlement";
import { boostSubscriptionItems, type BoostSubscription } from "./policy";
import type { BoostSlot } from "./model";

const service = vi.hoisted(() => ({ request: vi.fn(), confirmCardPayment: vi.fn(), confirmGiropayPayment: vi.fn(), createPaymentMethod: vi.fn(), openURL: vi.fn(), createStripe: vi.fn(), destroy: vi.fn(), readIntent: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: service, isMock: false, proxied: (url: string) => url }));
vi.mock("@/views/billing/isolatedStripe", () => ({ IsolatedStripe: { create: service.createStripe } }));
vi.mock("@/views/billing/isolatedStripeAPI", () => ({ readStripePaymentIntent: service.readIntent }));
vi.mock("@wailsio/runtime", () => ({ Browser: { OpenURL: service.openURL } }));
const guildId = G.lounge.id;
const boostPlan: BoostPlan = { id: "590665532894740483", sku_id: "590663762298667008", currency: "usd", price: 499, interval: 1, interval_count: 1 };
const nitroPlan: BoostPlan = { id: "511651880837840896", sku_id: "521847234246082599", currency: "usd", price: 999, interval: 1, interval_count: 1 };
let sources: PaymentSource[];
let subscriptions: BoostSubscription[];
let slots: BoostSlot[];
let total: number;
let responseStatus: number;
let writes: { method: string; path: string; body: Record<string, unknown> }[];
let lastPreview: Record<string, unknown>;
let renewalSubtotal: number;
let renewalItems: InvoicePreview["invoice_items"];
let contextPrices: boolean;
let plans: BoostPlan[];
let appliedLimit: number;
let invoiceCurrency: string;
let renewalTotal: number;
let authentication: boolean;
let authenticationCode: number;
let assignmentRejected: boolean;
let intentFailures: number;
let intentMerchant: string | undefined;
let authenticationRedirect: string | undefined;
let stripeIntent: StripePaymentIntent;
const stripeRedirect = "https://hooks.stripe.com/redirect/authenticate/src_boost";

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-18T10:00:00Z"));
  emit("READY", buildSnapshot(createState()));
  sources = [{ id: "card", type: 1, payment_gateway: 1, default: true, last_4: "4242" }];
  subscriptions = []; slots = []; total = 1098; responseStatus = 1; writes = []; lastPreview = {};
  renewalSubtotal = 998; renewalItems = undefined; contextPrices = true; plans = [boostPlan, nitroPlan]; appliedLimit = Infinity; invoiceCurrency = "usd";
  renewalTotal = 998; authentication = false; authenticationCode = 100047; assignmentRejected = false;
  service.destroy.mockReset();
  service.createStripe.mockReset().mockResolvedValue({ confirmCardPayment: service.confirmCardPayment, confirmGiropayPayment: service.confirmGiropayPayment, createPaymentMethod: service.createPaymentMethod, destroy: service.destroy });
  intentFailures = 0; intentMerchant = undefined; authenticationRedirect = undefined;
  stripeIntent = { id: "pi_boost", object: "payment_intent", status: "requires_payment_method" };
  service.readIntent.mockReset().mockImplementation(async () => stripeIntent);
  service.confirmGiropayPayment.mockReset().mockImplementation(async () => {
    stripeIntent = { id: "pi_boost", object: "payment_intent", status: "requires_action", next_action: { type: "redirect_to_url", redirect_to_url: { url: stripeRedirect } } };
    return { paymentIntent: { id: "pi_boost", status: "requires_action", next_action: { type: "redirect_to_url", redirect_to_url: { url: stripeRedirect } } } };
  });
  service.createPaymentMethod.mockReset().mockResolvedValue({ paymentMethod: { id: "bank-method" } });
  service.openURL.mockReset().mockResolvedValue(undefined);
  service.confirmCardPayment.mockReset().mockImplementation(async () => {
    stripeIntent = { id: "pi_boost", object: "payment_intent", status: "succeeded" };
    return { paymentIntent: { id: "pi_boost", status: "succeeded" } };
  });
  service.request.mockReset().mockImplementation(async (method: string, path: string, _query: unknown, body: Record<string, unknown>) => {
    if (method === "GET" && path === "/users/@me/billing/subscriptions") return { status: 200, body: subscriptions };
    if (method === "GET" && path.endsWith("/subscription-slots")) return { status: 200, body: slots };
    if (method === "GET" && path.endsWith("/payment-sources")) return { status: 200, body: sources };
    if (method === "GET" && path.includes("/payment-intents/payments/")) {
      if (intentFailures > 0) { intentFailures--; return { status: 503, body: { message: "Intent service unavailable" } }; }
      return { status: 200, body: { stripe_payment_intent_client_secret: "pi_boost_secret_test", payment_gateway_merchant_account_id: intentMerchant } };
    }
    if (method === "POST" && path.startsWith("/billing/popup-bridge/")) return { status: 200, body: { state: "return-state" } };
    if (method === "GET" && path.endsWith("/subscription-plans")) return { status: 200, body: plans.filter((plan) => path.includes(plan.sku_id)) };
    if (path.endsWith("/preview")) {
      lastPreview = body;
      const invoice: InvoicePreview = { total: body.renewal ? renewalTotal : total, subtotal: body.renewal ? renewalSubtotal : 998, tax: body.renewal ? renewalTotal - renewalSubtotal : 100, tax_inclusive: false, currency: invoiceCurrency,
        invoice_items: body.renewal ? renewalItems : undefined,
        subscription_period_start: "2026-12-18T10:00:00Z", subscription_period_end: "2027-01-18T10:00:00Z",
        checkout_context: { available_plans: contextPrices ? plans.map((plan) => ({ id: plan.id, price: { amount: plan.price, currency: plan.currency } })) : undefined,
          payment_sources: sources.map((source) => ({ id: source.id, enabled: !source.invalid })) } };
      return { status: 200, body: invoice };
    }
    if (method === "POST" || method === "PATCH") {
      writes.push({ method, path, body });
      if (authentication) return { status: 400, body: { code: authenticationCode, message: "Authentication required", payment_id: "payment", adyen_redirect_url: authenticationRedirect } };
      const subscription: BoostSubscription = { id: method === "PATCH" ? path.slice(path.lastIndexOf("/") + 1) : "server-issued-subscription", user_id: ME.id, type: 1, status: responseStatus, currency: body.currency as string, payment_source_id: body.payment_source_id as string,
        items: body.items as BoostSubscription["items"], current_period_start: "2026-12-18T10:00:00Z", current_period_end: "2027-01-18T10:00:00Z" };
      subscriptions = [subscription];
      return { status: 200, body: subscription };
    }
    if (method === "PUT" && path === `/guilds/${guildId}/premium/subscriptions`) {
      writes.push({ method, path, body });
      if (assignmentRejected) return { status: 400, body: { code: 50035, message: "Assignment not ready" } };
      const ids = body.user_premium_guild_subscription_slot_ids as string[];
      for (let index = 0; index < Math.min(ids.length, appliedLimit); index++) {
        const slot = slots.find((slot) => slot.id === ids[index]);
        if (slot) slot.premium_guild_subscription = { id: `applied-${slot.id}`, guild_id: guildId, ended: false, pause_ends_at: null };
      }
      return { status: 200, body: [] };
    }
    throw new Error(`Unexpected API request: ${method} ${path}`);
  });
});
afterEach(() => { emit("LOGOUT", {}); vi.useRealTimers(); });

test.each([
  [100150, "This purchase would put you over your monthly spending cap. Ask your guardian to increase it, or try again next month."],
  [100151, "This purchase would put you over your monthly spending cap. Ask your guardian to increase it, or try again next month."],
  [100166, "Purchases are currently unavailable for your account due to regional age requirements."],
] as const)("boost restriction %s cannot create or assign subscription slots", async (code, message) => {
  const checkout = await prepareBoostCheckout(guildId, ME.id, 2, 2);
  authentication = true; authenticationCode = code;
  const purchase = new BoostPurchaseTransaction(checkout);
  const failure = await purchase.submit(true).catch((error: unknown) => error);
  expect(failure).toMatchObject({ code, status: 400 });
  expect(billingError(failure)).toBe(message);
  expect(purchase.state).toBe("review");
  expect(subscriptions).toEqual([]);
  expect(slots).toEqual([]);
  expect(writes).toHaveLength(1);
  expect(writes[0].path).toBe("/users/@me/billing/subscriptions");
  expect(writes[0].body).toMatchObject({ expected_invoice_price: { amount: 1098, currency: "usd" } });
  expect(service.confirmCardPayment).not.toHaveBeenCalled();
});

const activeSubscription = (): BoostSubscription => ({ id: "active-nitro", user_id: ME.id, type: 1, status: 1, currency: "usd", payment_source_id: "card", current_period_start: "2026-12-01T10:00:00Z",
  current_period_end: "2027-01-01T10:00:00Z", items: [{ id: "nitro-item", plan_id: nitroPlan.id, quantity: 1 }, { id: "boost-item", plan_id: boostPlan.id, quantity: 4 }] });

function finishAuthenticatedPurchase(checkout: BoostCheckout) {
  const subscription = { ...activeSubscription(), id: "authenticated-subscription", currency: checkout.invoice.currency,
    payment_source_id: checkout.paymentSourceId, items: checkout.items };
  subscriptions = [subscription];
  for (let index = 0; index < checkout.quantity; index++) slots.push({ id: `authenticated-slot-${index}`, subscription_id: subscription.id, canceled: false, premium_guild_subscription: null });
  stripeIntent = { id: "pi_boost", object: "payment_intent", status: "succeeded" };
  return { paymentIntent: { id: "pi_boost", status: "succeeded" } };
}

test("review never charges, and confirmation submits server tax and subscription quantities", async () => {
  const checkout = await prepareBoostCheckout(guildId, ME.id, 2);
  expect(writes).toEqual([]);
  const subscription = await purchaseBoostSubscription(checkout, true);
  expect(boostPurchaseCompleted(subscription, checkout)).toBe(true);
  expect(writes).toEqual([{ method: "POST", path: "/users/@me/billing/subscriptions", body: expect.objectContaining({
    items: [{ plan_id: boostPlan.id, quantity: 2 }], payment_source_id: "card", payment_source_token: null,
    expected_invoice_price: { amount: 1098, currency: "usd" }, expected_renewal_price: { amount: 998, currency: "usd" },
  }) }]);
});

test("the final charge refuses a changed invoice until the user reviews and consents again", async () => {
  const checkout = await prepareBoostCheckout(guildId, ME.id, 2);
  total = 1198;
  await expect(purchaseBoostSubscription(checkout, true)).rejects.toBeInstanceOf(BoostPriceChanged);
  expect(writes).toEqual([]);
});

test("a recurring subtotal change requires review even when the tax offsets it and the final total is unchanged", async () => {
  renewalSubtotal = 900;
  const checkout = await prepareBoostCheckout(guildId, ME.id, 2);
  renewalSubtotal = 950;
  await expect(purchaseBoostSubscription(checkout, true)).rejects.toBeInstanceOf(BoostPriceChanged);
  expect(writes).toEqual([]);
});

test("recurring plan disclosure is pinned separately from offsetting credits, subtotal and catalog price", async () => {
  renewalSubtotal = 900;
  renewalItems = [{ subscription_plan_id: boostPlan.id, amount: 998, quantity: 2 }, { subscription_plan_id: null, amount: -98, quantity: 1 }];
  const checkout = await prepareBoostCheckout(guildId, ME.id, 2);
  expect(boostRecurringAmount(checkout)).toBe(998);
  renewalItems = [{ subscription_plan_id: boostPlan.id, amount: 1098, quantity: 2 }, { subscription_plan_id: null, amount: -198, quantity: 1 }];
  await expect(purchaseBoostSubscription(checkout, true)).rejects.toBeInstanceOf(BoostPriceChanged);
  expect(writes).toEqual([]);
});

test("a subscription currency change cannot initialize a payment in a currency absent from the reviewed invoices", async () => {
  subscriptions = [activeSubscription()];
  sources[0] = { ...sources[0], type: 3 };
  const checkout = await prepareBoostCheckout(guildId, ME.id, 2);
  subscriptions = [{ ...activeSubscription(), currency: "eur" }];
  await expect(purchaseBoostSubscription(checkout, true)).rejects.toBeInstanceOf(BoostCurrencyChanged);
  expect(service.confirmCardPayment).not.toHaveBeenCalled();
  expect(writes).toEqual([]);
});

test.each([
  ["511651856145973248", 1, "590665532894740483"],
  ["511651860671627264", 2, "590665538238152709"],
] as const)("legacy plan %s resolves its actual SKU and boost interval", async (planId, interval, addonId) => {
  const legacy: BoostPlan = { ...nitroPlan, id: planId, sku_id: "521842865731534868", interval };
  plans = [{ ...boostPlan, id: addonId, interval }, legacy];
  subscriptions = [{ ...activeSubscription(), items: [{ plan_id: legacy.id, quantity: 1 }] }];
  const checkout = await prepareBoostCheckout(guildId, ME.id, 2);
  expect(checkout.plan.id).toBe(addonId);
  expect(checkout.items).toEqual([{ plan_id: planId, quantity: 1 }, { plan_id: addonId, quantity: 2 }]);
});

test.each([
  ["511651871736201216", "521846918637420545", false],
  ["978380692553465866", "978380684370378762", false],
  ["1432523012455792640", "521847234246082599", true],
  ["511651856145973248", "521842865731534868", true],
] as const)("fallback renewal pricing gives plan %s only its captured discount", async (planId, skuId, discounted) => {
  const price = (amount: number) => ({ country_prices: { prices: [{ amount, currency: "usd" }] }, payment_source_prices: {} });
  const base: BoostPlan = { ...nitroPlan, id: planId, sku_id: skuId, prices: { "0": price(999) } };
  plans = [{ ...boostPlan, prices: { "0": price(499), "3": price(349) } }, base];
  contextPrices = false;
  subscriptions = [{ ...activeSubscription(), items: [{ plan_id: base.id, quantity: 1 }, { plan_id: boostPlan.id, quantity: 4 }] }];
  const amount = 999 + 6 * (discounted ? 349 : 499);
  renewalSubtotal = renewalTotal = amount;
  const checkout = await prepareBoostCheckout(guildId, ME.id, 2);
  await purchaseBoostSubscription(checkout, true);
  expect(writes[0].body.expected_renewal_price).toEqual({ amount, currency: "usd" });
});

test("external restrictions identify the native gateway; only ACOM uses the iOS-only copy", () => {
  expect(boostSubscriptionRestriction({ ...activeSubscription(), payment_gateway: 4 })).toContain("Google");
  expect(boostSubscriptionRestriction({ ...activeSubscription(), payment_gateway: 4 })).not.toContain("iOS");
  expect(boostSubscriptionRestriction({ ...activeSubscription(), payment_gateway: 3 })).toContain("Apple");
  expect(boostSubscriptionRestriction({ ...activeSubscription(), payment_gateway: 9 })).toContain("iOS");
});

test("consent, a removed source, and an invalidated source each stop a charge", async () => {
  const checkout = await prepareBoostCheckout(guildId, ME.id, 2);
  await expect(purchaseBoostSubscription(checkout, false)).rejects.toThrow();
  sources = [];
  await expect(purchaseBoostSubscription(checkout, true)).rejects.toThrow();
  sources = [{ id: "card", type: 1, payment_gateway: 1, invalid: true }];
  await expect(purchaseBoostSubscription(checkout, true)).rejects.toThrow();
  expect(writes).toEqual([]);
});

test("a reviewed checkout cannot be reused after logging back into the same account", async () => {
  const checkout = await prepareBoostCheckout(guildId, ME.id, 2);
  emit("LOGOUT", {}); emit("READY", buildSnapshot(createState()));
  await expect(purchaseBoostSubscription(checkout, true)).rejects.toMatchObject({ name: "AbortError" });
  expect(writes).toEqual([]);
});

test("existing Nitro is retained and paid boost quantities increase rather than replacing base subscription items", () => {
  const active = activeSubscription();
  expect(boostSubscriptionItems(active, boostPlan, 2)).toEqual([{ id: "nitro-item", plan_id: nitroPlan.id, quantity: 1 }, { id: "boost-item", plan_id: boostPlan.id, quantity: 6 }]);
  expect(boostSubscriptionItems({ ...active, status: 3 }, boostPlan, 2)).toEqual([{ id: "nitro-item", plan_id: nitroPlan.id, quantity: 1 }, { id: "boost-item", plan_id: boostPlan.id, quantity: 2 }]);
});

test("an existing premium payment source stays locked, and pending or external subscriptions cannot be silently changed", async () => {
  subscriptions = [activeSubscription()];
  sources.push({ id: "other-card", type: 1, payment_gateway: 1 });
  await expect(prepareBoostCheckout(guildId, ME.id, 2, 2, "other-card")).rejects.toThrow();
  subscriptions[0] = { ...activeSubscription(), renewal_mutations: { items: [] } };
  await expect(prepareBoostCheckout(guildId, ME.id, 2)).rejects.toThrow();
  subscriptions[0] = { ...activeSubscription(), payment_gateway: 3 };
  await expect(prepareBoostCheckout(guildId, ME.id, 2)).rejects.toThrow();
  expect(writes).toEqual([]);
});

test("foreign gift and unpaid subscriptions cannot become the account's active billing subscription", async () => {
  subscriptions = [{ ...activeSubscription(), user_id: "another-account" }, { ...activeSubscription(), id: "unpaid", status: 0 }];
  const checkout = await prepareBoostCheckout(guildId, ME.id, 2);
  expect(checkout.active).toBeNull();
  expect(checkout.items).toEqual([{ plan_id: boostPlan.id, quantity: 2 }]);
});

test("same-account session replacement during billing load prevents stale invoice requests", async () => {
  service.request.mockImplementationOnce(async () => { emit("READY", buildSnapshot(createState())); return { status: 200, body: [] }; });
  await expect(prepareBoostCheckout(guildId, ME.id, 2)).rejects.toThrow();
  expect(lastPreview).toEqual({});
  expect(writes).toEqual([]);
});

test("same-account session replacement during slot refresh prevents assignment", async () => {
  service.request.mockImplementationOnce(async () => {
    emit("READY", buildSnapshot(createState()));
    return { status: 200, body: [{ id: "slot", subscription_id: "subscription", canceled: false, premium_guild_subscription: null }] };
  });
  await expect(assignBoostSlots(guildId, ME.id, ["slot"])).rejects.toThrow();
  expect(writes).toEqual([]);
});

test("completion requires the billing owner, exact purchased quantities, and an eligible server status", async () => {
  const checkout = await prepareBoostCheckout(guildId, ME.id, 2);
  const completed = { ...activeSubscription(), items: checkout.items, status: 8, pause_reason: 3 };
  expect(boostPurchaseCompleted(completed, checkout)).toBe(true);
  expect(boostPurchaseCompleted({ ...completed, pause_reason: 2 }, checkout)).toBe(false);
  expect(boostPurchaseCompleted({ ...completed, user_id: "another-account" }, checkout)).toBe(false);
  expect(boostPurchaseCompleted({ ...completed, items: [{ plan_id: boostPlan.id, quantity: 1 }] }, checkout)).toBe(false);
});

test("native pause exceptions allow fractional/deferred updates but not ordinary pauses or Google billing", () => {
  expect(boostSubscriptionRestriction({ ...activeSubscription(), status: 8, pause_reason: 3 })).toBeNull();
  expect(boostSubscriptionRestriction({ ...activeSubscription(), status: 8, pause_reason: 4 })).toBeNull();
  expect(boostSubscriptionRestriction({ ...activeSubscription(), status: 8, pause_reason: 2 })).not.toBeNull();
  expect(boostSubscriptionRestriction({ ...activeSubscription(), payment_gateway: 4 })).not.toBeNull();
  expect(boostSubscriptionRestriction({ ...activeSubscription(), payment_gateway: 6 })).toBeNull();
});

test("an unpaid server response remains pending and cannot count as completed boosting", async () => {
  const checkout = await prepareBoostCheckout(guildId, ME.id, 2);
  responseStatus = 0;
  const subscription = await purchaseBoostSubscription(checkout, true);
  expect(boostPurchaseCompleted(subscription, checkout)).toBe(false);
  expect(slots).toEqual([]);
});

test("a fresh cooldown check rejects a stale selected slot and successful assignment requests no automatic powerup activation", async () => {
  slots = [{ id: "slot", subscription_id: "paid", canceled: false, premium_guild_subscription: null, cooldown_ends_at: new Date().toISOString() }];
  await expect(assignBoostSlots(guildId, ME.id, ["slot"])).rejects.toThrow();
  expect(writes).toEqual([]);
  slots[0].cooldown_ends_at = null;
  await assignBoostSlots(guildId, ME.id, ["slot"]);
  expect(writes).toEqual([{ method: "PUT", path: `/guilds/${guildId}/premium/subscriptions`, body: { user_premium_guild_subscription_slot_ids: ["slot"], disable_powerup_auto_apply: true } }]);
});

test("a purchase waits for its exact disclosed old-plus-new allocation and never sweeps unrelated slots", async () => {
  slots = [{ id: "reviewed-free", subscription_id: "prior", canceled: false, premium_guild_subscription: null }];
  const checkout = await prepareBoostCheckout(guildId, ME.id, 2, 1);
  const transaction = new BoostPurchaseTransaction(checkout);
  await expect(transaction.submit(true)).rejects.toThrow();
  expect(transaction.state).toBe("pending");
  expect(writes.filter((write) => write.method === "PUT")).toEqual([]);
  slots.push({ id: "unrelated-new", subscription_id: "other-purchase", canceled: false, premium_guild_subscription: null });
  await expect(transaction.verify()).rejects.toThrow();
  expect(writes.filter((write) => write.method === "PUT")).toEqual([]);
  slots.push({ id: "purchased", subscription_id: "server-issued-subscription", canceled: false, premium_guild_subscription: null });
  await transaction.verify();
  expect(transaction.state).toBe("complete");
  expect(writes.filter((write) => write.method === "PUT").map((write) => write.body.user_premium_guild_subscription_slot_ids)).toEqual([["reviewed-free", "purchased"]]);
  expect(slots.find((slot) => slot.id === "unrelated-new")?.premium_guild_subscription).toBeNull();
});

test("old slots that become available later cannot substitute for the purchased slots", async () => {
  subscriptions = [activeSubscription()];
  slots = [
    { id: "disclosed", subscription_id: "prior", canceled: false, premium_guild_subscription: null },
    { id: "old-cooldown", subscription_id: "active-nitro", canceled: false, premium_guild_subscription: null, cooldown_ends_at: "2026-12-19T10:00:00Z" },
  ];
  const checkout = await prepareBoostCheckout(guildId, ME.id, 2, 1);
  const transaction = new BoostPurchaseTransaction(checkout);
  await expect(transaction.submit(true)).rejects.toThrow();
  slots[1].cooldown_ends_at = null;
  await expect(transaction.verify()).rejects.toThrow();
  expect(writes.filter((write) => write.method === "PUT")).toEqual([]);
  slots.push({ id: "new-addon", subscription_id: "active-nitro", canceled: false, premium_guild_subscription: null });
  await transaction.verify();
  expect(transaction.state).toBe("complete");
  expect(slots[1].premium_guild_subscription).toBeNull();
  expect(writes.find((write) => write.method === "PUT")?.body.user_premium_guild_subscription_slot_ids).toEqual(["disclosed", "new-addon"]);
});

test("ambiguous concurrent slot grants cannot be assigned without identifying the reviewed allocation", async () => {
  const checkout = await prepareBoostCheckout(guildId, ME.id, 1, 1);
  const transaction = new BoostPurchaseTransaction(checkout);
  await expect(transaction.submit(true)).rejects.toThrow();
  slots = ["one", "another-purchase"].map((id) => ({ id, subscription_id: "server-issued-subscription", canceled: false, premium_guild_subscription: null }));
  await expect(transaction.verify()).rejects.toThrow();
  expect(transaction.state).toBe("pending");
  expect(writes.filter((write) => write.method === "PUT")).toEqual([]);
});

test("partial slot delivery and partial assignment remain pending; reconciliation applies only the pinned remainder", async () => {
  const checkout = await prepareBoostCheckout(guildId, ME.id, 2, 2);
  const transaction = new BoostPurchaseTransaction(checkout);
  await expect(transaction.submit(true)).rejects.toThrow();
  slots.push({ id: "one", subscription_id: "server-issued-subscription", canceled: false, premium_guild_subscription: null });
  await expect(transaction.verify()).rejects.toThrow();
  expect(writes.filter((write) => write.method === "PUT")).toEqual([]);
  slots.push({ id: "two", subscription_id: "server-issued-subscription", canceled: false, premium_guild_subscription: null });
  appliedLimit = 1;
  await expect(transaction.verify()).rejects.toThrow();
  expect(transaction.state).toBe("pending");
  slots.push({ id: "later-unrelated", subscription_id: "server-issued-subscription", canceled: false, premium_guild_subscription: null });
  appliedLimit = Infinity;
  await transaction.verify();
  expect(transaction.state).toBe("complete");
  expect(writes.filter((write) => write.method === "POST")).toHaveLength(1);
  expect(writes.filter((write) => write.method === "PUT").map((write) => write.body.user_premium_guild_subscription_slot_ids)).toEqual([["one", "two"], ["two"]]);
  expect(slots.find((slot) => slot.id === "later-unrelated")?.premium_guild_subscription).toBeNull();
});

test("an accepted assignment response is not enough to complete without observed assigned slots", async () => {
  slots = [{ id: "free", subscription_id: "prior", canceled: false, premium_guild_subscription: null }];
  const settlement = new BoostSlotSettlement(guildId, ME.id);
  appliedLimit = 0;
  await expect(settlement.finish(undefined, undefined, ["free"])).rejects.toThrow();
  expect(slots[0].premium_guild_subscription).toBeNull();
  appliedLimit = Infinity;
  await settlement.finish(undefined, undefined);
  expect(slots[0].premium_guild_subscription).toMatchObject({ guild_id: guildId, ended: false });
});

test("assignment rejection after successful billing cannot send a paid user back to a second charge", async () => {
  const checkout = await prepareBoostCheckout(guildId, ME.id, 1, 1);
  const transaction = new BoostPurchaseTransaction(checkout);
  await expect(transaction.submit(true)).rejects.toThrow();
  slots.push({ id: "purchased", subscription_id: "server-issued-subscription", canceled: false, premium_guild_subscription: null });
  assignmentRejected = true;
  await expect(transaction.verify()).rejects.toThrow();
  expect(transaction.state).toBe("pending");
  await expect(transaction.submit(true)).rejects.toThrow();
  expect(writes.filter((write) => write.method === "POST")).toHaveLength(1);
});

test.each([100029, 100047])("definitive failed authentication %s returns to review without pretending a subscription exists", async (code) => {
  authenticationCode = code;
  const checkout = await prepareBoostCheckout(guildId, ME.id, 1, 1);
  authentication = true;
  service.confirmCardPayment.mockResolvedValueOnce({ error: { type: "card_error", message: "Authentication declined" } });
  const transaction = new BoostPurchaseTransaction(checkout);
  await expect(transaction.submit(true)).rejects.toThrow("Authentication declined");
  expect(transaction.state).toBe("review");
  expect(subscriptions).toEqual([]);
  await expect(transaction.submit(false)).rejects.toThrow();
  expect(writes).toHaveLength(1);
});

test.each(["intent", "bank-intent", "stripe"] as const)("Retry recovers a failed %s initialization using the retained payment challenge, without purchasing again", async (failure) => {
  if (failure === "bank-intent") {
    sources = [{ id: "bank", type: 3, payment_gateway: 1, default: true, billing_address: { name: "Buyer", country: "DE" } }];
    invoiceCurrency = "eur"; plans = plans.map((plan) => ({ ...plan, currency: "eur" }));
  }
  const checkout = await prepareBoostCheckout(guildId, ME.id, 1, 1);
  authentication = true;
  if (failure !== "stripe") intentFailures = 1;
  else {
    intentMerchant = "1527736866177024000";
    service.createStripe.mockRejectedValueOnce(new Error("Stripe initialization unavailable"));
  }
  const confirm = failure === "bank-intent" ? service.confirmGiropayPayment : service.confirmCardPayment;
  confirm.mockImplementationOnce(async () => finishAuthenticatedPurchase(checkout));
  const transaction = new BoostPurchaseTransaction(checkout);
  await expect(transaction.submit(true)).rejects.toThrow();
  expect(transaction.state).toBe("pending");
  expect(confirm).not.toHaveBeenCalled();
  await transaction.verify();
  expect(transaction.state).toBe("complete");
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(writes.filter((write) => write.method === "POST")).toHaveLength(1);
  expect(slots[0].premium_guild_subscription).toMatchObject({ guild_id: guildId, ended: false });
});

test("authoritative completion can reconcile an initialization failure without retrying an obsolete challenge", async () => {
  const checkout = await prepareBoostCheckout(guildId, ME.id, 1, 1);
  authentication = true; intentFailures = 1;
  const transaction = new BoostPurchaseTransaction(checkout);
  await expect(transaction.submit(true)).rejects.toThrow();
  finishAuthenticatedPurchase(checkout);
  intentFailures = 10;
  await transaction.verify();
  expect(transaction.state).toBe("complete");
  expect(service.confirmCardPayment).not.toHaveBeenCalled();
  expect(writes.filter((write) => write.method === "POST")).toHaveLength(1);
});

test("Retry preserves a server redirect after browser initialization failure, then polls without reopening it", async () => {
  const checkout = await prepareBoostCheckout(guildId, ME.id, 1, 1);
  authentication = true; authenticationRedirect = "https://payments.example.invalid/server-authorize";
  service.openURL.mockRejectedValueOnce(new Error("Browser initialization unavailable"));
  const transaction = new BoostPurchaseTransaction(checkout);
  await expect(transaction.submit(true)).rejects.toThrow("Browser initialization unavailable");
  expect(transaction.state).toBe("pending");
  await expect(transaction.verify()).rejects.toThrow();
  expect(service.openURL).toHaveBeenCalledTimes(2);
  expect(service.openURL).toHaveBeenLastCalledWith(authenticationRedirect);
  await expect(transaction.verify()).rejects.toThrow();
  expect(service.openURL).toHaveBeenCalledTimes(2);
  expect(service.confirmCardPayment).not.toHaveBeenCalled();
  expect(writes.filter((write) => write.method === "POST")).toHaveLength(1);
});

test("a Stripe-created redirect survives browser failure without replaying confirmation or purchase", async () => {
  sources = [{ id: "bank", type: 3, payment_gateway: 1, default: true, billing_address: { name: "Buyer", country: "DE" } }];
  invoiceCurrency = "eur"; plans = plans.map((plan) => ({ ...plan, currency: "eur" }));
  const checkout = await prepareBoostCheckout(guildId, ME.id, 1, 1);
  authentication = true;
  service.openURL.mockRejectedValueOnce(new Error("Browser initialization unavailable"));
  const transaction = new BoostPurchaseTransaction(checkout);
  await expect(transaction.submit(true)).rejects.toThrow("Browser initialization unavailable");
  await expect(transaction.verify()).rejects.toThrow();
  expect(service.openURL).toHaveBeenCalledTimes(2);
  expect(service.confirmGiropayPayment).toHaveBeenCalledTimes(1);
  await expect(transaction.verify()).rejects.toThrow();
  expect(service.openURL).toHaveBeenCalledTimes(2);
  expect(service.confirmGiropayPayment).toHaveBeenCalledTimes(1);
  expect(writes.filter((write) => write.method === "POST")).toHaveLength(1);
});

test("trusted intent verification recovers after confirmation without replaying the charge or bank confirmation", async () => {
  sources = [{ id: "bank", type: 3, payment_gateway: 1, default: true, billing_address: { name: "Buyer", country: "DE" } }];
  invoiceCurrency = "eur"; plans = plans.map((plan) => ({ ...plan, currency: "eur" }));
  const checkout = await prepareBoostCheckout(guildId, ME.id, 1, 1);
  authentication = true;
  service.readIntent.mockImplementationOnce(async () => stripeIntent).mockRejectedValueOnce(new Error("Stripe read unavailable"));
  const transaction = new BoostPurchaseTransaction(checkout);
  await expect(transaction.submit(true)).rejects.toThrow();
  expect(transaction.state).toBe("pending");
  expect(service.openURL).not.toHaveBeenCalled();
  await expect(transaction.submit(true)).rejects.toThrow();
  service.openURL.mockImplementationOnce(async () => { finishAuthenticatedPurchase(checkout); });
  await transaction.verify();
  expect(transaction.state).toBe("complete");
  expect(service.openURL).toHaveBeenLastCalledWith(stripeRedirect);
  expect(service.confirmGiropayPayment).toHaveBeenCalledTimes(1);
  expect(writes.filter((write) => write.method === "POST")).toHaveLength(1);
});

test.each(["canceled", "requires_payment_method"])("redirect-method terminal state %s returns the consumer to review, not endless pending", async (status) => {
  sources = [{ id: "bank", type: 3, payment_gateway: 1, default: true, billing_address: { name: "Buyer", country: "DE" } }];
  invoiceCurrency = "eur"; plans = plans.map((plan) => ({ ...plan, currency: "eur" }));
  const checkout = await prepareBoostCheckout(guildId, ME.id, 1, 1);
  authentication = true;
  service.confirmGiropayPayment.mockImplementationOnce(async () => {
    stripeIntent = { id: "pi_boost", object: "payment_intent", status };
    return { paymentIntent: { id: "pi_boost", status } };
  });
  const transaction = new BoostPurchaseTransaction(checkout);
  await expect(transaction.submit(true)).rejects.toThrow();
  expect(transaction.state).toBe("review");
  expect(service.openURL).not.toHaveBeenCalled();
  expect(writes.filter((write) => write.method === "POST")).toHaveLength(1);
});

test("uncertain authentication stays pending and reconciliation never submits another charge", async () => {
  const checkout = await prepareBoostCheckout(guildId, ME.id, 1, 1);
  authentication = true;
  service.confirmCardPayment.mockRejectedValueOnce(new TypeError("Processor connection lost"));
  const transaction = new BoostPurchaseTransaction(checkout);
  await expect(transaction.submit(true)).rejects.toThrow("Processor connection lost");
  expect(transaction.state).toBe("pending");
  await expect(transaction.verify()).rejects.toThrow();
  await expect(transaction.submit(true)).rejects.toThrow();
  expect(service.confirmCardPayment).toHaveBeenCalledTimes(1);
  expect(writes).toHaveLength(1);
});

test("an unverified account cannot purchase or assign boost slots", async () => {
  emit("USER_UPDATE", { ...ME, verified: false });
  await expect(prepareBoostCheckout(guildId, ME.id, 2)).rejects.toThrow();
  await expect(assignBoostSlots(guildId, ME.id, ["slot"])).rejects.toThrow();
  expect(writes).toEqual([]);
});

test("renewal previews do not consume entitlements", async () => {
  await prepareBoostCheckout(guildId, ME.id, 2);
  expect(lastPreview).toMatchObject({ renewal: true, apply_entitlements: false });
});
