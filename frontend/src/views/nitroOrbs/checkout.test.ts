import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import { emit } from "@/stores/dispatcher";
import { billingError, nitroReserved, type InvoicePreview, type PaymentSource } from "@/views/billing/data";
import type { BoostPlan } from "@/views/guildSpace/boosts/checkoutData";
import type { BoostSubscription } from "@/views/guildSpace/boosts/policy";
import { classicSKU, loadNitroBilling, nitroSKU, NitroPriceChanged, NitroPurchaseTransaction, pendingNitroPurchase, prepareNitroCheckout } from "./checkout";

const service = vi.hoisted(() => ({ request: vi.fn(), confirmCardPayment: vi.fn(), readStripePaymentIntent: vi.fn(), openURL: vi.fn(), createStripe: vi.fn(), destroy: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: service, isMock: false, proxied: (url: string) => url }));
vi.mock("@/views/billing/isolatedStripe", () => ({ IsolatedStripe: { create: service.createStripe } }));
vi.mock("@/views/billing/isolatedStripeAPI", () => ({ readStripePaymentIntent: service.readStripePaymentIntent }));
vi.mock("@wailsio/runtime", () => ({ Browser: { OpenURL: service.openURL } }));
const plan: BoostPlan = { id: "511651880837840896", sku_id: nitroSKU, price: 999, currency: "usd", interval: 1, interval_count: 1 };
let invoiceItems = 0;
let sources: PaymentSource[], subscriptions: BoostSubscription[], plans: BoostPlan[];
let total: number, subtotal: number, currency: string, status: number, availablePrice: number, authentication: number | undefined, barePending: boolean;
let writes: Record<string, unknown>[], credits: { id: string; sku_id: string; parent_id: string; consumed: boolean }[];
function receipt(body: Record<string, unknown>): BoostSubscription {
  return { id: "server-issued-nitro", type: 1, status, user_id: ME.id, currency: String(body.currency), payment_source_id: body.payment_source_id == null ? null : String(body.payment_source_id), items: body.items as BoostSubscription["items"], current_period_start: "2026-12-18T12:00:00Z", current_period_end: "2027-01-18T12:00:00Z" };
}
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-18T12:00:00Z"));
  service.destroy.mockReset();
  service.readStripePaymentIntent.mockReset().mockRejectedValue(new Error("No authoritative terminal failure"));
  service.createStripe.mockReset().mockResolvedValue({ confirmCardPayment: service.confirmCardPayment, destroy: service.destroy });
  emit("READY", { user: { ...ME, verified: true, premium_type: 0 }, guilds: [], session_id: "nitro-checkout" });
  sources = [{ id: "card", type: 1, payment_gateway: 1, default: true, last_4: "4242" }];
  subscriptions = []; plans = [plan]; total = 1099; subtotal = 999; currency = "usd"; status = 1; availablePrice = 999; authentication = undefined; barePending = false; writes = []; credits = [];
  service.confirmCardPayment.mockReset().mockImplementation(async () => { subscriptions = [receipt(writes[0])]; return { paymentIntent: { id: "pi_nitro", status: "succeeded" } }; });
  service.request.mockReset().mockImplementation(async (method: string, path: string, _query: unknown, body: Record<string, unknown>) => {
    if (method === "GET" && path === "/users/@me/billing/subscriptions") return { status: 200, body: subscriptions };
    if (method === "GET" && path.endsWith("/payment-sources")) return { status: 200, body: sources };
    if (method === "GET" && path.endsWith("/subscription-plans")) return { status: 200, body: plans.filter((plan) => path.includes(plan.sku_id)) };
    if (method === "GET" && path.endsWith("/entitlements")) return { status: 200, body: credits };
    if (method === "GET" && path === "/users/@me/program-rewards") return { status: 200, body: { rewards: [] } };
    if (method === "GET" && path.includes("/payment-intents/payments/")) return { status: 200, body: { stripe_payment_intent_client_secret: "pi_nitro_secret_authentication" } };
    if (path.endsWith("/preview")) {
      const invoice: InvoicePreview = { total, subtotal, tax: total - subtotal, tax_inclusive: false, currency,
        subscription_period_start: "2026-12-18T12:00:00Z", subscription_period_end: "2027-01-18T12:00:00Z",
        invoice_items: [{ id: String(++invoiceItems), subscription_plan_id: plan.id, amount: subtotal, quantity: 1 }],
        checkout_context: { available_plans: plans.map((row) => ({ id: row.id, price: { amount: row === plan ? availablePrice : row.price, currency } })), payment_sources: sources.map((source) => ({ id: source.id, enabled: !source.invalid })) } };
      return { status: 200, body: invoice };
    }
    if ((method === "POST" || method === "PATCH") && path.startsWith("/users/@me/billing/subscriptions")) {
      writes.push(body);
      if (authentication) return { status: 400, body: { code: authentication, message: "Confirmation required", payment_id: "payment" } };
      subscriptions = [receipt(body)];
      return { status: status === 2 ? 202 : 200, body: barePending ? null : subscriptions[0] };
    }
    throw new Error(`Unexpected request: ${method} ${path}`);
  });
});
afterEach(() => { emit("LOGOUT", {}); vi.useRealTimers(); });

