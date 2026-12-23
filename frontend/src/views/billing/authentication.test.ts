import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { emit } from "@/stores/dispatcher";
import { api } from "@/stores/actions/messages";
import { authenticatePayment, CardEnrollment, PaymentAuthenticationFailed, PaymentRedirectVerificationPending, saveCard, tokenizeCard, type BillingAddress, type CardElement, type Stripe } from "./provider";

const service = vi.hoisted(() => ({ request: vi.fn(), confirmCardPayment: vi.fn(), confirmGiropayPayment: vi.fn(), createToken: vi.fn(), confirmCardSetup: vi.fn(), openURL: vi.fn(), startPaymentSDKHost: vi.fn(), readIntent: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: service, isMock: false, proxied: (url: string) => url }));
vi.mock("@wailsio/runtime", () => ({ Browser: { OpenURL: service.openURL } }));
vi.mock("./isolatedStripeAPI", () => ({ readStripePaymentIntent: service.readIntent }));
vi.mock("./isolatedStripe", () => ({ IsolatedStripe: { create: async () => {
  await service.startPaymentSDKHost();
  return provider;
} } }));
const guildId = G.lounge.id;
const source = { id: "card", type: 1, payment_gateway: 1 };
const address: BillingAddress = { name: "Buyer", line_1: "Example Street", line_2: "", city: "City", state: "", postal_code: "12345", country: "NL" };
const card: CardElement = { mount() {}, destroy() {} };
let provider: Stripe;
const bankSource = { id: "bank", type: 3, payment_gateway: 1, billing_address: { country: "DE" } };
const bankIntent = { id: "pi_current", object: "payment_intent", status: "requires_action", next_action: { type: "redirect_to_url", redirect_to_url: { url: "https://hooks.stripe.com/redirect/authenticate/src_current" } } };

beforeEach(() => {
  emit("READY", buildSnapshot(createState()));
  provider = {
    destroy: vi.fn(), elements: vi.fn(), createToken: service.createToken, createPaymentMethod: vi.fn(), confirmCardSetup: service.confirmCardSetup,
    confirmCardPayment: service.confirmCardPayment, confirmGiropayPayment: service.confirmGiropayPayment, confirmSofortPayment: vi.fn(), confirmP24Payment: vi.fn(),
    confirmBancontactPayment: vi.fn(), confirmEpsPayment: vi.fn(), confirmIdealPayment: vi.fn(), confirmSepaDebitPayment: vi.fn(), confirmPixPayment: vi.fn(),
  };
  service.confirmCardPayment.mockReset().mockResolvedValue({ paymentIntent: { id: "provider-intent", status: "succeeded" } });
  service.confirmGiropayPayment.mockReset().mockResolvedValue({ paymentIntent: bankIntent });
  service.readIntent.mockReset().mockImplementation(async () => service.readIntent.mock.calls.length === 1 ? { id: "pi_current", object: "payment_intent", status: "requires_confirmation" } : bankIntent);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Unexpected real-network attempt")));
  service.createToken.mockReset().mockResolvedValue({ token: { id: "provider-card-token" } });
  service.confirmCardSetup.mockReset().mockResolvedValue({ setupIntent: { id: "provider-setup", status: "succeeded", payment_method: "provider-payment-method" } });
  service.openURL.mockReset().mockResolvedValue(undefined);
  service.startPaymentSDKHost.mockReset().mockResolvedValue(undefined);
  service.request.mockReset().mockImplementation(async (method: string, path: string, _query: unknown, body: Record<string, unknown>) => {
    if (method === "GET" && path.endsWith("/payment-intents/payments/payment")) return { status: 200, body: { stripe_payment_intent_client_secret: "pi_current_secret_key" } };
    if (method === "POST" && path.startsWith("/billing/popup-bridge/")) return { status: 200, body: { state: "return-state" } };
    if (method === "POST" && path.endsWith("/validate-billing-address")) return { status: 200, body: { token: "server-address-token" } };
    if (method === "POST" && path.endsWith("/setup-intents")) return { status: 200, body: { client_secret: "provider-setup-secret" } };
    if (method === "POST" && path.endsWith("/payment-sources")) return { status: 200, body: { ...source, billing_address: body.billing_address } };
    throw new Error(`Unexpected API request: ${method} ${path}`);
  });
});
afterEach(() => { emit("LOGOUT", {}); vi.unstubAllGlobals(); });

