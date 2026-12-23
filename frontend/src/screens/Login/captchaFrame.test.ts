import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { mountCaptcha } from "./captchaFrame";

const native = vi.hoisted(() => ({ startCaptchaHost: vi.fn(), stopPaymentSDKHost: vi.fn() }));
vi.mock("@/platform/native", () => ({ AppService: native, proxied: (url: string) => url }));
const id = "ABCDEFGHIJKLMNOPQRSTUVWXYZ", origin = "http://127.0.0.1:41821";
const lease = { id, origin, url: `${origin}/${id}/index.html` };
const state = vi.fn(), solved = vi.fn();
const source = readFileSync(new URL("../../../../internal/paymentsdk/challenge.js", import.meta.url), "utf8");
const providerData = { captcha_sitekey: "public-site", captcha_rqdata: "challenge-data", should_serve_invisible: true,
  user_flow: "account_login", captcha_session_id: "private-session", captcha_rqtoken: "private-request" };

class Frame extends EventTarget {
  contentWindow = { postMessage: vi.fn() };
  setAttribute = vi.fn();
  remove = vi.fn();
  load() { this.dispatchEvent(new Event("load")); }
}
const frames: Frame[] = [];
const mount = (provider: string, extra: Partial<Parameters<typeof mountCaptcha>[1]> = {}) => mountCaptcha(
  { append: (frame: Frame) => frames.push(frame) } as unknown as HTMLElement,
  { state, solved, title: "Verification", loginPrompt: "add-prompt", ticket: "private-ticket",
    challenge: { captcha_service: provider, ...providerData }, ...extra },
);

