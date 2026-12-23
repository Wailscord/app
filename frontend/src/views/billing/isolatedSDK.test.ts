import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { emit } from "@/stores/dispatcher";
import { PaymentSDKHost, paymentSDKNamespace } from "./isolatedSDK";
import type { PaymentSDKHost as Lease } from "@/platform/types";

const native = vi.hoisted(() => ({ startPaymentSDKHost: vi.fn(), stopPaymentSDKHost: vi.fn(), configurePaymentSDKPopup: vi.fn() }));
vi.mock("@/platform/native", () => ({ AppService: native, proxied: (url: string) => url }));
class Port {
  peer?: Port;
  closed = false;
  listeners = new Set<(event: MessageEvent) => void>();
  sent: Record<string, unknown>[] = [];
  addEventListener(_name: string, handler: (event: MessageEvent) => void) { this.listeners.add(handler); }
  removeEventListener(_name: string, handler: (event: MessageEvent) => void) { this.listeners.delete(handler); }
  start() {}
  close() { this.closed = true; this.listeners.clear(); }
  postMessage(data: Record<string, unknown>) {
    this.sent.push(data);
    queueMicrotask(() => { if (!this.closed && this.peer && !this.peer.closed) for (const listener of this.peer.listeners) listener({ data } as MessageEvent); });
  }
}
class Channel {
  port1 = new Port();
  port2 = new Port();
  constructor() { this.port1.peer = this.port2; this.port2.peer = this.port1; channels.push(this); }
}
class Node {
  parentElement: Node | null = null;
  children: Node[] = [];
  hidden = false;
  src = "";
  modal = false;
  open = false;
  style = {};
  classList = { add: vi.fn(), remove: vi.fn() };
  attributes = new Map<string, string>();
  listeners = new Map<string, Set<(event: { preventDefault(): void }) => void>>();
  port?: Port;
  get isConnected(): boolean { return this === body || this.parentElement?.isConnected === true; }
  contentWindow = { postMessage: vi.fn((_data: unknown, _origin: string, ports: Port[]) => { [this.port] = ports; }) };
  addEventListener(name: string, handler: (event: { preventDefault(): void }) => void) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name)?.add(handler);
  }
  removeEventListener(name: string, handler: (event: { preventDefault(): void }) => void) { this.listeners.get(name)?.delete(handler); }
  dispatch(name: string) { for (const listener of this.listeners.get(name) ?? []) listener({ preventDefault() {} }); }
  load() { this.dispatch("load"); }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  removeAttribute(name: string) { this.attributes.delete(name); if (name === "style") this.style = {}; }
  show() { this.open = true; this.modal = false; }
  showModal() { this.open = true; this.modal = true; }
  close() { this.open = false; this.modal = false; }
  focus() {}
  getBoundingClientRect() { return { left: 20, top: 20, right: 620, bottom: 340 }; }
  append(...nodes: Node[]) { for (const node of nodes) { node.remove(); node.parentElement = this; this.children.push(node); } }
  discardContext() { this.port?.close(); for (const child of this.children) child.discardContext(); }
  remove() {
    if (this.isConnected) this.discardContext();
    if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((node) => node !== this);
    this.parentElement = null;
  }
}
let frames: Node[];
let body: Node;
let channels: Channel[];
let leaseSequence: number;
let frameCreated: ((frame: Node) => void) | undefined;
function message(frame: Node, data: Record<string, unknown>) {
  frame.port?.postMessage({ namespace: paymentSDKNamespace, lease: `lease-${leaseSequence}`, ...data });
}
async function start(sdk: "stripe" | "braintree" = "stripe") {
  const created = new Promise<Node>((resolve) => { frameCreated = resolve; });
  const pending = PaymentSDKHost.start(ME.id, sdk);
  const frame = await created;
  frame.load();
  message(frame, { kind: "ready", id: 0 });
  return { host: await pending, frame };
}
beforeEach(() => {
  frames = []; body = new Node(); leaseSequence = 0; channels = []; frameCreated = undefined;
  vi.stubGlobal("MessageChannel", Channel);
  vi.stubGlobal("document", { body, activeElement: null, createElement: (tag: string) => {
    if (!["iframe", "dialog", "button"].includes(tag)) throw new Error("Unexpected privileged-document element");
    const node = new Node();
    if (tag === "iframe") { frames.push(node); frameCreated?.(node); frameCreated = undefined; }
    return node;
  } });
  vi.stubGlobal("HTMLElement", Node);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {}, innerWidth: 1000, innerHeight: 800 });
  vi.stubGlobal("getComputedStyle", () => ({ borderLeftWidth: "0", borderRightWidth: "0", borderTopWidth: "0", borderBottomWidth: "0",
    paddingLeft: "0", paddingRight: "0", paddingTop: "0", paddingBottom: "0", overflowX: "visible", overflowY: "visible" }));
  native.startPaymentSDKHost.mockReset().mockImplementation(async () => {
    const id = ++leaseSequence;
    return { id: `lease-${id}`, origin: `http://127.0.0.1:${31000 + id}`, url: `http://127.0.0.1:${31000 + id}/unguessable-lease/index.html` };
  });
  native.stopPaymentSDKHost.mockReset().mockResolvedValue(undefined);
  native.configurePaymentSDKPopup.mockReset().mockResolvedValue(undefined);
  emit("READY", buildSnapshot(createState()));
});
afterEach(() => { emit("LOGOUT", {}); vi.unstubAllGlobals(); vi.useRealTimers(); });

