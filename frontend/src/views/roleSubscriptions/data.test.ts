import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { emit } from "@/stores/dispatcher";
import { activeRoleSubscription, loadRoleSubscriptions, prepareRoleCheckout, purchaseRoleSubscription, roleTrialPeriod, RolePriceChanged, type ListingGroup, type RoleSubscription } from "./data";
import { billingError, type InvoicePreview } from "../billing/data";
import { pendingSubscription, SubscriptionPurchase } from "../billing/subscriptionSettlement";

const service = vi.hoisted(() => ({ request: vi.fn(), createStripe: vi.fn(), confirmCardPayment: vi.fn(), readStripePaymentIntent: vi.fn(), destroy: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, isMock: false, proxied: (url: string) => url }));
vi.mock("@/views/billing/isolatedStripe", () => ({ IsolatedStripe: { create: service.createStripe } }));
vi.mock("@/views/billing/isolatedStripeAPI", () => ({ readStripePaymentIntent: service.readStripePaymentIntent }));
const guildId = G.lounge.id;
const listingId = "77";
let group: ListingGroup;
let subscriptions: RoleSubscription[];
let writes: { method: string; path: string; body: Record<string, unknown> }[];
let invoiceAmount: number;
let purchaseFailure: { code: number; payment_id: string } | undefined;
let restrictions: string[];
const purchasedSubscription = (): RoleSubscription => ({ id: "90", type: 2, status: 1, currency: "usd",
  current_period_start: "2026-12-17T10:00:00Z", current_period_end: "2027-01-17T10:00:00Z", items: [{ plan_id: "78", quantity: 1 }] });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-17T10:00:00Z"));
  emit("READY", buildSnapshot(createState()));
  emit("GUILD_UPDATE", { id: guildId, features: ["CREATOR_MONETIZABLE"] });
  group = { id: "70", subscription_listings: [{ id: listingId, name: "Supporter", description: "Member benefits", application_id: "72", role_id: "73", published: true,
    subscription_plans: [{ id: "78", sku_id: "79", price: 1000, currency: "usd", interval: 1, interval_count: 1 }], role_benefits: { benefits: [] } }] };
  subscriptions = []; writes = []; invoiceAmount = 1100; purchaseFailure = undefined; restrictions = [];
  service.destroy.mockReset();
  service.readStripePaymentIntent.mockReset().mockRejectedValue(new Error("No authoritative terminal failure"));
  service.createStripe.mockReset().mockResolvedValue({ confirmCardPayment: service.confirmCardPayment, destroy: service.destroy });
  service.confirmCardPayment.mockReset().mockImplementation(async () => {
    subscriptions = [purchasedSubscription()];
    return { paymentIntent: { id: "pi_role", status: "succeeded" } };
  });
  service.request.mockReset().mockImplementation(async (method: string, path: string, _query: unknown, body: Record<string, unknown>) => {
    let result: unknown;
    if (method === "GET" && path.endsWith("/group-listings")) result = [group];
    else if (method === "GET" && path.endsWith("/settings")) result = { description: "Support the server" };
    else if (method === "GET" && path.endsWith("/trials")) result = [];
    else if (method === "GET" && path.endsWith("/restrictions")) result = { restrictions };
    else if (method === "GET" && path.endsWith("/payment-sources")) result = [{ id: "80", type: 1, payment_gateway: 1, default: true, last_4: "4242", brand: "Visa" }];
    else if (method === "GET" && path.endsWith("/subscriptions")) result = subscriptions;
    else if (method === "GET" && path.includes("/payment-intents/payments/")) result = { stripe_payment_intent_client_secret: "pi_role_secret_authentication" };
    else if (path.endsWith("/preview")) result = { total: invoiceAmount, subtotal: 1000, tax: invoiceAmount - 1000, currency: "usd", tax_inclusive: false,
      subscription_period_start: "2026-12-17T10:00:00Z", subscription_period_end: "2027-01-17T10:00:00Z",
      checkout_context: { available_plans: [{ id: "78", price: { amount: 1000, currency: "usd" } }] },
    } satisfies InvoicePreview;
    else if (method === "POST" && path.endsWith("/subscriptions") || method === "PATCH" && path.startsWith("/users/@me/billing/subscriptions/")) {
      writes.push({ method, path, body });
      if (purchaseFailure) return { status: 400, body: { ...purchaseFailure, message: "Confirmation required" } };
      const purchased = purchasedSubscription();
      subscriptions.push(purchased); result = purchased;
    } else throw new Error(`Unexpected fake API request ${method} ${path}`);
    return { status: 200, body: result };
  });
});
afterEach(() => { emit("LOGOUT", {}); vi.useRealTimers(); });