test("a duration sold only as a gift cannot become an account subscription", async () => {
  const special = { ...plan, id: "642251038925127690", interval_count: 3, prices: {
    "1": { country_prices: { prices: [{ amount: 2849, currency: "usd" }] }, payment_source_prices: {} },
  } };
  plans.push(special);
  expect((await loadNitroBilling()).plans).toEqual([plan]);
  await expect(prepareNitroCheckout(special.id)).rejects.toThrow();
  expect(writes).toEqual([]);
});

test("review is read-only and confirmation pins authoritative tax, source and renewal metadata", async () => {
  const checkout = await prepareNitroCheckout(plan.id);
  expect(writes).toEqual([]);
  const purchase = new NitroPurchaseTransaction(checkout);
  await purchase.submit(true);
  expect(purchase.state).toBe("complete");
  expect(writes).toEqual([expect.objectContaining({ items: [{ plan_id: plan.id, quantity: 1 }], payment_source_id: "card", payment_source_token: null,
    currency: "usd", expected_invoice_price: { amount: 1099, currency: "usd" }, expected_renewal_price: { amount: 999, currency: "usd" } })]);
  expect(service.request.mock.calls.some(([, path]) => String(path).includes("/program-rewards/") || String(path).includes("virtual-currency"))).toBe(false);
});
test.each([
  [100150, "This purchase would put you over your monthly spending cap. Ask your guardian to increase it, or try again next month."],
  [100151, "This purchase would put you over your monthly spending cap. Ask your guardian to increase it, or try again next month."],
  [100166, "Purchases are currently unavailable for your account due to regional age requirements."],
] as const)("Nitro server restriction %s returns to review without granting a subscription", async (code, message) => {
  const checkout = await prepareNitroCheckout(plan.id);
  authentication = code;
  const purchase = new NitroPurchaseTransaction(checkout);
  const failure = await purchase.submit(true).catch((error: unknown) => error);
  expect(failure).toMatchObject({ code, status: 400 });
  expect(billingError(failure)).toBe(message);
  expect(purchase.state).toBe("review");
  expect(pendingNitroPurchase(ME.id)).toBeUndefined();
  expect(subscriptions).toEqual([]);
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ expected_invoice_price: { amount: 1099, currency: "usd" } });
  expect(service.confirmCardPayment).not.toHaveBeenCalled();
});
test("price changes cannot charge before renewed review and consent", async () => {
  const checkout = await prepareNitroCheckout(plan.id);
  total = 1199;
  await expect(new NitroPurchaseTransaction(checkout).submit(true)).rejects.toBeInstanceOf(NitroPriceChanged);
  expect(writes).toEqual([]);
});
test("a recurring credit change requires review even if renewal total is unchanged", async () => {
  const checkout = await prepareNitroCheckout(plan.id);
  subtotal = 899;
  await expect(new NitroPurchaseTransaction(checkout).submit(true)).rejects.toBeInstanceOf(NitroPriceChanged);
  expect(writes).toEqual([]);
});
test.each(["discord_orb", "", "bad-currency"])("invalid fiat currency %s never reaches a financial write", async (invalid) => {
  currency = invalid;
  await expect(prepareNitroCheckout(plan.id)).rejects.toThrow();
  expect(writes).toEqual([]);
});
test("disabled and invalid payment sources cannot be charged", async () => {
  const checkout = await prepareNitroCheckout(plan.id);
  sources[0].invalid = true;
  await expect(new NitroPurchaseTransaction(checkout).submit(true)).rejects.toThrow();
  expect(writes).toEqual([]);
});
test("a stale READY session and missing terms each stop confirmation", async () => {
  const checkout = await prepareNitroCheckout(plan.id);
  await expect(new NitroPurchaseTransaction(checkout).submit(false)).rejects.toThrow();
  emit("READY", { user: { ...ME, verified: true }, guilds: [], session_id: "replacement-session" });
  await expect(new NitroPurchaseTransaction(checkout).submit(true)).rejects.toThrow();
  expect(writes).toEqual([]);
});
test("concurrent confirmations share an account lock before preview finishes", async () => {
  const checkout = await prepareNitroCheckout(plan.id);
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((done) => { resolve = done; });
  service.request.mockImplementationOnce(() => promise);
  const first = new NitroPurchaseTransaction(checkout).submit(true);
  await expect(new NitroPurchaseTransaction(checkout).submit(true)).rejects.toThrow();
  resolve({ status: 200, body: [] });
  await first;
  expect(writes).toHaveLength(1);
});
test("pending responses never grant rewards, repeat purchase or masquerade as an active subscription", async () => {
  status = 2;
  const checkout = await prepareNitroCheckout(plan.id), purchase = new NitroPurchaseTransaction(checkout);
  await purchase.submit(true);
  expect(purchase.state).toBe("pending");
  await expect(purchase.verify()).rejects.toThrow();
  await expect(purchase.submit(true)).rejects.toThrow();
  await expect(new NitroPurchaseTransaction(checkout).submit(true)).rejects.toThrow();
  expect(writes).toHaveLength(1);
  subscriptions[0].status = 1;
  await purchase.verify();
  expect(purchase.state).toBe("complete");
  expect(writes).toHaveLength(1);
});
test("an accepted response without a receipt remains pending until the server confirms the subscription", async () => {
  status = 2; barePending = true;
  const purchase = new NitroPurchaseTransaction(await prepareNitroCheckout(plan.id));
  await purchase.submit(true);
  expect(purchase.state).toBe("pending");
  await expect(purchase.verify()).rejects.toThrow();
  expect(writes).toHaveLength(1);
});
test.each([100029, 100047])("native authentication %s settles only after an authoritative active subscription read", async (code) => {
  authentication = code;
  const purchase = new NitroPurchaseTransaction(await prepareNitroCheckout(plan.id));
  await purchase.submit(true);
  expect(service.confirmCardPayment).toHaveBeenCalledWith("pi_nitro_secret_authentication");
  expect(purchase.state).toBe("complete");
  expect(writes).toHaveLength(1);
});
test.each([100029, 100047])("canceling Nitro authentication %s retains its challenge and account purchase lock", async (code) => {
  authentication = code;
  const checkout = await prepareNitroCheckout(plan.id), purchase = new NitroPurchaseTransaction(checkout);
  service.confirmCardPayment.mockRejectedValueOnce(new DOMException("Authentication canceled", "AbortError"));
  await expect(purchase.submit(true)).rejects.toMatchObject({ name: "AbortError" });
  expect(purchase.state).toBe("pending");
  expect(pendingNitroPurchase(checkout.account)).toBe(purchase);
  await expect(purchase.submit(true)).rejects.toThrow();
  await expect(new NitroPurchaseTransaction(checkout).submit(true)).rejects.toThrow();
  await expect(purchase.verify()).rejects.toThrow();
  expect(service.confirmCardPayment).toHaveBeenCalledTimes(1);
  subscriptions = [receipt(writes[0])];
  await purchase.verify();
  expect(purchase.state).toBe("complete");
  expect(pendingNitroPurchase(checkout.account)).toBeUndefined();
  expect(writes).toHaveLength(1);
});