test("only the transferred host port and matching lease can supply a tokenization result", async () => {
  const { host, frame } = await start();
  let settled = false;
  const pending = host.request("stripe.card.token", {}).finally(() => { settled = true; });
  const foreign = new Channel();
  foreign.port2.postMessage({ namespace: paymentSDKNamespace, lease: "lease-1", kind: "result", id: 1, ok: true, value: { token: { id: "forged" } } });
  message(frame, { kind: "result", lease: "other-attempt", id: 1, ok: true, value: { token: { id: "forged" } } });
  message(frame, { kind: "result", id: 2, ok: true, value: { token: { id: "forged" } } });
  await Promise.resolve(); await Promise.resolve();
  expect(settled).toBe(false);
  message(frame, { kind: "result", id: 1, ok: true, value: { token: { id: "provider-issued" } } });
  await expect(pending).resolves.toEqual({ token: { id: "provider-issued" } });
  expect(frame.contentWindow.postMessage).toHaveBeenCalledExactlyOnceWith({ namespace: paymentSDKNamespace, lease: "lease-1", kind: "connect" }, "http://127.0.0.1:31001", [frame.port]);
  foreign.port1.close(); foreign.port2.close();
});

test("SDK handoffs reject generic APIs and replays", async () => {
  const { host, frame } = await start("braintree");
  const handler = vi.fn().mockResolvedValue("server-token");
  host.handlePaymentRequests(handler);
  message(frame, { kind: "request", id: 1, request: { operation: "api", path: "/users/@me" } });
  await Promise.resolve();
  expect(handler).not.toHaveBeenCalled();
  message(frame, { kind: "request", id: 1, request: { operation: "paypal.agreement", returnURL: "return", cancelURL: "cancel" } });
  message(frame, { kind: "request", id: 1, request: { operation: "paypal.agreement", returnURL: "return", cancelURL: "cancel" } });
  await Promise.resolve();
  expect(handler).toHaveBeenCalledTimes(1);
});

test("cancellation detaches the iframe, closes its port and rejects pending work before native release", async () => {
  const { host, frame } = await start();
  const channel = channels[0];
  const releases: { parent: Node | null; portClosed: boolean }[] = [];
  native.stopPaymentSDKHost.mockImplementation(async () => { releases.push({ parent: frame.parentElement, portClosed: channel.port1.closed }); });
  const controller = new AbortController();
  const pending = host.request("stripe.card.token", {}, controller.signal);
  const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
  controller.abort();
  message(frame, { kind: "result", id: 1, ok: true, value: { token: { id: "late-token" } } });
  await rejected;
  host.destroy();
  expect(native.stopPaymentSDKHost).toHaveBeenCalledExactlyOnceWith("lease-1");
  expect(releases).toEqual([{ parent: null, portClosed: true }]);
});

test("a canceled native start releases its late lease without creating a document or channel", async () => {
  let resolve!: (lease: Lease) => void;
  native.startPaymentSDKHost.mockReturnValueOnce(new Promise<Lease>((done) => { resolve = done; }));
  const controller = new AbortController();
  const pending = PaymentSDKHost.start(ME.id, "stripe", controller.signal);
  controller.abort();
  resolve({ id: "late-lease", origin: "http://127.0.0.1:31001", url: "http://127.0.0.1:31001/lease/index.html" });
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(frames).toEqual([]);
  expect(channels).toEqual([]);
  expect(native.stopPaymentSDKHost).toHaveBeenCalledExactlyOnceWith("late-lease");
});