test.each([
  [3, 7, "1 Week"], [3, 14, "2 Weeks"], [3, 3, "3 Days"], [1, 2, "2 Months"], [2, 1, "1 Year"],
] as const)("trial banner formats native interval %s count %s", (interval, count, expected) => {
  expect(roleTrialPeriod({ interval, interval_count: count })).toBe(expected);
});

test("browsing and reviewing do not purchase, and final confirmation carries reviewed tax and renewal prices", async () => {
  await loadRoleSubscriptions(guildId, ME.id);
  const checkout = await prepareRoleCheckout(guildId, ME.id, listingId);
  expect(writes).toEqual([]);
  await expect(purchaseRoleSubscription(checkout, false)).rejects.toThrow("Terms");
  expect(writes).toEqual([]);
  const subscription = await purchaseRoleSubscription(checkout, true);
  expect(subscription.id).toBe("90");
  expect(writes).toHaveLength(1);
  expect(writes[0].body).toMatchObject({ payment_source_id: "80", items: [{ plan_id: "78", quantity: 1 }], expected_invoice_price: { amount: 1100, currency: "usd" }, expected_renewal_price: { amount: 1000, currency: "usd" } });
  expect(subscriptions[0].items).toEqual([{ plan_id: "78", quantity: 1 }]);
});

test.each([
  [100150, "This purchase would put you over your monthly spending cap. Ask your guardian to increase it, or try again next month."],
  [100151, "This purchase would put you over your monthly spending cap. Ask your guardian to increase it, or try again next month."],
  [100166, "Purchases are currently unavailable for your account due to regional age requirements."],
] as const)("role subscription restriction %s remains a server failure and releases the purchase", async (code, message) => {
  const checkout = await prepareRoleCheckout(guildId, ME.id, listingId);
  purchaseFailure = { code, payment_id: "offline-failure" };
  const purchase = new SubscriptionPurchase(checkout);
  const failure = await purchase.submit(true).catch((error: unknown) => error);
  expect(failure).toMatchObject({ code, status: 400 });
  expect(billingError(failure)).toBe(message);
  expect(purchase.state).toBe("review");
  expect(purchase.subscription).toBeUndefined();
  expect(pendingSubscription(checkout)).toBeUndefined();
  expect(subscriptions).toEqual([]);
  expect(writes).toHaveLength(1);
  expect(writes[0].body).toMatchObject({ expected_invoice_price: { amount: 1100, currency: "usd" } });
  expect(service.confirmCardPayment).not.toHaveBeenCalled();
});
test("a changed tax total requires a fresh review and cannot silently charge the new amount", async () => {
  const checkout = await prepareRoleCheckout(guildId, ME.id, listingId);
  invoiceAmount = 1200;
  await expect(purchaseRoleSubscription(checkout, true)).rejects.toBeInstanceOf(RolePriceChanged);
  expect(writes).toEqual([]);
  expect(subscriptions).toEqual([]);
});

