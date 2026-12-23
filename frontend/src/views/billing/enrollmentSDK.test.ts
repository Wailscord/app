import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { dispatch, emit } from "@/stores/dispatcher";
import { PaymentEnrollmentCanceled, PaymentSourceEnrollment } from "./enrollment";
import { enrollmentMethods } from "./enrollmentMethods";
import { createHostedEnrollment, saveHostedEnrollment } from "./enrollmentSDK";
import type { SDKPaymentRequest } from "./isolatedSDK";

const service = vi.hoisted(() => ({ request: vi.fn(), openURL: vi.fn(), start: vi.fn(), createPaymentMethod: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, isMock: false, proxied: (url: string) => url }));
vi.mock("@wailsio/runtime", () => ({ Browser: { OpenURL: service.openURL } }));
vi.mock("./isolatedSDK", () => ({ PaymentSDKHost: { start: service.start } }));
vi.mock("./isolatedStripe", () => ({ initializeStripeHost: vi.fn(), IsolatedStripe: { create: async () => ({ createPaymentMethod: service.createPaymentMethod, destroy: vi.fn() }) } }));
const address = { name: "Buyer", line_1: "Test Street", line_2: "", city: "City", state: "", postal_code: "12345", country: "NL" };
const returnURL = "https://discord.com/api/v9/billing/popup-bridge/2/callback/server-state";
const enrollments: PaymentSourceEnrollment[] = [];
let handler: ((request: SDKPaymentRequest) => Promise<unknown>) | undefined;
let ready: Promise<void>;
let markReady: () => void;
let finish: (value: { token: string }) => void;
let rejectAuthorization: (error: unknown) => void;
let tokenization: Promise<{ token: string }>;
let sdkRequests: { operation: string; payload: unknown }[];
let hostClosed: boolean;

beforeEach(() => {
  handler = undefined; sdkRequests = []; hostClosed = false;
  ready = new Promise((resolve) => { markReady = resolve; });
  tokenization = new Promise((resolve, reject) => { finish = resolve; rejectAuthorization = reject; });
  service.start.mockReset().mockResolvedValue({
    mount() {}, configureVenmoWebLogin: vi.fn(),
    request(operation: string, payload: unknown) {
      sdkRequests.push({ operation, payload });
      return operation === "enrollment.authorize" ? tokenization : Promise.resolve(undefined);
    },
    present: async (run: () => Promise<unknown>) => run(),
    handlePaymentRequests(value: typeof handler) { handler = value; if (value) markReady(); },
    destroy() { hostClosed = true; rejectAuthorization(new DOMException("Canceled", "AbortError")); },
  });
  service.openURL.mockReset().mockResolvedValue(undefined);
  service.createPaymentMethod.mockReset();
  service.request.mockReset().mockImplementation(async (method: string, path: string) => {
    if (path === "/users/@me/billing/payment-source-creation-context") return { status: 200, body: { store_country: "NL", allowed_payment_source_types: [2], allowed_billing_address_countries: ["NL"] } };
    if (path === "/billing/popup-bridge/2") return { status: 200, body: { state: "server-state" } };
    if (method === "POST" && path === "/users/@me/billing/paypal/billing-agreement-tokens") return { status: 200, body: { token: "BA-server-token" } };
    throw new Error("Unexpected authenticated request");
  });
  emit("READY", buildSnapshot(createState()));
});
afterEach(() => { for (const enrollment of enrollments.splice(0)) enrollment.dispose(); emit("LOGOUT", {}); });
async function begin() {
  const method = enrollmentMethods.find((value) => value.type === 2);
  if (!method) throw new Error("Missing PayPal method");
  const enrollment = new PaymentSourceEnrollment(null, ME.id);
  enrollments.push(enrollment);
  await enrollment.loadContext();
  const provider = await createHostedEnrollment(method, enrollment, {} as HTMLElement);
  const controller = new AbortController();
  const pending = provider.authorize(controller.signal, address);
  await ready;
  if (!handler) throw new Error("Missing payment authority handler");
  return { provider, controller, pending, handoff: handler };
}
function callback(path: string) {
  dispatch({ t: "BILLING_POPUP_BRIDGE_CALLBACK", s: 1, d: { payment_source_type: 2, state: "server-state", path, query: { token: "real-paypal-token", PayerID: "real-payer" } } });
}

test("PayPal billing-agreement handoff accepts only both exact enrollment-owned callback URLs", async () => {
  const flow = await begin();
  for (const [returnValue, cancelValue] of [
    [`${returnURL}/return?other=1`, `${returnURL}/cancel`],
    [`${returnURL}/return`, `${returnURL}/cancel#other`],
    ["https://attacker.invalid/return", `${returnURL}/cancel`],
  ]) await expect(flow.handoff({ operation: "paypal.agreement", returnURL: returnValue, cancelURL: cancelValue })).rejects.toThrow();
  expect(service.request.mock.calls.filter(([, path]) => path.endsWith("billing-agreement-tokens"))).toEqual([]);
  const rejected = expect(flow.pending).rejects.toBeInstanceOf(PaymentEnrollmentCanceled);
  flow.controller.abort(); flow.provider.destroy();
  await rejected;
  expect(hostClosed).toBe(true);
});