test("a native start that never replies times out before creating a document and releases any late lease", async () => {
  vi.useFakeTimers();
  let resolve!: (lease: Lease) => void;
  native.startPaymentSDKHost.mockReturnValueOnce(new Promise<Lease>((done) => { resolve = done; }));
  const pending = PaymentSDKHost.start(ME.id, "stripe");
  const rejected = expect(pending).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(20_000);
  await rejected;
  expect(frames).toEqual([]);
  resolve({ id: "expired-lease", origin: "http://127.0.0.1:31001", url: "http://127.0.0.1:31001/lease/index.html" });
  await Promise.resolve();
  expect(native.stopPaymentSDKHost).toHaveBeenCalledExactlyOnceWith("expired-lease");
  expect(frames).toEqual([]);
});

test.each(["READY", "LOGOUT", "CONNECTION_CLOSED"])("%s cancels an outstanding native start without waiting for native delivery", async (event) => {
  let resolve!: (lease: Lease) => void;
  native.startPaymentSDKHost.mockReturnValueOnce(new Promise<Lease>((done) => { resolve = done; }));
  const pending = PaymentSDKHost.start(ME.id, "stripe");
  const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
  if (event === "READY") emit("READY", buildSnapshot(createState()));
  else emit(event, {});
  await rejected;
  expect(frames).toEqual([]);
  resolve({ id: "revoked-start", origin: "http://127.0.0.1:31001", url: "http://127.0.0.1:31001/lease/index.html" });
  await Promise.resolve();
  expect(native.stopPaymentSDKHost).toHaveBeenCalledExactlyOnceWith("revoked-start");
});

test("READY revokes old RPCs and an old destroy cannot release a newer lease", async () => {
  const first = await start();
  const pending = first.host.request("stripe.method.create", {});
  const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
  emit("READY", buildSnapshot(createState()));
  await rejected;
  const second = await start();
  first.host.destroy();
  expect(second.frame.parentElement?.parentElement).toBe(body);
  expect(native.stopPaymentSDKHost.mock.calls).toEqual([["lease-1"]]);
  second.host.destroy();
  expect(native.stopPaymentSDKHost.mock.calls).toEqual([["lease-1"], ["lease-2"]]);
});

test("initialization is bounded and native refusal never creates an iframe", async () => {
  native.startPaymentSDKHost.mockRejectedValueOnce(new Error("Bridge isolation unavailable"));
  await expect(PaymentSDKHost.start(ME.id, "stripe")).rejects.toThrow("Bridge isolation unavailable");
  expect(frames).toEqual([]);
  vi.useFakeTimers();
  const pending = PaymentSDKHost.start(ME.id, "stripe");
  const rejected = expect(pending).rejects.toThrow();
  await Promise.resolve();
  await vi.advanceTimersByTimeAsync(20_000);
  await rejected;
  expect(body.children).toEqual([]);
  expect(channels[0].port1.closed).toBe(true);
  expect(channels[0].port2.closed).toBe(true);
  expect(native.stopPaymentSDKHost).toHaveBeenCalledExactlyOnceWith("lease-1");
});

test("navigation destroys the bound host instead of transferring authority into a replacement document", async () => {
  const { host, frame } = await start();
  const pending = host.request("stripe.card.token", {});
  const rejected = expect(pending).rejects.toThrow();
  frame.load();
  await rejected;
  expect(frame.contentWindow.postMessage).toHaveBeenCalledTimes(1);
  expect(frame.parentElement).toBeNull();
  expect(native.stopPaymentSDKHost).toHaveBeenCalledExactlyOnceWith("lease-1");
});