test("processor authentication errors do not become successful payments", async () => {
  service.confirmCardPayment.mockResolvedValueOnce({ error: { message: "Authentication refused" } });
  await expect(authenticatePayment(guildId, ME.id, "payment", source)).rejects.toThrow("Authentication refused");
  expect(service.request.mock.calls.filter(([method]) => method !== "GET")).toEqual([]);
});

test("definitive processor failure is distinguishable from an uncertain connection failure", async () => {
  service.confirmCardPayment.mockResolvedValueOnce({ error: { type: "card_error", message: "Challenge rejected" } });
  service.readIntent.mockResolvedValueOnce({ id: "pi_current", object: "payment_intent", status: "requires_payment_method" });
  await expect(authenticatePayment(guildId, ME.id, "payment", source)).rejects.toBeInstanceOf(PaymentAuthenticationFailed);
  service.confirmCardPayment.mockResolvedValueOnce({ error: { type: "api_connection_error", message: "Processor unavailable" } });
  try { await authenticatePayment(guildId, ME.id, "payment", source); throw new Error("Authentication unexpectedly completed"); }
  catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(PaymentAuthenticationFailed);
    expect((error as Error).message).toBe("Processor unavailable");
  }
});

test.each(["canceled", "requires_payment_method"])("trusted processor state %s permits a fresh review rather than endless reconciliation", async (status) => {
  service.confirmCardPayment.mockResolvedValueOnce({ paymentIntent: { id: "pi_current", status } });
  service.readIntent.mockResolvedValueOnce({ id: "pi_current", object: "payment_intent", status });
  await expect(authenticatePayment(guildId, ME.id, "payment", source)).rejects.toBeInstanceOf(PaymentAuthenticationFailed);
});

test.each([
  { error: { type: "card_error", message: "Untrusted decline" } },
  { paymentIntent: { id: "pi_current", status: "canceled" } },
  { paymentIntent: { id: "pi_current", status: "requires_payment_method" } },
])("an SDK-only terminal claim cannot release a still-processing payment: %j", async (result) => {
  service.confirmCardPayment.mockResolvedValueOnce(result);
  service.readIntent.mockResolvedValueOnce({ id: "pi_current", object: "payment_intent", status: "processing" });
  expect(await authenticatePayment(null, ME.id, "payment", source)).toBe("pending");
});

test.each([1, 6, 20])("saved method %s requires actual terminal authority before a decline can unlock purchase review", async (type) => {
  const confirm = type === 6 ? vi.mocked(provider.confirmSepaDebitPayment) : type === 20 ? vi.mocked(provider.confirmPixPayment) : service.confirmCardPayment;
  confirm.mockResolvedValue({ error: { type: "card_error", message: "SDK decline" } });
  service.readIntent.mockResolvedValueOnce({ id: "pi_current", object: "payment_intent", status: "processing" });
  expect(await authenticatePayment(null, ME.id, "payment", { ...source, type })).toBe("pending");
  service.readIntent.mockResolvedValueOnce({ id: "pi_current", object: "payment_intent", status: "requires_payment_method" });
  await expect(authenticatePayment(null, ME.id, "payment", { ...source, type })).rejects.toBeInstanceOf(PaymentAuthenticationFailed);
});

test("a failed independent terminal-state read cannot turn an SDK decline into a definitive failure", async () => {
  service.confirmCardPayment.mockResolvedValueOnce({ error: { type: "card_error", message: "Untrusted decline" } });
  service.readIntent.mockRejectedValueOnce(new Error("Authority unavailable"));
  try { await authenticatePayment(null, ME.id, "payment", source); throw new Error("Authentication unexpectedly completed"); }
  catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(PaymentAuthenticationFailed);
    expect((error as Error).message).toBe("Untrusted decline");
  }
});

test.each(["canceled", "requires_payment_method"])("redirect-method terminal state %s is a definitive failure without requiring a redirect URL", async (status) => {
  service.confirmGiropayPayment.mockResolvedValueOnce({ paymentIntent: { id: "pi_current", status } });
  service.readIntent.mockResolvedValueOnce({ id: "pi_current", object: "payment_intent", status: "requires_confirmation" }).mockResolvedValueOnce({ id: "pi_current", object: "payment_intent", status });
  await expect(authenticatePayment(guildId, ME.id, "payment", { id: "bank", type: 3, payment_gateway: 1, billing_address: { country: "DE" } }))
    .rejects.toBeInstanceOf(PaymentAuthenticationFailed);
  expect(service.openURL).not.toHaveBeenCalled();
});