test("only a server-issued agreement opens PayPal, once, and SDK completion still requires the genuine gateway callback", async () => {
  const flow = await begin();
  await expect(flow.handoff({ operation: "paypal.open", url: "https://www.paypal.com/agreements/approve?nolegacy=1&ba_token=forged" })).rejects.toThrow();
  expect(service.openURL).not.toHaveBeenCalled();
  expect(await flow.handoff({ operation: "paypal.agreement", returnURL: `${returnURL}/return`, cancelURL: `${returnURL}/cancel` })).toBe("BA-server-token");
  await expect(flow.handoff({ operation: "paypal.agreement", returnURL: `${returnURL}/return`, cancelURL: `${returnURL}/cancel` })).rejects.toThrow();
  const approval = "https://www.paypal.com/agreements/approve?nolegacy=1&ba_token=BA-server-token";
  await flow.handoff({ operation: "paypal.open", url: approval });
  await expect(flow.handoff({ operation: "paypal.open", url: approval })).rejects.toThrow();
  expect(service.openURL).toHaveBeenCalledExactlyOnceWith(approval);
  let settled = false;
  const completed = flow.pending.finally(() => { settled = true; });
  finish({ token: "provider-nonce" });
  await Promise.resolve(); await Promise.resolve();
  expect(settled).toBe(false);
  callback("return");
  await expect(completed).resolves.toEqual({ token: "provider-nonce" });
  expect(sdkRequests.filter((value) => value.operation === "paypal.callback")).toEqual([{ operation: "paypal.callback", payload: { path: "return", query: { token: "real-paypal-token", PayerID: "real-payer" } } }]);
  expect(hostClosed).toBe(true);
});

test.each(["address", "source"])("an editable remount after a %s error cannot reuse the previous bank authorization", async (failure) => {
  let selectedBank = "bank_a";
  let failed = false;
  service.start.mockImplementation(async () => {
    const bank = selectedBank;
    return {
      mount() {}, handlePaymentRequests() {}, destroy() {},
      request: async (operation: string) => operation === "enrollment.authorize" ? { bank } : undefined,
    };
  });
  service.createPaymentMethod.mockImplementation(async (options) => ({ paymentMethod: { id: `pm_${options.p24.bank}` } }));
  service.request.mockImplementation(async (verb: string, path: string, _query: unknown, body: Record<string, unknown>) => {
    if (path === "/users/@me/billing/payment-source-creation-context") return { status: 200, body: { store_country: "NL", allowed_payment_source_types: [5], allowed_billing_address_countries: ["NL"] } };
    if (path.endsWith("validate-billing-address")) {
      if (failure === "address" && !failed) { failed = true; return { status: 400, body: { code: 50035, message: "Invalid billing address" } }; }
      return { status: 200, body: { token: "address-token" } };
    }
    if (verb === "POST" && path.endsWith("/payment-sources")) {
      if (failure === "source" && !failed) { failed = true; return { status: 503, body: { message: "Source temporarily unavailable" } }; }
      return { status: 200, body: { id: "saved-bank-b", type: 5, payment_gateway: 1, bank: body.bank } };
    }
    throw new Error("Unexpected enrollment request");
  });
  const method = enrollmentMethods.find((value) => value.type === 5);
  if (!method) throw new Error("Missing bank enrollment");
  const flow = new PaymentSourceEnrollment(null, ME.id);
  enrollments.push(flow);
  await flow.loadContext();
  const first = await createHostedEnrollment(method, flow, {} as HTMLElement);
  await expect(saveHostedEnrollment(method, flow, first, address, new AbortController().signal)).rejects.toThrow();
  selectedBank = "bank_b";
  const remounted = await createHostedEnrollment(method, flow, {} as HTMLElement);
  await expect(saveHostedEnrollment(method, flow, remounted, address, new AbortController().signal)).resolves.toMatchObject({ id: "saved-bank-b", bank: "bank_b" });
  const creation = service.request.mock.calls.filter(([verb, path]) => verb === "POST" && path.endsWith("/payment-sources")).at(-1)?.[3];
  expect(creation).toMatchObject({ bank: "bank_b", token: "pm_bank_b" });
});

test("a real cancel callback overrides a late SDK nonce and never authorizes enrollment", async () => {
  const flow = await begin();
  const rejected = expect(flow.pending).rejects.toBeInstanceOf(PaymentEnrollmentCanceled);
  finish({ token: "late-sdk-nonce" });
  callback("cancel");
  await rejected;
  expect(sdkRequests.some((value) => value.operation === "paypal.callback")).toBe(false);
  expect(service.openURL).not.toHaveBeenCalled();
  expect(hostClosed).toBe(true);
});
