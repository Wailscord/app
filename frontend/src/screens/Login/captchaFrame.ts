import { AppService } from "@/platform/native";
import type { CaptchaSolution, DiscordError, PaymentSDKHost } from "@/platform/types";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";

const namespace = "wailscord-captcha-v1";
export type ChallengeState = "loading" | "ready" | "expanded" | "failed" | "unsupported";

interface FrameOptions {
  challenge: DiscordError;
  title: string;
  loginPrompt?: string;
  ticket?: string;
  signal?: AbortSignal;
  state: (state: ChallengeState) => void;
  solved: (solution: CaptchaSolution) => void;
}

function release(host: PaymentSDKHost) {
  void AppService.stopPaymentSDKHost(host.id).catch(console.error);
}

function providerFrame(host: PaymentSDKHost, title: string, connect: () => void, fail: () => void) {
  const url = new URL(host.url);
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !url.port || url.origin !== host.origin ||
    !/^[A-Z2-7]{26,}$/.test(host.id) || host.url !== `${host.origin}/${host.id}/index.html`) {
    throw new Error("Invalid verification origin");
  }
  const frame = document.createElement("iframe");
  frame.title = title;
  frame.className = "captchaWidget";
  frame.referrerPolicy = "no-referrer";
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
  frame.addEventListener("load", connect);
  frame.addEventListener("error", fail);
  frame.src = host.url;
  return frame;
}

function widgetOptions(provider: string, challenge: DiscordError) {
  switch (provider) {
    case "hcaptcha": return { rqdata: challenge.captcha_rqdata, invisible: challenge.should_serve_invisible === true };
    case "recaptcha_enterprise": return { action: challenge.user_flow };
    default: return {};
  }
}

function signedInScope() {
  const { currentUserId, authSession } = useUserStore.getState();
  const { sessionId, generation } = useLurkingStore.getState();
  return {
    account: currentUserId ?? "", sessionId,
    current() {
      const user = useUserStore.getState(), gateway = useLurkingStore.getState();
      return currentUserId && sessionId && user.currentUserId === currentUserId && user.authSession === authSession &&
        gateway.connected && gateway.generation === generation && gateway.sessionId === sessionId;
    },
  };
}

export function mountCaptcha(container: HTMLElement, { challenge, title, loginPrompt, ticket, signal, state, solved }: FrameOptions) {
  if (signal?.aborted) return;
  const provider = challenge.captcha_service || "recaptcha";
  const sitekey = challenge.captcha_sitekey;
  if (typeof sitekey !== "string" || !sitekey.trim() || !["hcaptcha", "turnstile", "recaptcha", "recaptcha_enterprise"].includes(provider)) {
    state("unsupported");
    return;
  }
  const scope = loginPrompt === undefined ? signedInScope() : undefined;
  let closed = false;
  let lease: PaymentSDKHost | undefined;
  let frame: HTMLIFrameElement | undefined;
  let port: MessagePort | undefined;
  let offUser: (() => void) | undefined, offSession: (() => void) | undefined;
  const timeout = setTimeout(fail, 30_000);
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    signal?.removeEventListener("abort", close);
    offUser?.();
    offSession?.();
    port?.close();
    frame?.remove();
    if (lease) release(lease);
  }
  function fail() {
    if (closed) return;
    close();
    state("failed");
  }
  function check() {
    if (scope && !scope.current()) fail();
    return !closed;
  }
  function receive({ data }: MessageEvent) {
    if (!check() || data?.namespace !== namespace || data.lease !== lease?.id) return;
    switch (data.kind) {
      case "ready": case "expanded":
        clearTimeout(timeout);
        state(data.kind);
        break;
      case "error": fail(); break;
      case "solved":
        if (typeof data.key !== "string" || !data.key.trim() || data.key.length > 65536 || /[\r\n]/.test(data.key)) return fail();
        close();
        solved({ key: data.key, rqtoken: challenge.captcha_rqtoken, sessionId: challenge.captcha_session_id });
        break;
    }
  }
  function connect() {
    if (!check()) return;
    if (port || !frame?.contentWindow || !lease) return fail();
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessage = receive;
    port.onmessageerror = fail;
    const message = { namespace, lease: lease.id, kind: "connect", sitekey, ...widgetOptions(provider, challenge) };
    try { frame.contentWindow.postMessage(message, lease.origin, [channel.port2]); }
    catch { channel.port2.close(); fail(); }
  }
  async function start() {
    const host = await AppService.startCaptchaHost(provider, scope?.account ?? "", scope?.sessionId ?? "", loginPrompt ?? "", ticket ?? "");
    if (closed) return release(host);
    lease = host;
    if (!check()) return;
    frame = providerFrame(host, title, connect, fail);
    container.append(frame);
  }
  signal?.addEventListener("abort", close, { once: true });
  if (scope) {
    offUser = useUserStore.subscribe(check);
    offSession = useLurkingStore.subscribe(check);
  }
  state("loading");
  if (check()) void start().catch(fail);
  return close;
}
