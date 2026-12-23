import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { readStripePaymentIntent, stripePublishableKey } from "./isolatedStripeAPI";

const offline = vi.hoisted(() => ({ isMock: false, state: {}, read: vi.fn() }));
vi.mock("@/platform/native", () => ({ get isMock() { return offline.isMock; } }));
vi.mock("@/platform/mock/state", () => ({ mockState: () => offline.state }));
vi.mock("@/platform/mock/rest/billing", () => ({ readMockStripePaymentIntent: offline.read }));

const secret = "pi_current_secret_key";
const redirect = { id: "pi_current", object: "payment_intent", status: "requires_action", next_action: { type: "redirect_to_url", redirect_to_url: { url: "https://hooks.stripe.com/redirect/authenticate/src_current" } } };
const request = vi.fn();
beforeEach(() => {
  offline.isMock = false;
  offline.read.mockReset();
  request.mockReset().mockResolvedValue({ ok: true, json: async () => redirect });
  vi.stubGlobal("fetch", request);
});
afterEach(() => { vi.unstubAllGlobals(); });

test.each([undefined, "1527736866172829696", "1527736866177024000"])("Stripe authority for merchant %s uses only the exact intent retrieval endpoint and the SDK's publishable key", async (merchant) => {
  await expect(readStripePaymentIntent(secret, merchant)).resolves.toEqual(redirect);
  expect(request).toHaveBeenCalledExactlyOnceWith("https://api.stripe.com/v1/payment_intents/pi_current?client_secret=pi_current_secret_key", {
    method: "GET", headers: { Authorization: `Bearer ${stripePublishableKey(merchant)}` }, credentials: "omit", redirect: "error", cache: "no-store",
    referrerPolicy: "no-referrer", signal: expect.any(AbortSignal),
  });
});

test.each([
  "https://attacker.invalid/intent", "pi_current/../../users_secret_key", "pi_current_secret_", "seti_current_secret_key", "pi_current_secret_key?url=https://attacker.invalid",
])("an invalid client secret cannot select an authority request: %s", async (value) => {
  await expect(readStripePaymentIntent(value)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

test.each([
  null, [], {}, { ...redirect, id: "pi_other" }, { ...redirect, object: "setup_intent" }, { ...redirect, status: "invented" },
  { ...redirect, next_action: { redirect_to_url: { url: "https://attacker.invalid" } } },
])("malformed or unrelated authoritative responses cannot authorize a destination: %j", async (value) => {
  request.mockResolvedValueOnce({ ok: true, json: async () => value });
  await expect(readStripePaymentIntent(secret)).rejects.toThrow();
});

test("explicit offline mode reads only its matching mock payment state and still validates the returned intent", async () => {
  offline.isMock = true;
  offline.read.mockReturnValueOnce({ id: "pi_mock42", object: "payment_intent", status: "processing" });
  await expect(readStripePaymentIntent("pi_mock42_secret_offline")).resolves.toMatchObject({ id: "pi_mock42", status: "processing" });
  expect(request).not.toHaveBeenCalled();
  expect(offline.read).toHaveBeenCalledExactlyOnceWith(offline.state, "pi_mock42_secret_offline");
  offline.read.mockReturnValueOnce({ id: "pi_mock99", object: "payment_intent", status: "processing" });
  await expect(readStripePaymentIntent("pi_mock42_secret_offline")).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

test("a live authority failure never falls back to offline payment state", async () => {
  request.mockRejectedValueOnce(new Error("Live authority unavailable"));
  await expect(readStripePaymentIntent(secret)).rejects.toThrow("Live authority unavailable");
  expect(offline.read).not.toHaveBeenCalled();
});

test("HTTP failures never consume a response body as a successful intent", async () => {
  const json = vi.fn();
  request.mockResolvedValueOnce({ ok: false, json });
  await expect(readStripePaymentIntent(secret)).rejects.toThrow("Payment redirect verification unavailable");
  expect(json).not.toHaveBeenCalled();
});

test("a stalled authority read rejects when its finite deadline expires", async () => {
  vi.useFakeTimers();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation((milliseconds) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException("Authority timed out", "TimeoutError")), milliseconds);
    return controller.signal;
  });
  request.mockImplementation((_url, options: RequestInit) => new Promise((_resolve, reject) => {
    options.signal?.addEventListener("abort", () => reject(options.signal?.reason), { once: true });
  }));
  try {
    const pending = readStripePaymentIntent(secret);
    const rejected = expect(pending).rejects.toMatchObject({ name: "TimeoutError" });
    await vi.advanceTimersByTimeAsync(15_000);
    await rejected;
  } finally { timeout.mockRestore(); vi.useRealTimers(); }
});
