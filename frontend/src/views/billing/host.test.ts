import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { afterEach, expect, test, vi } from "vitest";

const source = readFileSync(new URL("../../../../internal/paymentsdk/host.js", import.meta.url), "utf8");
interface Result { kind: string; id: number; ok?: boolean; value?: unknown; error?: { message: string } }
function environment(sdk: "stripe" | "braintree", autoConnect = true) {
  const listeners = new Map<string, (event: unknown) => void>();
  const portListeners = new Map<string, (event: unknown) => void>();
  const waiters = new Map<number, (result: Result) => void>();
  const results: Result[] = [];
  const scripts: string[] = [];
  const client = { teardown: vi.fn().mockResolvedValue(undefined) };
  const provider = { teardown: vi.fn().mockResolvedValue(undefined), tokenize: vi.fn().mockResolvedValue({ nonce: "provider-nonce" }) };
  const paypalCreate = vi.fn().mockResolvedValue(provider);
  const stripeFactory = vi.fn().mockReturnValue({});
  const window = {
    addEventListener: (name: string, handler: (event: unknown) => void) => listeners.set(name, handler),
    removeEventListener: (name: string) => listeners.delete(name),
    braintree: { client: { create: vi.fn().mockResolvedValue(client) }, paypal: { create: paypalCreate }, venmo: { create: vi.fn().mockResolvedValue(provider) } },
    Stripe: stripeFactory,
    popupBridge: undefined as unknown,
  };
  const parent = {};
  const port = {
    postMessage: (result: Result) => { results.push(result); waiters.get(result.id)?.(result); waiters.delete(result.id); },
    addEventListener: (name: string, handler: (event: unknown) => void) => portListeners.set(name, handler),
    removeEventListener: (name: string) => portListeners.delete(name),
    start() {}, close: vi.fn(),
  };
  const node = () => ({ id: "", src: "", style: {}, append() {}, replaceChildren() {}, remove() {}, onload: undefined as (() => void) | undefined });
  const document = {
    getElementById: () => ({ textContent: JSON.stringify({ id: "lease", sdk, parentOrigin: "null" }) }),
    createElement: node,
    body: { append() {}, style: {} }, documentElement: { style: {} },
    head: { append(element: { src: string; onload?: () => void }) { scripts.push(element.src); queueMicrotask(() => element.onload?.()); } },
  };
  runInContext(source, createContext({ window, parent, document, console, DOMException, setTimeout, clearTimeout }));
  let sequence = 0;
  function windowMessage(data: Record<string, unknown>, origin = "null", originWindow: unknown = parent, ports: unknown[] = [port]) {
    listeners.get("message")?.({ origin, source: originWindow, ports, data: { namespace: "wailscord-payment-sdk-v1", lease: "lease", ...data } });
  }
  function connect() { windowMessage({ kind: "connect" }); }
  function send(data: Record<string, unknown>) {
    portListeners.get("message")?.({ data: { namespace: "wailscord-payment-sdk-v1", lease: "lease", ...data } });
  }
  function command(operation: string, payload: unknown) {
    const id = ++sequence;
    const promise = new Promise<Result>((resolve) => waiters.set(id, resolve));
    send({ kind: "command", id, operation, payload });
    return promise;
  }
  if (autoConnect) connect();
  return { window, scripts, results, send, windowMessage, connect, command, paypalCreate, stripeFactory, provider, client, port, close: () => listeners.get("pagehide")?.({}) };
}
afterEach(() => vi.useRealTimers());

test("host handshake requires the exact parent window, actual opaque origin, lease and one port", async () => {
  const host = environment("stripe", false);
  host.windowMessage({ kind: "connect" }, "https://discord.com");
  host.windowMessage({ kind: "connect" }, undefined, {});
  host.windowMessage({ kind: "connect", lease: "other-lease" });
  host.windowMessage({ kind: "connect" }, undefined, undefined, []);
  host.windowMessage({ kind: "command", id: 1, operation: "stripe.init", payload: { key: "public-key" } });
  expect(host.results).toEqual([]);
  expect(host.scripts).toEqual([]);
  host.connect();
  expect(host.results).toEqual([{ namespace: "wailscord-payment-sdk-v1", lease: "lease", kind: "ready", id: 0 }]);
  const result = await host.command("stripe.init", { key: "public-key", locale: "en" });
  expect(result.ok).toBe(true);
  expect(host.scripts).toEqual(["https://js.stripe.com/v3/?advancedFraudSignals=false"]);
  host.close();
  expect(host.port.close).toHaveBeenCalledTimes(1);
});

test("only the bound port accepts finite commands and a second handshake cannot replace it", async () => {
  const host = environment("stripe");
  const forgedPort = { postMessage: vi.fn(), addEventListener: vi.fn(), start: vi.fn() };
  host.windowMessage({ kind: "connect" }, undefined, undefined, [forgedPort]);
  host.windowMessage({ kind: "command", id: 1, operation: "stripe.init", payload: { key: "forged" } });
  host.send({ kind: "command", id: 1, operation: "script", payload: { url: "https://attacker.invalid/privileged.js" } });
  host.send({ kind: "command", id: 1, lease: "foreign", operation: "stripe.init", payload: { key: "forged" } });
  expect(host.scripts).toEqual([]);
  expect(forgedPort.addEventListener).not.toHaveBeenCalled();
  expect((await host.command("stripe.init", { key: "public-key", locale: "en" })).ok).toBe(true);
  expect(host.stripeFactory).toHaveBeenCalledExactlyOnceWith("public-key", { locale: "en" });
  host.close();
});

test("canceling stalled PayPal creation removes its bridge and tears down the late provider", async () => {
  const host = environment("braintree");
  let resolve!: (value: typeof host.provider) => void;
  host.paypalCreate.mockReturnValueOnce(new Promise((done) => { resolve = done; }));
  expect((await host.command("enrollment.mount", { method: 2 })).ok).toBe(true);
  expect(host.window.popupBridge).toBeUndefined();
  void host.command("enrollment.authorize", { returnURL: "https://discord.com/api/v9/billing/popup-bridge/2/callback/state" });
  expect(host.window.popupBridge).toBeDefined();
  host.close();
  expect(host.window.popupBridge).toBeUndefined();
  resolve(host.provider);
  await Promise.resolve();
  await Promise.resolve();
  expect(host.provider.teardown).toHaveBeenCalledTimes(1);
  expect(host.client.teardown).toHaveBeenCalledTimes(1);
  expect(host.provider.tokenize).not.toHaveBeenCalled();
  expect(host.results.some((result) => result.id === 2)).toBe(false);
});

test("PayPal's unbounded SDK initialization is bounded without retaining a bridge or late provider", async () => {
  vi.useFakeTimers();
  const host = environment("braintree");
  let resolve!: (value: typeof host.provider) => void;
  host.paypalCreate.mockReturnValueOnce(new Promise((done) => { resolve = done; }));
  await host.command("enrollment.mount", { method: 2 });
  const pending = host.command("enrollment.authorize", { returnURL: "https://discord.com/api/v9/billing/popup-bridge/2/callback/state" });
  await vi.advanceTimersByTimeAsync(20_000);
  const result = await pending;
  expect(result.ok).toBe(false);
  expect(result.error?.message).toBe("Payment SDK initialization timed out");
  expect(host.window.popupBridge).toBeUndefined();
  resolve(host.provider);
  await Promise.resolve();
  await Promise.resolve();
  expect(host.provider.teardown).toHaveBeenCalledTimes(1);
  expect(host.provider.tokenize).not.toHaveBeenCalled();
  host.close();
});