test.each(["unpublished", "pending", "restricted", "left", "account"])("confirmation rechecks %s state after review", async (change) => {
  const checkout = await prepareRoleCheckout(guildId, ME.id, listingId);
  if (change === "unpublished") group.subscription_listings[0].published = false;
  if (change === "pending") emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user_id: ME.id, pending: true });
  if (change === "restricted") { emit("GUILD_UPDATE", { id: guildId, features: ["CREATOR_MONETIZABLE", "CREATOR_MONETIZABLE_RESTRICTED"] }); restrictions = ["NEW_PURCHASES_DISABLED"]; }
  if (change === "left") emit("GUILD_DELETE", { id: guildId });
  if (change === "account") emit("LOGOUT", {});
  await expect(purchaseRoleSubscription(checkout, true)).rejects.toThrow();
  expect(writes).toEqual([]);
});

test.each([100029, 100047])("payment authentication %s does not turn a rejected purchase into a subscription", async (code) => {
  const checkout = await prepareRoleCheckout(guildId, ME.id, listingId);
  purchaseFailure = { code, payment_id: "100" };
  await expect(purchaseRoleSubscription(checkout, true)).rejects.toMatchObject({ code, body: { payment_id: "100" } });
  expect(subscriptions).toEqual([]);
  expect(writes).toHaveLength(1);
});

test.each([[100029, "POST"], [100029, "PATCH"], [100047, "POST"], [100047, "PATCH"]] as const)("canceling role authentication %s retains the pending %s across reopening", async (code, method) => {
  if (method === "PATCH") {
    const listing = group.subscription_listings[0];
    group.subscription_listings.push({ ...listing, id: "76", subscription_plans: [{ ...listing.subscription_plans[0], id: "81" }] });
    subscriptions = [{ ...purchasedSubscription(), items: [{ plan_id: "81", quantity: 1 }] }];
  }
  const baseline = [...subscriptions];
  const checkout = await prepareRoleCheckout(guildId, ME.id, listingId);
  purchaseFailure = { code, payment_id: "100" };
  service.confirmCardPayment.mockRejectedValueOnce(new DOMException("Authentication canceled", "AbortError"));
  const purchase = new SubscriptionPurchase(checkout);
  await expect(purchase.submit(true)).rejects.toMatchObject({ name: "AbortError" });
  expect(purchase.state).toBe("pending");
  const reopened = pendingSubscription(checkout);
  expect(reopened).toBe(purchase);
  await expect(purchase.submit(true)).rejects.toThrow();
  await expect(new SubscriptionPurchase(checkout).submit(true)).rejects.toThrow();
  await expect(reopened?.verify()).rejects.toThrow();
  expect(service.confirmCardPayment).toHaveBeenCalledTimes(1);
  expect(subscriptions).toEqual(baseline);
  subscriptions = [purchasedSubscription()];
  await reopened?.verify();
  expect(purchase.state).toBe("complete");
  expect(purchase.subscription?.id).toBe("90");
  expect(pendingSubscription(checkout)).toBeUndefined();
  expect(writes.map((write) => write.method)).toEqual([method]);
});

test("role authentication initialization retries the retained payment rather than purchasing again", async () => {
  const checkout = await prepareRoleCheckout(guildId, ME.id, listingId);
  purchaseFailure = { code: 100029, payment_id: "100" };
  service.createStripe.mockRejectedValueOnce(new DOMException("Authentication canceled", "AbortError"));
  const purchase = new SubscriptionPurchase(checkout);
  await expect(purchase.submit(true)).rejects.toMatchObject({ name: "AbortError" });
  expect(purchase.state).toBe("pending");
  await purchase.verify();
  expect(purchase.state).toBe("complete");
  expect(service.request.mock.calls.filter(([method, path]) => method === "GET" && String(path).includes("/payment-intents/payments/")).map(([, path]) => path))
    .toEqual(["/users/@me/billing/stripe/payment-intents/payments/100", "/users/@me/billing/stripe/payment-intents/payments/100"]);
  expect(service.confirmCardPayment).toHaveBeenCalledTimes(1);
  expect(writes).toHaveLength(1);
});