test("mounting and presenting never detach the connected frame or its permanent ancestors", async () => {
  const { host, frame } = await start();
  const surface = frame.parentElement;
  const anchor = new Node();
  body.append(anchor);
  host.mount(anchor as unknown as HTMLElement);
  expect(frame.parentElement).toBe(surface);
  expect(surface?.parentElement).toBe(body);
  const pending = host.present(() => host.request("stripe.card.token", {}));
  expect(surface?.modal).toBe(true);
  message(frame, { kind: "result", id: 1, ok: true, value: { token: { id: "provider-token" } } });
  await expect(pending).resolves.toEqual({ token: { id: "provider-token" } });
  expect(surface?.modal).toBe(false);
  expect(surface?.open).toBe(true);
  expect(frame.port?.closed).toBe(false);
  expect(frame.parentElement).toBe(surface);
  expect(surface?.parentElement).toBe(body);
  const returned = host.request("stripe.card.token", {});
  message(frame, { kind: "result", id: 2, ok: true, value: { token: { id: "returned-token" } } });
  await expect(returned).resolves.toEqual({ token: { id: "returned-token" } });
});

test("canceling a visible challenge tears down its RPC and native lease", async () => {
  const { host, frame } = await start();
  const surface = frame.parentElement;
  const pending = host.present(() => host.request("stripe.confirmCardPayment", ["pi_current_secret_key"]));
  const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
  surface?.dispatch("cancel");
  await rejected;
  expect(frame.parentElement).toBeNull();
  expect(surface?.parentElement).toBeNull();
  expect(frame.port?.closed).toBe(true);
  expect(native.stopPaymentSDKHost).toHaveBeenCalledExactlyOnceWith("lease-1");
});

test.each([
  ["stripe.init", {}, {}],
  ["stripe.card.mount", {}, true],
  ["stripe.card.token", {}, { token: {} }],
  ["stripe.card.token", {}, { token: { id: " " } }],
  ["stripe.method.create", {}, { paymentMethod: { id: 123 } }],
  ["stripe.method.create", {}, { error: "declined" }],
  ["stripe.method.create", {}, { error: { message: "declined" }, paymentMethod: { id: "ambiguous" } }],
  ["stripe.confirmCardPayment", ["pi_current_secret_key"], { paymentIntent: { id: "pi_current", status: "invented" } }],
  ["stripe.confirmCardPayment", ["pi_current_secret_key"], { paymentIntent: { id: "pi_other", status: "succeeded" } }],
  ["stripe.confirmCardPayment", ["pi_current_secret_key"], { paymentIntent: { id: "pi_current", status: "requires_action", next_action: { redirect_to_url: { url: "https://example.invalid" } } } }],
  ["stripe.confirmCardSetup", ["seti_current_secret_key"], { setupIntent: { id: "seti_current", status: "succeeded", payment_method: "" } }],
  ["paypal.callback", {}, { token: "unexpected" }],
] as const)("malformed successful %s results never reach privileged consumers", async (operation, payload, value) => {
  const { host, frame } = await start();
  const pending = host.request(operation, payload);
  message(frame, { kind: "result", id: 1, ok: true, value });
  await expect(pending).rejects.toThrow("Invalid payment SDK result");
  expect(native.stopPaymentSDKHost).toHaveBeenCalledExactlyOnceWith("lease-1");
});

test.each([
  [2, { token: "" }], [11, { token: 123 }], [17, {}],
  [5, { bank: "" }], [15, { bank: {} }], [16, { bank: " " }],
  [20, { paymentMethod: { id: "pm_current", billing_details: { tax_id: "" } } }],
  [99, { setupIntent: { id: "seti_other", status: "succeeded", payment_method: "pm_current" } }],
] as const)("enrollment %s cannot authorize with a malformed or unrelated provider result", async (method, value) => {
  const { host, frame } = await start();
  const mounted = host.request("enrollment.mount", { method });
  message(frame, { kind: "result", id: 1, ok: true, value: undefined });
  await mounted;
  const pending = host.request("enrollment.authorize", { clientSecret: "seti_current_secret_key" });
  message(frame, { kind: "result", id: 2, ok: true, value });
  await expect(pending).rejects.toThrow("Invalid payment SDK result");
});

test("web-login authorization is bound to the exact live native lease", async () => {
  const { host } = await start("braintree");
  await host.configureVenmoWebLogin();
  expect(native.configurePaymentSDKPopup).toHaveBeenCalledExactlyOnceWith("lease-1", "venmo-web-login");
  host.destroy();
  await expect(host.configureVenmoWebLogin()).rejects.toMatchObject({ name: "AbortError" });
  expect(native.configurePaymentSDKPopup).toHaveBeenCalledTimes(1);
});