test.each([["succeeded", "authenticated"], ["processing", "pending"]] as const)("redirect-method state %s needs no browser URL", async (status, expected) => {
  service.confirmGiropayPayment.mockResolvedValueOnce({ paymentIntent: { id: "pi_current", status } });
  service.readIntent.mockResolvedValueOnce({ id: "pi_current", object: "payment_intent", status: "requires_confirmation" }).mockResolvedValueOnce({ id: "pi_current", object: "payment_intent", status });
  expect(await authenticatePayment(guildId, ME.id, "payment", { id: "bank", type: 3, payment_gateway: 1 })).toBe(expected);
  expect(service.openURL).not.toHaveBeenCalled();
});

test.each([["succeeded", "authenticated"], ["processing", "pending"], ["requires_capture", "pending"]] as const)("authoritative bank state %s needs no SDK confirmation", async (status, expected) => {
  service.readIntent.mockResolvedValue({ id: "pi_current", object: "payment_intent", status });
  expect(await authenticatePayment(null, ME.id, "payment", bankSource)).toBe(expected);
  expect(service.startPaymentSDKHost).not.toHaveBeenCalled();
  expect(service.confirmGiropayPayment).not.toHaveBeenCalled();
  expect(service.openURL).not.toHaveBeenCalled();
});

test("an SDK success claim cannot override an independently observed processing intent", async () => {
  service.confirmGiropayPayment.mockResolvedValueOnce({ paymentIntent: { id: "pi_current", status: "succeeded" } });
  service.readIntent.mockResolvedValueOnce({ id: "pi_current", object: "payment_intent", status: "requires_confirmation" })
    .mockResolvedValueOnce({ id: "pi_current", object: "payment_intent", status: "processing" });
  expect(await authenticatePayment(null, ME.id, "payment", bankSource)).toBe("pending");
  expect(service.openURL).not.toHaveBeenCalled();
});

test("concurrent bank authentication cannot dispatch a second confirmation for the same payment", async () => {
  let finish!: (value: { paymentIntent: typeof bankIntent }) => void;
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => { markStarted = resolve; });
  service.confirmGiropayPayment.mockImplementationOnce(() => {
    markStarted();
    return new Promise((resolve) => { finish = resolve; });
  });
  const first = authenticatePayment(null, ME.id, "payment", bankSource);
  await started;
  await expect(authenticatePayment(null, ME.id, "payment", bankSource)).rejects.toBeInstanceOf(PaymentRedirectVerificationPending);
  finish({ paymentIntent: bankIntent });
  expect(await first).toBe("pending");
  expect(service.confirmGiropayPayment).toHaveBeenCalledTimes(1);
});

test("an already-authorized Stripe redirect opens without another provider confirmation", async () => {
  service.readIntent.mockResolvedValue(bankIntent);
  const progress = vi.fn();
  expect(await authenticatePayment(null, ME.id, "payment", bankSource, undefined, progress)).toBe("pending");
  expect(service.startPaymentSDKHost).not.toHaveBeenCalled();
  expect(service.confirmGiropayPayment).not.toHaveBeenCalled();
  expect(service.openURL).toHaveBeenCalledExactlyOnceWith(bankIntent.next_action.redirect_to_url.url);
  expect(progress.mock.calls.map(([value]) => value.type)).toEqual(["redirect-ready", "redirect-opened"]);
});

test.each([
  { id: "pi_other", status: "requires_action", next_action: bankIntent.next_action },
  { status: "requires_action", next_action: bankIntent.next_action },
  { id: "pi_current", status: "processing", next_action: bankIntent.next_action },
  { id: "pi_current", status: "requires_action", next_action: { redirect_to_url: { url: bankIntent.next_action.redirect_to_url.url } } },
  { id: "pi_current", status: "requires_action", next_action: { type: "redirect_to_url", redirect_to_url: { url: "https://attacker.invalid/approve" } } },
])("untrusted SDK redirect claims cannot authorize native navigation: %j", async (paymentIntent) => {
  service.confirmGiropayPayment.mockResolvedValueOnce({ paymentIntent });
  await expect(authenticatePayment(null, ME.id, "payment", bankSource)).rejects.toBeInstanceOf(PaymentRedirectVerificationPending);
  expect(service.openURL).not.toHaveBeenCalled();
});