test.each([100029, 100047])("Nitro authentication %s retries initialization on the same payment without another subscription write", async (code) => {
  authentication = code;
  const purchase = new NitroPurchaseTransaction(await prepareNitroCheckout(plan.id));
  service.createStripe.mockRejectedValueOnce(new DOMException("Authentication canceled", "AbortError"));
  await expect(purchase.submit(true)).rejects.toMatchObject({ name: "AbortError" });
  expect(purchase.state).toBe("pending");
  await purchase.verify();
  expect(purchase.state).toBe("complete");
  expect(service.request.mock.calls.filter(([method, path]) => method === "GET" && String(path).includes("/payment-intents/payments/")).map(([, path]) => path))
    .toEqual(["/users/@me/billing/stripe/payment-intents/payments/payment", "/users/@me/billing/stripe/payment-intents/payments/payment"]);
  expect(service.confirmCardPayment).toHaveBeenCalledTimes(1);
  expect(writes).toHaveLength(1);
});

test.each([100029, 100047])("Nitro authentication %s cannot complete before authoritative subscription ownership", async (code) => {
  authentication = code;
  service.confirmCardPayment.mockResolvedValueOnce({ paymentIntent: { id: "pi_nitro", status: "succeeded" } });
  const purchase = new NitroPurchaseTransaction(await prepareNitroCheckout(plan.id));
  await expect(purchase.submit(true)).rejects.toThrow();
  expect(purchase.state).toBe("pending");
  await expect(purchase.verify()).rejects.toThrow();
  await expect(purchase.submit(true)).rejects.toThrow();
  expect(writes).toHaveLength(1);
  subscriptions = [receipt(writes[0])];
  await purchase.verify();
  expect(purchase.state).toBe("complete");
});

