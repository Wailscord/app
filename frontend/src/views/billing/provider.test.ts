import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { emit } from "@/stores/dispatcher";
import type { PaymentSource } from "./data";
import { prepareSavedPayment } from "./provider";

const service = vi.hoisted(() => ({ request: vi.fn(), createPaymentMethod: vi.fn(), startPaymentSDKHost: vi.fn() }));
vi.mock("./isolatedStripe", () => ({ IsolatedStripe: { create: async () => {
  await service.startPaymentSDKHost();
  return { createPaymentMethod: service.createPaymentMethod, destroy: vi.fn() };
} } }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: service, isMock: false, proxied: (url: string) => url }));
const guildId = G.lounge.id;
const source: PaymentSource = { id: "80", type: 1, payment_gateway: 1, bank: "bank_123", email: "payer@example.invalid", pix: { tax_id: "mock-tax-id" },
  billing_address: { name: "Subscriber", line_1: "Test Street", line_2: "2", city: "Test City", state: "Test State", postal_code: "12345", country: "DE" } };

beforeEach(() => {
  emit("READY", buildSnapshot(createState()));
  service.request.mockReset().mockImplementation(async (method: string, path: string) => {
    if (method !== "POST" || !/^\/billing\/popup-bridge\/\d+$/.test(path)) throw new Error("Unexpected fake API request");
    return { status: 200, body: { state: "server-issued-state" } };
  });
  service.createPaymentMethod.mockReset().mockResolvedValue({ paymentMethod: { id: "pm_provider_issued" } });
  service.startPaymentSDKHost.mockReset().mockResolvedValue(undefined);
});
afterEach(() => { emit("LOGOUT", {}); vi.unstubAllGlobals(); });

test.each([[3, "giropay"], [4, "sofort"], [5, "p24"], [14, "bancontact"], [15, "eps"], [16, "ideal"], [20, "pix"]] as const)("saved Stripe method %s obtains an actual provider payment method before purchase", async (type, method) => {
  const options = await prepareSavedPayment(guildId, ME.id, { ...source, type }, false);
  expect(options).toEqual({ payment_source_token: "pm_provider_issued", return_url: null });
  expect(service.createPaymentMethod).toHaveBeenCalledWith(expect.objectContaining({ type: method, billing_details: expect.objectContaining({ name: "Subscriber", address: { line1: "Test Street", line2: "2", city: "Test City", state: "Test State", postal_code: "12345", country: "DE" } }) }));
  if (type === 5 || type === 15 || type === 16) expect(service.createPaymentMethod.mock.calls[0][0][method]).toEqual({ bank: "bank_123" });
  if (type === 4) expect(service.createPaymentMethod.mock.calls[0][0].sofort).toEqual({ country: "DE" });
  if (type === 20) expect(service.createPaymentMethod.mock.calls[0][0].billing_details).toMatchObject({ email: "payer@example.invalid", tax_id: "mock-tax-id" });
  expect(service.request).not.toHaveBeenCalled();
});

test.each([[7, "paysafecard"], [9, "grabpay_MY"]] as const)("Adyen method %s uses its captured serialized type token and server return state", async (type, method) => {
  const options = await prepareSavedPayment(guildId, ME.id, { ...source, type, payment_gateway: 5 }, false);
  expect(options.payment_source_token).toBe(JSON.stringify({ type: method }));
  expect(options.return_url).toBe(`https://discord.com/api/v9/billing/popup-bridge/${type}/callback/server-issued-state/success`);
  expect(service.createPaymentMethod).not.toHaveBeenCalled();
});

test.each([8, 10, 12, 13, 17])("tokenless Adyen method %s still initializes the new-subscription return bridge", async (type) => {
  expect(await prepareSavedPayment(guildId, ME.id, { ...source, type, payment_gateway: 5 }, false)).toEqual({
    payment_source_token: null, return_url: `https://discord.com/api/v9/billing/popup-bridge/${type}/callback/server-issued-state/success`,
  });
  expect(service.createPaymentMethod).not.toHaveBeenCalled();
});

test.each([3, 4, 5, 7, 9, 14, 15, 16])("subscription updates initialize method %s's captured redirect bridge", async (type) => {
  const options = await prepareSavedPayment(guildId, ME.id, { ...source, type }, true);
  expect(options.return_url).toBe(`https://discord.com/api/v9/billing/popup-bridge/${type}/callback/server-issued-state/success`);
});

test.each([1, 2, 6, 11, 19, 21])("captured tokenless method %s does not collect device data or synthesize a token", async (type) => {
  expect(await prepareSavedPayment(guildId, ME.id, { ...source, type }, false)).toEqual({ payment_source_token: null, return_url: null });
  expect(service.request).not.toHaveBeenCalled();
  expect(service.createPaymentMethod).not.toHaveBeenCalled();
});

test("provider errors and an account change during tokenization abort initialization", async () => {
  service.createPaymentMethod.mockResolvedValueOnce({ error: { message: "Provider declined tokenization" } });
  await expect(prepareSavedPayment(guildId, ME.id, { ...source, type: 5 }, false)).rejects.toThrow("Provider declined tokenization");
  service.createPaymentMethod.mockImplementationOnce(async () => { emit("LOGOUT", {}); return { paymentMethod: { id: "pm_previous_account" } }; });
  await expect(prepareSavedPayment(guildId, ME.id, { ...source, type: 5 }, false)).rejects.toMatchObject({ name: "AbortError" });
});

test("global saved-payment preparation needs no server and rejects a replaced session's provider result", async () => {
  const snapshot = buildSnapshot(createState());
  snapshot.guilds = [];
  emit("READY", snapshot);
  expect(await prepareSavedPayment(null, ME.id, { ...source, type: 5 }, false)).toEqual({ payment_source_token: "pm_provider_issued", return_url: null });
  service.createPaymentMethod.mockImplementationOnce(async () => {
    emit("READY", snapshot);
    return { paymentMethod: { id: "pm_previous_session" } };
  });
  await expect(prepareSavedPayment(null, ME.id, { ...source, type: 5 }, false)).rejects.toMatchObject({ name: "AbortError" });
});

test.each([5, 15])("a saved method %s missing its required bank is not sent to the provider", async (type) => {
  await expect(prepareSavedPayment(guildId, ME.id, { ...source, type, bank: undefined }, false)).rejects.toThrow();
  expect(service.createPaymentMethod).not.toHaveBeenCalled();
});

test("native isolation refusal prevents tokenizing a saved bank method", async () => {
  service.startPaymentSDKHost.mockRejectedValueOnce(new Error("Native payment isolation is unavailable"));
  await expect(prepareSavedPayment(null, ME.id, { ...source, type: 5 }, false)).rejects.toThrow("Native payment isolation is unavailable");
  expect(service.createPaymentMethod).not.toHaveBeenCalled();
  expect(service.request).not.toHaveBeenCalled();
});

test("a READY replacement during host startup cannot initialize a payment method", async () => {
  service.startPaymentSDKHost.mockImplementationOnce(async () => {
    emit("READY", buildSnapshot(createState()));
  });
  await expect(prepareSavedPayment(null, ME.id, { ...source, type: 5 }, false)).rejects.toMatchObject({ name: "AbortError" });
  expect(service.createPaymentMethod).not.toHaveBeenCalled();
  expect(service.request).not.toHaveBeenCalled();
});