test.each(["read", "malformed-action"])("a %s verification failure retains a safely retryable payment without confirming twice", async (failure) => {
  service.readIntent.mockResolvedValueOnce({ id: "pi_current", object: "payment_intent", status: "requires_confirmation" });
  if (failure === "read") service.readIntent.mockRejectedValueOnce(new Error("Stripe read unavailable"));
  else service.readIntent.mockResolvedValueOnce({ ...bankIntent, next_action: { type: "use_stripe_sdk" } });
  const progress = vi.fn();
  await expect(authenticatePayment(null, ME.id, "payment", bankSource, undefined, progress)).rejects.toBeInstanceOf(PaymentRedirectVerificationPending);
  expect(progress.mock.calls.map(([value]) => value.type)).toEqual(["confirmation-started"]);
  expect(service.openURL).not.toHaveBeenCalled();
  service.readIntent.mockResolvedValue(bankIntent);
  expect(await authenticatePayment(null, ME.id, "payment", bankSource)).toBe("pending");
  expect(service.confirmGiropayPayment).toHaveBeenCalledTimes(1);
  expect(service.openURL).toHaveBeenCalledExactlyOnceWith(bankIntent.next_action.redirect_to_url.url);
});

test("initial requires_payment_method can attach a bank, but the same state after uncertain dispatch cannot confirm it again", async () => {
  service.readIntent.mockResolvedValueOnce({ id: "pi_current", object: "payment_intent", status: "requires_payment_method" }).mockRejectedValueOnce(new Error("Authority unavailable"));
  await expect(authenticatePayment(null, ME.id, "payment", bankSource)).rejects.toBeInstanceOf(PaymentRedirectVerificationPending);
  emit("CONNECTION_CLOSED", {});
  emit("CONNECTION_OPEN", {});
  service.readIntent.mockResolvedValue({ id: "pi_current", object: "payment_intent", status: "requires_payment_method" });
  await expect(authenticatePayment(null, ME.id, "payment", bankSource)).rejects.toBeInstanceOf(PaymentAuthenticationFailed);
  expect(service.confirmGiropayPayment).toHaveBeenCalledTimes(1);
  emit("READY", buildSnapshot(createState()));
  service.readIntent.mockResolvedValueOnce({ id: "pi_current", object: "payment_intent", status: "requires_payment_method" }).mockResolvedValueOnce(bankIntent);
  expect(await authenticatePayment(null, ME.id, "payment", bankSource)).toBe("pending");
  expect(service.confirmGiropayPayment).toHaveBeenCalledTimes(2);
});

test("an SDK initialization failure does not mark the bank intent as having dispatched confirmation", async () => {
  service.readIntent.mockResolvedValue({ id: "pi_current", object: "payment_intent", status: "requires_payment_method" });
  service.startPaymentSDKHost.mockRejectedValueOnce(new Error("Native unavailable"));
  await expect(authenticatePayment(null, ME.id, "payment", bankSource)).rejects.toThrow("Native unavailable");
  service.readIntent.mockResolvedValueOnce({ id: "pi_current", object: "payment_intent", status: "requires_payment_method" }).mockResolvedValueOnce(bankIntent);
  expect(await authenticatePayment(null, ME.id, "payment", bankSource)).toBe("pending");
  expect(service.confirmGiropayPayment).toHaveBeenCalledTimes(1);
});

test("a READY change during trusted verification cannot open the previous session's redirect", async () => {
  service.readIntent.mockImplementationOnce(async () => { emit("READY", buildSnapshot(createState())); return bankIntent; });
  await expect(authenticatePayment(null, ME.id, "payment", bankSource)).rejects.toMatchObject({ name: "AbortError" });
  expect(service.openURL).not.toHaveBeenCalled();
  expect(service.confirmGiropayPayment).not.toHaveBeenCalled();
});

test("a provider intent still requiring customer action stays pending", async () => {
  service.confirmCardPayment.mockResolvedValueOnce({ paymentIntent: { id: "intent", status: "requires_action" } });
  expect(await authenticatePayment(guildId, ME.id, "payment", source)).toBe("pending");
});

test.each([guildId, null])("a same-account session replacement invalidates authentication in scope %s", async (scope) => {
  service.confirmCardPayment.mockImplementationOnce(async () => {
    emit("LOGOUT", {}); emit("READY", buildSnapshot(createState()));
    return { paymentIntent: { id: "previous-session", status: "succeeded" } };
  });
  await expect(authenticatePayment(scope, ME.id, "payment", source)).rejects.toMatchObject({ name: "AbortError" });
});