beforeEach(() => {
  vi.clearAllMocks();
  frames.length = 0;
  vi.stubGlobal("document", { createElement: (tag: string) => {
    if (tag !== "iframe") throw new Error("Attempt to execute external code in the app");
    return new Frame();
  } });
  native.startCaptchaHost.mockResolvedValue(lease);
  native.stopPaymentSDKHost.mockResolvedValue(undefined);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function widget(sdk: string) {
  const listeners = new Map<string, (event: unknown) => void>();
  const scripts: { src: string; onload?: () => void }[] = [];
  const api = { render: vi.fn().mockReturnValue(3), setData: vi.fn(), execute: vi.fn(),
    enterprise: { ready: (fn: () => void) => fn(), execute: vi.fn().mockRejectedValue(new Error("unavailable")) } };
  const parent = {};
  const frameWindow = {
    addEventListener: (key: string, fn: (event: unknown) => void) => listeners.set(key, fn),
    removeEventListener: (key: string) => listeners.delete(key),
    hcaptcha: api, turnstile: api, grecaptcha: api, onChallengeReady: undefined as (() => void) | undefined,
  };
  const document = {
    getElementById: () => ({ textContent: JSON.stringify({ id, sdk, parentOrigin: "null" }) }),
    createElement: () => ({}), head: { append: (script: { src: string }) => scripts.push(script) }, body: { style: {}, append() {} },
  };
  runInContext(source, createContext({ parent, document, window: frameWindow }));
  function connect(data: unknown, ports: MessagePort[], sender = parent, from = "null") {
    listeners.get("message")?.({ data, ports, source: sender, origin: from });
  }
  return { connect, parent, scripts, api, ready: () => (scripts[0].onload ?? frameWindow.onChallengeReady)?.() };
}

test.each([
  ["hcaptcha", "js.hcaptcha.com", { rqdata: "challenge-data", invisible: true }],
  ["recaptcha", "recaptcha.net", {}],
  ["recaptcha_enterprise", "www.google.com", { action: "account_login" }],
  ["turnstile", "challenges.cloudflare.com", {}],
] as const)("%s receives only its own widget parameters after an exact handshake", async (provider, domain, extra) => {
  const close = mount(provider);
  await Promise.resolve();
  const frame = frames[0];
  expect(frame.setAttribute).toHaveBeenCalledWith("sandbox", "allow-scripts allow-same-origin");
  frame.load();
  const [message, target, ports] = frame.contentWindow.postMessage.mock.calls[0];
  expect(target).toBe(origin);
  expect(message).toEqual({ namespace: "wailscord-captcha-v1", lease: id, kind: "connect", sitekey: "public-site", ...extra });
  const host = widget(provider);
  host.connect(message, ports, {});
  host.connect(message, ports, host.parent, "https://discord.com");
  host.connect({ ...message, lease: "other" }, ports);
  host.connect(message, []);
  expect(host.scripts).toEqual([]);
  host.connect(message, ports);
  host.connect(message, ports);
  expect(host.scripts).toHaveLength(1);
  expect(new URL(host.scripts[0].src).origin).toBe(`https://${domain}`);
  host.ready();
  if (provider === "recaptcha_enterprise") {
    expect(host.api.enterprise.execute).toHaveBeenCalledExactlyOnceWith("public-site", { action: "account_login" });
  } else {
    const [, options] = host.api.render.mock.calls[0];
    expect(options.sitekey).toBe("public-site");
    if (provider === "hcaptcha") {
      expect(options.size).toBe("invisible");
      expect(host.api.setData).toHaveBeenCalledExactlyOnceWith(3, { rqdata: "challenge-data" });
      expect(host.api.execute).toHaveBeenCalledExactlyOnceWith(3);
      options["open-callback"]();
      await vi.waitFor(() => expect(state).toHaveBeenLastCalledWith("expanded"));
    } else {
      expect(host.api.execute).not.toHaveBeenCalled();
      if (provider === "turnstile") expect(options).toMatchObject({ size: "normal", retry: "never" });
      await vi.waitFor(() => expect(state).toHaveBeenLastCalledWith("ready"));
    }
    options["expired-callback"]();
    options["error-callback"]("domain error");
  }
  await vi.waitFor(() => expect(state).toHaveBeenLastCalledWith("failed"));
  close?.();
  expect(solved).not.toHaveBeenCalled();
  expect(frame.remove).toHaveBeenCalledTimes(1);
  expect(native.stopPaymentSDKHost).toHaveBeenCalledExactlyOnceWith(id);
});

test("an aborted prompt releases a late lease without creating a frame", async () => {
  const abort = new AbortController();
  mount("hcaptcha", { signal: abort.signal });
  abort.abort();
  await Promise.resolve();
  expect(frames).toEqual([]);
  expect(native.stopPaymentSDKHost).toHaveBeenCalledExactlyOnceWith(id);
  expect(state).not.toHaveBeenCalledWith("failed");
});

test("untrusted origins, missing sitekeys and unsupported providers cannot start a widget", async () => {
  mount("turnstile", { challenge: { captcha_service: "turnstile" } });
  mount("https://example.com");
  expect(state).toHaveBeenLastCalledWith("unsupported");
  expect(native.startCaptchaHost).not.toHaveBeenCalled();
  native.startCaptchaHost.mockResolvedValueOnce({ ...lease, url: `http://127.0.0.1:41821@other.example/${id}/index.html` });
  mount("turnstile");
  await vi.waitFor(() => expect(state).toHaveBeenLastCalledWith("failed"));
  expect(frames).toEqual([]);
  expect(native.stopPaymentSDKHost).toHaveBeenCalledExactlyOnceWith(id);
});

test("a timeout and a second load cannot replace the bound challenge document", async () => {
  vi.useFakeTimers();
  mount("turnstile");
  await Promise.resolve();
  vi.advanceTimersByTime(31_000);
  frames[0].load();
  expect(frames[0].contentWindow.postMessage).not.toHaveBeenCalled();
  expect(frames[0].remove).toHaveBeenCalledTimes(1);
  mount("recaptcha");
  await Promise.resolve();
  frames[1].load();
  frames[1].load();
  expect(frames[1].contentWindow.postMessage).toHaveBeenCalledTimes(1);
  expect(frames[1].remove).toHaveBeenCalledTimes(1);
  expect(state).toHaveBeenLastCalledWith("failed");
  frames[1].contentWindow.postMessage.mock.calls[0][2][0].close();
});

test("authentication rotation retires the widget even for the same account and READY", async () => {
  const oldUser = useUserStore.getState(), oldGateway = useLurkingStore.getState();
  try {
    useUserStore.setState({ currentUserId: "10", authSession: { hash: "device" } });
    useLurkingStore.setState({ connected: true, sessionId: "ready" });
    mount("recaptcha", { loginPrompt: undefined, ticket: undefined });
    await Promise.resolve();
    expect(native.startCaptchaHost).toHaveBeenCalledExactlyOnceWith("recaptcha", "10", "ready", "", "");
    useUserStore.setState({ authSession: { hash: "device" } });
    frames[0].load();
    expect(frames[0].contentWindow.postMessage).not.toHaveBeenCalled();
    expect(native.stopPaymentSDKHost).toHaveBeenCalledExactlyOnceWith(id);
    expect(solved).not.toHaveBeenCalled();
  } finally {
    useUserStore.setState(oldUser);
    useLurkingStore.setState(oldGateway);
  }
});