test("only a definitive role authentication failure releases the pending purchase for a new review", async () => {
  const checkout = await prepareRoleCheckout(guildId, ME.id, listingId);
  purchaseFailure = { code: 100047, payment_id: "100" };
  service.confirmCardPayment.mockResolvedValueOnce({ error: { type: "card_error", message: "Card declined" } });
  service.readStripePaymentIntent.mockResolvedValueOnce({ id: "pi_role", object: "payment_intent", status: "requires_payment_method" });
  const purchase = new SubscriptionPurchase(checkout);
  await expect(purchase.submit(true)).rejects.toThrow("Card declined");
  expect(purchase.state).toBe("review");
  expect(pendingSubscription(checkout)).toBeUndefined();
  expect(subscriptions).toEqual([]);
  purchaseFailure = undefined;
  await purchase.submit(true);
  expect(purchase.state).toBe("complete");
  expect(writes).toHaveLength(2);
});

test.each(["error", "terminal"] as const)("an SDK-only role %s cannot release the purchase lock while Stripe still requires action", async (claim) => {
  const checkout = await prepareRoleCheckout(guildId, ME.id, listingId);
  purchaseFailure = { code: 100047, payment_id: "100" };
  service.confirmCardPayment.mockResolvedValueOnce(claim === "error" ? { error: { type: "card_error", message: "Card declined" } } :
    { paymentIntent: { id: "pi_role", status: "requires_payment_method" } });
  service.readStripePaymentIntent.mockResolvedValueOnce({ id: "pi_role", object: "payment_intent", status: "requires_action", next_action: { type: "use_stripe_sdk" } });
  const purchase = new SubscriptionPurchase(checkout);
  await expect(purchase.submit(true)).rejects.toThrow();
  expect(purchase.state).toBe("pending");
  expect(pendingSubscription(checkout)).toBe(purchase);
  await expect(purchase.verify()).rejects.toThrow();
  await expect(new SubscriptionPurchase(checkout).submit(true)).rejects.toThrow();
  expect(service.confirmCardPayment).toHaveBeenCalledTimes(1);
  expect(writes).toHaveLength(1);
  subscriptions = [purchasedSubscription()];
  await purchase.verify();
  expect(purchase.state).toBe("complete");
  expect(writes).toHaveLength(1);
});

test("a replacement READY cannot authenticate or complete an earlier role purchase", async () => {
  const checkout = await prepareRoleCheckout(guildId, ME.id, listingId);
  purchaseFailure = { code: 100047, payment_id: "100" };
  service.confirmCardPayment.mockRejectedValueOnce(new DOMException("Authentication canceled", "AbortError"));
  const purchase = new SubscriptionPurchase(checkout);
  await expect(purchase.submit(true)).rejects.toMatchObject({ name: "AbortError" });
  emit("READY", buildSnapshot(createState()));
  await expect(async () => purchase.verify()).rejects.toMatchObject({ name: "AbortError" });
  expect(service.confirmCardPayment).toHaveBeenCalledTimes(1);
  expect(writes).toHaveLength(1);
});

test("canceled membership stays active until its actual expiry and ended or other-product subscriptions never claim this tier", () => {
  const subscription: RoleSubscription = { id: "90", type: 2, status: 3, currency: "usd", items: [{ plan_id: "78", quantity: 1 }], current_period_start: "2026-11-17T10:00:00Z", current_period_end: "2026-12-17T10:00:01Z" };
  expect(activeRoleSubscription(group, [subscription])?.id).toBe("90");
  vi.advanceTimersByTime(1000);
  expect(activeRoleSubscription(group, [subscription])).toBeNull();
  expect(activeRoleSubscription(group, [{ ...subscription, status: 4 }])).toBeNull();
  expect(activeRoleSubscription(group, [{ ...subscription, type: 1, status: 1 }])).toBeNull();
  expect(activeRoleSubscription(group, [{ ...subscription, status: 1, items: [{ plan_id: "unrelated", quantity: 1 }] }])).toBeNull();
});
