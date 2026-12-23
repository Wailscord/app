import { AppService } from "@/platform/native";
import type { PaymentSDK, PaymentSDKHost as Lease } from "@/platform/types";
import { on } from "@/stores/dispatcher";
import { useLurkingStore } from "@/stores/lurking";
import { billingAccess, billingSessionId } from "./data";
import { t } from "@/i18n";
import { PaymentSDKPresentation } from "./isolatedSDKPresentation";
import { validateSDKResult } from "./isolatedSDKResults";
import "./billing.css";

export const paymentSDKNamespace = "wailscord-payment-sdk-v1";
export type SDKOperation = "stripe.init" | "stripe.card.mount" | "stripe.card.token" | "stripe.method.create" |
  "stripe.confirmCardSetup" | "stripe.confirmCardPayment" | "stripe.confirmGiropayPayment" | "stripe.confirmSofortPayment" |
  "stripe.confirmP24Payment" | "stripe.confirmBancontactPayment" | "stripe.confirmEpsPayment" | "stripe.confirmIdealPayment" |
  "stripe.confirmSepaDebitPayment" | "stripe.confirmPixPayment" | "enrollment.mount" | "enrollment.authorize" | "paypal.callback";
export type SDKPaymentRequest = { operation: "paypal.agreement"; returnURL: string; cancelURL: string } | { operation: "paypal.open"; url: string };
interface SDKError { message: string; name?: string; code?: string }
interface Pending { resolve(value: unknown): void; reject(error: unknown): void; cleanup?(): void }
const hosts = new Set<PaymentSDKHost>();
const starting = new Set<AbortController>();
on(["READY", "LOGOUT", "CONNECTION_CLOSED"], () => {
  for (const controller of starting) controller.abort(new DOMException(t("ttkBhy"), "AbortError"));
  for (const host of hosts) host.destroy();
});

