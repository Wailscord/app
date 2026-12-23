import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { ME } from "@/platform/mock/fixtures/users";
import { BOOST_FIXTURE } from "@/platform/mock/fixtures/guildBoosts";
import { ROLE_SUBSCRIPTION_FIXTURE } from "@/platform/mock/fixtures/roleSubscriptions";
import { GAME_COMMERCE_FIXTURE } from "@/platform/mock/fixtures/gameCommerce";
import { gameAmountDue, prepareGameCheckout, selectGamePayment } from "@/views/gameProfile/commerce/data";
import { buildSnapshot } from "@/platform/mock/snapshot";
import * as mock from "@/platform/mock/state";
import { api } from "@/stores/actions/messages";
import { dispatch, emit } from "@/stores/dispatcher";
import type { PaymentSource } from "./data";
import { allowedEnrollmentMethods, PaymentEnrollmentCanceled, PaymentSourceEnrollment, trustedPaymentURL, type EnrollmentMethod, type PaymentPopupBridge } from "./enrollment";
import { enrollmentMethods } from "./enrollmentMethods";
import { GiftCardRedemption } from "./GiftCardEnrollment";
import { createHostedEnrollment } from "./enrollmentSDK";
import { mockPaymentProvider } from "./mockProvider";

const service = vi.hoisted(() => ({ request: vi.fn(), createPaymentMethod: vi.fn(), openURL: vi.fn(), startPaymentSDKHost: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: service, isMock: false, proxied: (url: string) => url }));
vi.mock("@wailsio/runtime", () => ({ Browser: { OpenURL: service.openURL } }));
vi.mock("./isolatedStripe", () => ({ initializeStripeHost: vi.fn(), IsolatedStripe: { create: async () => {
  await service.startPaymentSDKHost();
  return { createPaymentMethod: service.createPaymentMethod, destroy: vi.fn() };
} } }));
const address = { name: "Offline payer", line_1: "Test Street", line_2: "", city: "Test City", state: "CA", postal_code: "12345", country: "US" };
const sessions: PaymentSourceEnrollment[] = [];
let state: mock.MockState;
let initialSources: PaymentSource[];

function method(type: number): EnrollmentMethod {
  const method = enrollmentMethods.find((method) => method.type === type);
  if (!method) throw new Error("Unknown test payment method");
  return method;
}
async function enrollment(gateways?: number[]): Promise<PaymentSourceEnrollment> {
  const enrollment = new PaymentSourceEnrollment(null, ME.id, gateways);
  sessions.push(enrollment);
  await enrollment.loadContext();
  return enrollment;
}
function issue(type: number, outcome: "approved" | "declined" | "pending" = "approved"): string {
  const token = `mock_test_authorization_${state.paymentEnrollment.sequence++}`;
  state.paymentEnrollment.tokens.set(token, { type, outcome, bank: "mock_bank" });
  return token;
}
function callback(bridge: PaymentPopupBridge, path: string, query: Record<string, string>, overrides: Record<string, unknown> = {}) {
  dispatch({ t: "BILLING_POPUP_BRIDGE_CALLBACK", s: 1, d: { payment_source_type: bridge.type, state: bridge.state, path, query, ...overrides } });
}