test.each([[408, 0], [400, 100029], [400, 100047]])("an unclear answer (%s, code %s) keeps the purchase pending and blocks another one", async (status, code) => {
  const checkout = await prepareNitroCheckout(plan.id), answer = service.request.getMockImplementation();
  service.request.mockImplementation(async (...args: unknown[]) => args[0] === "POST" && args[1] === "/users/@me/billing/subscriptions" ? { status, body: { code, message: "" } } : answer?.(...args));
  const purchase = new NitroPurchaseTransaction(checkout);
  await expect(purchase.submit(true)).rejects.toMatchObject({ status, code });
  expect(purchase.state).toBe("pending");
  expect(nitroReserved()).toBe(true);
  await expect(new NitroPurchaseTransaction(checkout).submit(true)).rejects.toThrow("Payment progress");
});
test("a clear refusal frees the purchase for another try", async () => {
  const checkout = await prepareNitroCheckout(plan.id);
  authentication = 100166;
  await expect(new NitroPurchaseTransaction(checkout).submit(true)).rejects.toMatchObject({ code: 100166 });
  expect(nitroReserved()).toBe(false);
});

test("missing recurring metadata blocks final confirmation rather than guessing a price", async () => {
  availablePrice = NaN;
  await expect(prepareNitroCheckout(plan.id)).rejects.toThrow();
  expect(writes).toEqual([]);
});
test("external and suspended subscriptions are rejected before creating previews or charges", async () => {
  subscriptions = [{ ...receipt({ currency: "usd", payment_source_id: "card", items: [{ plan_id: plan.id, quantity: 1 }] }), payment_gateway: 3 }];
  await expect(loadNitroBilling()).rejects.toThrow();
  expect(writes).toEqual([]);
  subscriptions[0].payment_gateway = 1; subscriptions[0].status = 8; subscriptions[0].pause_reason = 1;
  await expect(loadNitroBilling()).rejects.toThrow();
  expect(writes).toEqual([]);
});