test("redirect authentication opens only an HTTPS server URL and never claims completion", async () => {
  await expect(authenticatePayment(guildId, ME.id, "payment", source, "http://payments.example.invalid/action")).rejects.toThrow();
  expect(service.openURL).not.toHaveBeenCalled();
  expect(await authenticatePayment(guildId, ME.id, "payment", source, "https://payments.example.invalid/action")).toBe("pending");
});

test("hosted-card tokenization errors stop before any address or setup request", async () => {
  service.createToken.mockResolvedValueOnce({ error: { message: "Card declined" } });
  await expect(tokenizeCard(provider, card, "Buyer")).rejects.toMatchObject({ step: "card" });
  expect(service.request).not.toHaveBeenCalled();
});

test("a setup intent awaiting authentication cannot enroll a saved card", async () => {
  service.confirmCardSetup.mockResolvedValueOnce({ setupIntent: { id: "setup", status: "requires_action", payment_method: "not-ready" } });
  await expect(saveCard(guildId, ME.id, provider, "provider-card-token", address)).rejects.toThrow();
  expect(service.request.mock.calls.some(([, path]) => path === "/users/@me/billing/payment-sources")).toBe(false);
});

test("canceling a completed setup cannot continue into source creation", async () => {
  const controller = new AbortController();
  service.confirmCardSetup.mockImplementationOnce(async () => {
    controller.abort();
    return { setupIntent: { id: "setup", status: "succeeded", payment_method: "late-payment-method" } };
  });
  await expect(saveCard(guildId, ME.id, provider, "provider-card-token", address, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(service.request.mock.calls.some(([, path]) => path === "/users/@me/billing/payment-sources")).toBe(false);
});

test("a rejected address keeps the card and never reaches the setup request", async () => {
  service.request.mockResolvedValueOnce({ status: 400, body: { code: 50035, message: "Invalid Form Body" } });
  await expect(saveCard(guildId, ME.id, provider, "provider-card-token", address)).rejects.toMatchObject({ step: "address" });
  expect(service.confirmCardSetup).not.toHaveBeenCalled();
});

test("a completed enrollment survives quote failure and cannot create the same saved card again on retry", async () => {
  const enrollment = new CardEnrollment(guildId, ME.id);
  const enrolled = await enrollment.save(provider, "provider-card-token", address);
  service.request.mockResolvedValueOnce({ status: 503, body: { message: "Price service unavailable" } });
  await expect(api("POST", "/users/@me/billing/subscriptions/preview", { payment_source_id: enrolled.id })).rejects.toMatchObject({ status: 503 });
  const retained = await enrollment.save(provider, "provider-card-token", address);
  expect(retained).toBe(enrolled);
  expect(service.confirmCardSetup).toHaveBeenCalledTimes(1);
  expect(service.request.mock.calls.filter(([method, path]) => method === "POST" && path === "/users/@me/billing/payment-sources")).toHaveLength(1);
});

test.each([guildId, null])("concurrent enrollment shares one source creation and rejects stale reuse in scope %s", async (scope) => {
  const enrollment = new CardEnrollment(scope, ME.id);
  const [first, second] = await Promise.all([enrollment.save(provider, "provider-card-token", address), enrollment.save(provider, "provider-card-token", address)]);
  expect(first).toBe(second);
  expect(service.confirmCardSetup).toHaveBeenCalledTimes(1);
  emit("LOGOUT", {}); emit("READY", buildSnapshot(createState()));
  await expect(enrollment.save(provider, "provider-card-token", address)).rejects.toMatchObject({ name: "AbortError" });
  expect(service.confirmCardSetup).toHaveBeenCalledTimes(1);
});

test.each([guildId, null])("card enrollment sends provider identifiers, never card details, in scope %s", async (scope) => {
  if (scope === null) {
    const snapshot = buildSnapshot(createState());
    snapshot.guilds = [];
    emit("READY", snapshot);
  }
  expect(await saveCard(scope, ME.id, provider, "provider-card-token", address)).toMatchObject({ id: "card", billing_address: address });
  expect(service.request.mock.calls.find(([, path]) => path === "/users/@me/billing/payment-sources")?.[3]).toEqual({
    payment_gateway: 1, token: "provider-payment-method", billing_address: address, billing_address_token: "server-address-token", default: false,
  });
});