beforeEach(() => {
  state = mock.createState();
  initialSources = structuredClone(state.paymentSources);
  vi.spyOn(mock, "mockState").mockReturnValue(state);
  service.request.mockReset().mockImplementation(request);
  service.openURL.mockReset().mockResolvedValue(undefined);
  service.startPaymentSDKHost.mockReset().mockResolvedValue(undefined);
  service.createPaymentMethod.mockReset().mockImplementation(async (options) => ({ paymentMethod: { id: issue(({ p24: 5, bancontact: 14, eps: 15, ideal: 16 } as Record<string, number>)[options.type]) } }));
  emit("READY", buildSnapshot(state));
});
afterEach(() => {
  for (const session of sessions.splice(0)) session.dispose();
  emit("LOGOUT", {});
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test.each([2, 5, 7, 9, 11, 14, 15, 16, 20, 99])("offered method %s persists an authoritative source in the shared billing list", async (type) => {
  const flow = await enrollment();
  const authorization = [7, 9].includes(type) ? undefined : [5, 14, 15, 16].includes(type) ? { bank: "mock_bank" } : { token: issue(type), ...(type === 20 ? { pix: { tax_id: "mock-tax-id" } } : {}) };
  const source = await flow.save(method(type), address, authorization);
  expect(source.type).toBe(type === 99 ? 1 : type);
  expect(source.payment_gateway).toBe(method(type).gateway);
  expect((await api<PaymentSource[]>("GET", "/users/@me/billing/payment-sources")).find((item) => item.id === source.id)).toEqual(source);
  expect(state.paymentSources.filter((item) => item.id === source.id)).toHaveLength(1);
});

test("the shared offline Stripe provider's payment method can enroll Bancontact without a card setup intent", async () => {
  const flow = await enrollment();
  service.createPaymentMethod.mockImplementationOnce(mockPaymentProvider.createPaymentMethod);
  const source = await flow.save(method(14), address);
  expect(source.type).toBe(14);
  expect(state.paymentSources.find((item) => item.id === source.id)?.payment_gateway).toBe(1);
  expect(state.roleSubscriptions.setupIntents.size).toBe(0);
  expect(service.request.mock.calls.filter(([verb, path]) => verb === "POST" && path === "/users/@me/billing/payment-sources")).toHaveLength(1);
});

test("newly enrolled sources are shared by role and boost invoice previews", async () => {
  const flow = await enrollment();
  const source = await flow.save(method(2), address, { token: issue(2) });
  const nitro = state.guildBoosts.subscriptions[0];
  nitro.payment_source_id = null;
  const role = request("POST", "/users/@me/billing/subscriptions/preview", null, {
    items: [{ plan_id: ROLE_SUBSCRIPTION_FIXTURE.supporterPlan, quantity: 1 }], payment_source_id: source.id,
  });
  const boost = request("PATCH", `/users/@me/billing/subscriptions/${nitro.id}/preview`, null, {
    items: [...nitro.items, { plan_id: BOOST_FIXTURE.monthly, quantity: 1 }], payment_source_id: source.id, currency: "usd",
  });
  expect(role.status).toBe(200);
  expect(boost.status).toBe(200);
  for (const response of [role, boost]) expect(response.body).toMatchObject({
    checkout_context: { payment_sources: expect.arrayContaining([{ id: source.id, enabled: true }]) },
  });
});

test.each([2, 17])("method %s cannot insert or initialize an SDK when the native isolation gate rejects", async (type) => {
  const flow = await enrollment();
  const createElement = vi.fn();
  vi.stubGlobal("document", { createElement, head: { append: vi.fn() } });
  service.startPaymentSDKHost.mockRejectedValueOnce(new Error("Native isolation unavailable"));
  await expect(createHostedEnrollment(method(type), flow, {} as HTMLElement)).rejects.toThrow("Native isolation unavailable");
  expect(createElement).not.toHaveBeenCalled();
  expect(service.openURL).not.toHaveBeenCalled();
  expect(state.paymentSources).toEqual(initialSources);
});

test("server method, billing-country and SKU gateway restrictions prevent source creation", async () => {
  state.paymentEnrollment.context.allowed_payment_source_types = [1, 2, 8];
  const flow = await enrollment([2]);
  expect(allowedEnrollmentMethods(flow.context ?? state.paymentEnrollment.context, [2]).map((method) => method.type)).toEqual([2]);
  expect(() => flow.save(method(8), address)).toThrow();
  expect(() => flow.save(method(2), { ...address, country: "KP" }, { token: issue(2) })).toThrow();
  expect(service.request.mock.calls.filter(([verb, path]) => verb === "POST" && path === "/users/@me/billing/payment-sources")).toHaveLength(0);
  expect(state.paymentSources).toEqual(initialSources);
});

test("duplicate attempts share source creation and a failed consumer quote cannot create a second source", async () => {
  const flow = await enrollment();
  const token = issue(2);
  const first = flow.save(method(2), address, { token });
  const repeated = flow.save(method(2), address, { token });
  expect(repeated).toBe(first);
  const source = await first;
  service.request.mockImplementationOnce(async () => ({ status: 503, body: { message: "Quote unavailable" } }));
  await expect(api("POST", "/users/@me/billing/subscriptions/preview", { payment_source_id: source.id })).rejects.toThrow("Quote unavailable");
  expect(await flow.save(method(2), address, { token: issue(2) })).toEqual(source);
  expect(state.paymentSources).toEqual([...initialSources, source]);
  expect(service.request.mock.calls.filter(([verb, path]) => verb === "POST" && path === "/users/@me/billing/payment-sources")).toHaveLength(1);
});

test("a declined authorization never saves a source and an explicitly renewed authorization can retry", async () => {
  const flow = await enrollment();
  await expect(flow.save(method(2), address, { token: issue(2, "declined") })).rejects.toThrow("Mock provider declined authorization");
  expect(state.paymentSources).toEqual(initialSources);
  const saved = await flow.save(method(2), address, { token: issue(2) });
  expect(saved.type).toBe(2);
  expect(state.paymentSources).toEqual([...initialSources, saved]);
});

test("provider completion from a replaced READY session cannot create a source", async () => {
  const flow = await enrollment();
  service.createPaymentMethod.mockImplementationOnce(async () => {
    emit("READY", buildSnapshot(state));
    return { paymentMethod: { id: issue(14) } };
  });
  await expect(flow.save(method(14), address)).rejects.toMatchObject({ name: "AbortError" });
  expect(state.paymentSources).toEqual(initialSources);
  expect(service.request.mock.calls.filter(([verb, path]) => verb === "POST" && path === "/users/@me/billing/payment-sources")).toHaveLength(0);
});

test("popup authorization ignores another state and source type and cancellation creates no source", async () => {
  const flow = await enrollment();
  const bridge = await flow.createBridge(8);
  const controller = new AbortController();
  let settled = false;
  const pending = bridge.wait(controller.signal).finally(() => { settled = true; });
  callback(bridge, "success", { payment_source_id: "999" }, { state: "another-state" });
  callback(bridge, "success", { payment_source_id: "999" }, { payment_source_type: 13 });
  await Promise.resolve();
  expect(settled).toBe(false);
  controller.abort();
  await expect(pending).rejects.toBeInstanceOf(PaymentEnrollmentCanceled);
  expect(state.paymentSources).toEqual(initialSources);
  expect(service.request.mock.calls.some(([, path]) => path === "/users/@me/billing/payment-sources/999")).toBe(false);
});

test.each([8, 10, 12, 13, 17])("wallet %s accepts only its matching gateway callback and resumes a failed source fetch without another creation", async (type) => {
  const flow = await enrollment();
  const attempted = new Promise<void>((resolve) => {
    service.request.mockImplementation((verb: string, path: string, query, body) => {
      const result = request(verb, path, query, body);
      if (verb === "POST" && path === "/users/@me/billing/payment-sources") resolve();
      return result;
    });
  });
  const first = flow.save(method(type), address, type === 17 ? { token: issue(17, "pending") } : undefined);
  await attempted;
  flow.cancel();
  await expect(first).rejects.toBeInstanceOf(PaymentEnrollmentCanceled);
  expect(service.openURL).not.toHaveBeenCalled();
  const bridgeState = flow.pendingState;
  if (!bridgeState) throw new Error("Missing pending state");
  const redirect = state.paymentEnrollment.redirects.get(bridgeState);
  if (!redirect) throw new Error("Missing pending mock authorization");
  expect(state.paymentSources).toEqual(initialSources);
  state.paymentSources.push(redirect.source);
  service.request.mockImplementation((verb: string, path: string, query, body) => path === `/users/@me/billing/payment-sources/${redirect.source.id}`
    ? { status: 503, body: { message: "Saved source temporarily unavailable" } } : request(verb, path, query, body));
  dispatch({ t: "BILLING_POPUP_BRIDGE_CALLBACK", s: 2, d: { payment_source_type: type, state: bridgeState, path: "success", query: { payment_source_id: redirect.source.id } } });
  await expect(flow.resume()).rejects.toThrow("Saved source temporarily unavailable");
  expect(service.openURL).toHaveBeenCalledTimes(1);
  service.request.mockImplementation(request);
  expect(await flow.resume()).toEqual(redirect.source);
  expect(service.openURL).toHaveBeenCalledTimes(1);
  expect(service.request.mock.calls.filter(([verb, path]) => verb === "POST" && path === "/users/@me/billing/payment-sources")).toHaveLength(1);
  expect(state.paymentSources).toEqual([...initialSources, redirect.source]);
});

test("a READY replacement while awaiting a popup aborts before any callback result is accepted", async () => {
  const flow = await enrollment();
  const bridge = await flow.createBridge(8);
  const pending = bridge.wait(new AbortController().signal);
  emit("READY", buildSnapshot(state));
  callback(bridge, "success", { payment_source_id: "999" });
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(state.paymentSources).toEqual(initialSources);
});

test.each(["http://www.paypal.com/approve", "https://payer:secret@www.paypal.com/approve", "javascript:alert(1)"])("an unsafe provider URL is rejected before opening: %s", (url) => {
  expect(() => trustedPaymentURL(url)).toThrow();
  expect(service.openURL).not.toHaveBeenCalled();
});

test("a successfully redeemed gift card funds checkout once even after the saved-wallet fetch fails", async () => {
  const redemption = new GiftCardRedemption(null, ME.id);
  const card = state.paymentEnrollment.giftCards.get("MOCKGIFTCARD");
  if (!card) throw new Error("Missing offline gift card");
  const balance = state.gameCommerce.walletBalance, credit = card.amount;
  service.request.mockImplementation((verb: string, path: string, query, body) => verb === "GET" && path === "/users/@me/billing/payment-sources"
    ? { status: 503, body: { message: "Wallet unavailable" } } : request(verb, path, query, body));
  await expect(redemption.save("mock-gift-card", "12345", "US", false)).rejects.toThrow("Wallet unavailable");
  service.request.mockImplementation(request);
  const source = await redemption.save("mock-gift-card", "12345", "US", false);
  expect(source.type).toBe(19);
  expect(state.paymentSources.filter((source) => source.type === 19)).toHaveLength(1);
  const checkout = await prepareGameCheckout(GAME_COMMERCE_FIXTURE.applicationId, GAME_COMMERCE_FIXTURE.skuId);
  const applied = await selectGamePayment(checkout, source.id, source);
  expect(applied.wallet?.balance).toBe(balance + credit);
  expect(gameAmountDue(applied.preview)).toBe(0);
  expect(service.request.mock.calls.filter(([verb, path]) => verb === "POST" && path === "/billing/gift-card/redeem")).toHaveLength(1);
});