export class PaymentSDKHost {
  readonly frame: HTMLIFrameElement;
  private sequence = 0;
  private hostSequence = 0;
  private readonly pending = new Map<number, Pending>();
  private closed = false;
  private readonly controller = new AbortController();
  private readonly channel = new MessageChannel();
  private connected = false;
  onCardChange: ((complete: boolean) => void) | undefined;
  private paymentRequest: ((request: SDKPaymentRequest) => Promise<unknown>) | undefined;
  private readonly presentation: PaymentSDKPresentation;
  private enrollmentMethod: number | undefined;
  private readonly ready: Promise<unknown>;
  private constructor(private readonly lease: Lease, private readonly assertAccess: () => void) {
    this.presentation = new PaymentSDKPresentation("Payment provider", t("4gTnU0"), () => this.destroy());
    this.frame = this.presentation.frame;
    this.frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox");
    this.frame.setAttribute("allow", "payment");
    this.frame.referrerPolicy = "no-referrer";
    this.frame.addEventListener("load", this.connect);
    this.channel.port1.addEventListener("message", this.receive);
    this.channel.port1.start();
    this.ready = new Promise((resolve, reject) => { this.pending.set(0, { resolve, reject }); });
    this.frame.src = lease.url;
    this.presentation.connect();
    hosts.add(this);
  }
  static async start(account: string, sdk: PaymentSDK, signal?: AbortSignal): Promise<PaymentSDKHost> {
    const generation = billingSessionId();
    const assertAccess = () => billingAccess(null, account, generation);
    assertAccess();
    signal?.throwIfAborted();
    let host: PaymentSDKHost | undefined;
    let acquired: Lease | undefined;
    let released = false;
    const startup = new AbortController();
    const cancelStartup = () => startup.abort(signal?.reason);
    const release = (lease: Lease) => {
      if (released) return;
      released = true;
      void AppService.stopPaymentSDKHost(lease.id).catch(console.error);
    };
    const aborted = new Promise<never>((_resolve, reject) => {
      startup.signal.addEventListener("abort", () => {
        host?.destroy(startup.signal.reason instanceof Error ? startup.signal.reason : new DOMException(t("ttkBhy"), "AbortError"));
        reject(startup.signal.reason);
      }, { once: true });
    });
    const timer = setTimeout(() => startup.abort(new Error(t("khEaRI"))), 20_000);
    starting.add(startup);
    signal?.addEventListener("abort", cancelStartup, { once: true });
    try {
      const nativeStart = AppService.startPaymentSDKHost(account, useLurkingStore.getState().sessionId, sdk).then((lease) => {
        if (startup.signal.aborted) { release(lease); throw startup.signal.reason; }
        acquired = lease;
        return lease;
      });
      const lease = await Promise.race([nativeStart, aborted]);
      assertAccess();
      signal?.throwIfAborted();
      const url = new URL(lease.url);
      if (!lease.id || url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !url.port || url.origin !== lease.origin || url.username || url.password) throw new Error(t("khEaRI"));
      host = new PaymentSDKHost(lease, assertAccess);
      const cancel = () => host?.destroy();
      signal?.addEventListener("abort", cancel, { once: true });
      host.controller.signal.addEventListener("abort", () => signal?.removeEventListener("abort", cancel), { once: true });
      if (signal?.aborted) host.destroy();
      await Promise.race([host.ready, aborted]);
      host.check();
      return host;
    } catch (error) {
      if (host) host.destroy();
      else if (acquired) release(acquired);
      throw error;
    } finally {
      clearTimeout(timer);
      starting.delete(startup);
      signal?.removeEventListener("abort", cancelStartup);
    }
  }
  private check(): void {
    if (this.closed) throw new DOMException(t("ttkBhy"), "AbortError");
    this.assertAccess();
  }
  private readonly connect = (): void => {
    if (this.closed) return;
    if (this.connected) { this.destroy(new Error(t("khEaRI"))); return; }
    try {
      this.check();
      if (!this.frame.contentWindow) throw new Error(t("khEaRI"));
      this.frame.contentWindow.postMessage({ namespace: paymentSDKNamespace, lease: this.lease.id, kind: "connect" }, this.lease.origin, [this.channel.port2]);
      this.connected = true;
    } catch (error) { this.destroy(error instanceof Error ? error : new Error(t("khEaRI"))); }
  };
  private readonly receive = (event: MessageEvent): void => {
    const data = event.data;
    if (this.closed || !data || typeof data !== "object" || data.namespace !== paymentSDKNamespace || data.lease !== this.lease.id) return;
    try { this.check(); } catch { this.destroy(); return; }
    if (data.kind === "ready" && data.id === 0) {
      const pending = this.pending.get(0);
      if (pending) { this.pending.delete(0); pending.cleanup?.(); pending.resolve(undefined); }
      return;
    }
    if (data.kind === "card" && typeof data.complete === "boolean") { this.onCardChange?.(data.complete); return; }
    if (data.kind === "result" && Number.isSafeInteger(data.id) && data.id > 0) {
      const pending = this.pending.get(data.id);
      if (!pending || typeof data.ok !== "boolean") return;
      if (!data.ok && (!data.error || typeof data.error.message !== "string")) return;
      this.pending.delete(data.id); pending.cleanup?.();
      if (data.ok) pending.resolve(data.value);
      else {
        const details = data.error as SDKError;
        pending.reject(Object.assign(new Error(details.message), { name: details.name ?? "Error", code: details.code }));
      }
      return;
    }
    if (data.kind !== "request" || !Number.isSafeInteger(data.id) || data.id !== this.hostSequence + 1 || !this.paymentRequest) return;
    const request = data.request;
    if (!request || typeof request !== "object" ||
      !(request.operation === "paypal.agreement" && typeof request.returnURL === "string" && typeof request.cancelURL === "string" ||
        request.operation === "paypal.open" && typeof request.url === "string")) return;
    this.hostSequence = data.id;
    void this.paymentRequest(request).then((value) => {
      this.check(); this.post({ kind: "response", id: data.id, ok: true, value });
    }, (error: unknown) => {
      if (!this.closed) this.post({ kind: "response", id: data.id, ok: false, error: { message: error instanceof Error ? error.message : t("BAr3rB") } });
    }).catch(() => this.destroy());
  };
  private post(data: Record<string, unknown>): void {
    this.channel.port1.postMessage({ namespace: paymentSDKNamespace, lease: this.lease.id, ...data });
  }
  handlePaymentRequests(handler: ((request: SDKPaymentRequest) => Promise<unknown>) | undefined): void { this.paymentRequest = handler; }
  async configureVenmoWebLogin(): Promise<void> {
    this.check();
    await AppService.configurePaymentSDKPopup(this.lease.id, "venmo-web-login");
    this.check();
  }
  mount(element: HTMLElement): void { this.check(); this.presentation.mount(element); }
  async request<T>(operation: SDKOperation, payload: unknown, signal?: AbortSignal): Promise<T> {
    this.check();
    if (signal?.aborted) { this.destroy(); signal.throwIfAborted(); }
    const id = ++this.sequence;
    return new Promise<T>((resolve, reject) => {
      const cancel = () => this.destroy();
      const timer = setTimeout(() => this.destroy(new Error(t("y7F0Re"))), operation === "enrollment.mount" ? 20_000 : 120_000);
      this.pending.set(id, { resolve: (value) => {
        try {
          validateSDKResult(operation, payload, value, this.enrollmentMethod);
          if (operation === "enrollment.mount") {
            if (!payload || typeof payload !== "object" || !("method" in payload) || typeof payload.method !== "number") throw new Error(t("khEaRI"));
            this.enrollmentMethod = payload.method;
          }
          resolve(value as T);
        } catch (error) {
          reject(error);
          this.destroy(error instanceof Error ? error : new Error(t("khEaRI")));
        }
      }, reject, cleanup: () => { clearTimeout(timer); signal?.removeEventListener("abort", cancel); } });
      signal?.addEventListener("abort", cancel, { once: true });
      try { this.post({ kind: "command", id, operation, payload }); }
      catch (error) { this.destroy(error instanceof Error ? error : new Error(t("khEaRI"))); }
    });
  }
  async present<T>(run: () => Promise<T>): Promise<T> {
    this.check();
    return this.presentation.present(run);
  }
  destroy(error: Error = new DOMException(t("ttkBhy"), "AbortError")): void {
    if (this.closed) return;
    this.closed = true;
    this.presentation.destroy();
    this.frame.removeEventListener("load", this.connect);
    this.channel.port1.removeEventListener("message", this.receive);
    this.channel.port1.close();
    if (!this.connected) this.channel.port2.close();
    this.controller.abort();
    for (const pending of this.pending.values()) { pending.cleanup?.(); pending.reject(error); }
    this.pending.clear(); this.paymentRequest = undefined; this.onCardChange = undefined; hosts.delete(this);
    void AppService.stopPaymentSDKHost(this.lease.id).catch(console.error);
  }
}