const month = (n: number, consumed = false) => ({ id: `90${n}`, sku_id: nitroSKU, parent_id: "80", consumed });
test("stored credit pays without a payment method and sends the fields Discord sends", async () => {
  sources = []; credits = [month(1)]; total = subtotal = 0;
  const purchase = new NitroPurchaseTransaction(await prepareNitroCheckout(plan.id));
  await purchase.submit(true);
  expect(purchase.state).toBe("complete");
  expect(writes).toEqual([{ items: [{ plan_id: plan.id, quantity: 1 }], payment_source_id: null, payment_source_token: null, return_url: null, currency: "usd",
    gateway_checkout_context: null, purchase_token: expect.any(String), load_id: expect.any(String), expected_invoice_price: { amount: 0, currency: "usd" }, expected_renewal_price: { amount: 999, currency: "usd" } }]);
});
test.each([
  ["the invoice is not free", () => { total = subtotal = 100; }],
  ["the credit belongs to a longer plan", () => { credits = []; }],
  ["the months were already used", () => { credits = [month(1, true)]; }],
])("credit cannot pay when %s", async (_name, change) => {
  sources = []; credits = [month(1)]; total = subtotal = 0;
  change();
  await expect(new NitroPurchaseTransaction(await prepareNitroCheckout(plan.id)).submit(true)).rejects.toThrow();
  expect(writes).toEqual([]);
});
test("a yearly plan needs twelve stored months", async () => {
  const yearly = { ...plan, id: "511651885459963904", price: 9999, interval: 2 as const };
  sources = []; plans.push(yearly); credits = Array.from({ length: 11 }, (_, n) => month(n)); total = subtotal = 0;
  expect((await prepareNitroCheckout(yearly.id)).credit).toBeUndefined();
  credits.push(month(11));
  expect((await prepareNitroCheckout(yearly.id)).credit).toBe(12);
});
test("a card saved after the review never pays for a credit purchase", async () => {
  sources = []; credits = [month(1)]; total = subtotal = 0;
  const checkout = await prepareNitroCheckout(plan.id);
  sources = [{ id: "card", type: 1, payment_gateway: 1, default: true, last_4: "4242" }];
  credits = []; total = 1099; subtotal = 999;
  const failure = await new NitroPurchaseTransaction(checkout).submit(true).catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(NitroPriceChanged);
  expect((failure as NitroPriceChanged).checkout).toMatchObject({ paymentSourceId: null, credit: undefined });
  expect(writes).toEqual([]);
  credits = [month(1)]; total = subtotal = 0;
  const purchase = new NitroPurchaseTransaction(checkout);
  await purchase.submit(true);
  expect(writes).toEqual([expect.objectContaining({ payment_source_id: null })]);
});
test("a rejected credit purchase returns to review without another attempt", async () => {
  sources = []; credits = [month(1)]; total = subtotal = 0; authentication = 100166;
  const purchase = new NitroPurchaseTransaction(await prepareNitroCheckout(plan.id));
  await expect(purchase.submit(true)).rejects.toMatchObject({ code: 100166 });
  expect(purchase.state).toBe("review");
  expect(writes).toHaveLength(1);
});
test("an offered Classic plan is bought as Classic, and never swapped for Nitro", async () => {
  const classic = { ...plan, id: "511651871736201216", sku_id: classicSKU, price: 499 };
  sources = []; plans.push(classic); credits = [month(1)]; total = subtotal = 0;
  await expect(prepareNitroCheckout(plan.id, undefined, classicSKU)).rejects.toThrow();
  const checkout = await prepareNitroCheckout(classic.id, undefined, classicSKU);
  expect(checkout.items).toEqual([{ plan_id: classic.id, quantity: 1 }]);
});
