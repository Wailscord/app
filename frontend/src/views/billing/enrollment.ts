import { Browser } from "@wailsio/runtime";
import { t } from "@/i18n";
import { isMock } from "@/platform/native";
import { DiscordAPIError, api } from "@/stores/actions/messages";
import { on, onDispatch } from "@/stores/dispatcher";
import { billingAccess, billingSessionId, type PaymentSource } from "./data";
import { paymentProvider, PaymentStepError, validateBillingAddress, type BillingAddress, type StripePaymentMethodOptions } from "./provider";
import { enrollmentMethods } from "./enrollmentMethods";

export interface PaymentSourceContext {
  store_country: string | null;
  allowed_payment_source_types: number[];
  allowed_billing_address_countries: string[];
}

export type EnrollmentMethod = typeof enrollmentMethods[number];

export function allowedEnrollmentMethods(context: PaymentSourceContext, eligiblePaymentGateways?: readonly number[]): EnrollmentMethod[] {
  return enrollmentMethods.filter((method) => (context.allowed_payment_source_types.includes(method.type) || method.type === 99 && context.allowed_payment_source_types.includes(1)) &&
    (!eligiblePaymentGateways?.length || eligiblePaymentGateways.includes(method.gateway)));
}

export class PaymentEnrollmentCanceled extends Error {
  constructor() { super(t("ttkBhy")); this.name = "PaymentEnrollmentCanceled"; }
}
export class PaymentEnrollmentPending extends Error {
  constructor() { super(t("y7F0Re")); this.name = "PaymentEnrollmentPending"; }
}

export interface PopupCallback { payment_source_type: number; state: string; path: string; query: Record<string, string> }

const activeEnrollments = new Set<PaymentSourceEnrollment>();
on(["READY", "LOGOUT"], () => {
  for (const enrollment of activeEnrollments) enrollment.dispose();
});

export class PaymentPopupBridge {
  private callback: PopupCallback | undefined;
  private listeners = new Set<(callback: PopupCallback) => void>();
  private readonly unsubscribe: () => void;
  private readonly closed = new AbortController();
  readonly returnURL: string;
  constructor(readonly type: number, readonly state: string, private readonly assertAccess: () => void) {
    this.returnURL = `https://discord.com/api/v9/billing/popup-bridge/${type}/callback/${encodeURIComponent(state)}`;
    this.unsubscribe = onDispatch((event) => {
      if (event.t !== "BILLING_POPUP_BRIDGE_CALLBACK") return;
      const callback = event.d as PopupCallback;
      if (callback.payment_source_type !== this.type || callback.state !== this.state || !callback.query || typeof callback.query !== "object" || Array.isArray(callback.query) ||
        Object.values(callback.query).some((value) => typeof value !== "string") || typeof callback.path !== "string") return;
      try { this.assertAccess(); } catch { this.close(); return; }
      this.callback = callback;
      for (const listener of this.listeners) listener(callback);
    });
  }
  wait(signal: AbortSignal): Promise<PopupCallback> {
    this.assertAccess();
    if (signal.aborted || this.closed.signal.aborted) return Promise.reject(new PaymentEnrollmentCanceled());
    if (this.callback) return Promise.resolve(this.callback);
    return new Promise<PopupCallback>((resolve, reject) => {
      const done = (callback: PopupCallback) => { cleanup(); resolve(callback); };
      const cancel = () => {
        cleanup();
        try { this.assertAccess(); } catch (error) { reject(error); return; }
        reject(new PaymentEnrollmentCanceled());
      };
      const timeout = setTimeout(() => { cleanup(); reject(new PaymentEnrollmentPending()); }, 120_000);
      const cleanup = () => {
        clearTimeout(timeout);
        this.listeners.delete(done);
        signal.removeEventListener("abort", cancel);
        this.closed.signal.removeEventListener("abort", cancel);
      };
      this.listeners.add(done);
      signal.addEventListener("abort", cancel, { once: true });
      this.closed.signal.addEventListener("abort", cancel, { once: true });
    });
  }
  close(): void { this.unsubscribe(); this.closed.abort(); this.listeners.clear(); }
}

export function trustedPaymentURL(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error(t("BAr3rB"));
  return url.href;
}

export interface EnrollmentAuthorization {
  token?: string;
  bank?: string;
  pix?: { tax_id: string };
  account?: string;
  address?: Partial<BillingAddress>;
}

const adyenTypes = new Map([[7, "paysafecard"], [8, "gcash"], [9, "grabpay_MY"], [10, "momo_wallet"], [12, "gopay_wallet"], [13, "kakaopay"], [17, "cashapp"]]);
const redirectEnrollmentTypes = new Set([8, 10, 12, 13, 17]);

export class PaymentSourceEnrollment {
  readonly sessionId = billingSessionId();
  private savedSource: PaymentSource | undefined;
  private enrolling: Promise<PaymentSource> | undefined;
  private redirect: { method: EnrollmentMethod; bridge: PaymentPopupBridge; url: string } | undefined;
  private sourceId: string | undefined;
  private readonly bridges = new Set<PaymentPopupBridge>();
  private controller = new AbortController();
  context: PaymentSourceContext | undefined;
  get source(): PaymentSource | undefined { return this.savedSource; }
  get pending(): boolean { return this.redirect !== undefined; }
  get pendingState(): string | undefined { return this.redirect?.bridge.state; }
  constructor(readonly guildId: string | null, readonly account: string, private readonly eligiblePaymentGateways?: readonly number[]) {}
  assertAccess = (): void => { billingAccess(this.guildId, this.account, this.sessionId); };
  async loadContext(): Promise<PaymentSourceContext> {
    this.assertAccess();
    activeEnrollments.add(this);
    const context = await api<PaymentSourceContext>("GET", "/users/@me/billing/payment-source-creation-context");
    this.assertAccess();
    if (!Array.isArray(context.allowed_payment_source_types) || !Array.isArray(context.allowed_billing_address_countries)) throw new Error(t("khEaRI"));
    this.context = context;
    return context;
  }
  assertMethod(method: EnrollmentMethod, address?: BillingAddress): void {
    this.assertAccess();
    if (!this.context || !allowedEnrollmentMethods(this.context, this.eligiblePaymentGateways).some((item) => item.type === method.type)) throw new Error(t("khEaRI"));
    if (address && !this.context.allowed_billing_address_countries.includes(address.country)) throw new PaymentStepError("address");
  }
  async createBridge(type: number): Promise<PaymentPopupBridge> {
    this.assertAccess();
    const { state } = await api<{ state: string }>("POST", `/billing/popup-bridge/${type}`);
    this.assertAccess();
    if (!state) throw new Error(t("khEaRI"));
    const bridge = new PaymentPopupBridge(type, state, this.assertAccess);
    this.bridges.add(bridge);
    return bridge;
  }
  save(method: EnrollmentMethod, address: BillingAddress & { email?: string }, authorization?: EnrollmentAuthorization): Promise<PaymentSource> {
    this.assertMethod(method, address);
    if (this.savedSource) return Promise.resolve(this.savedSource);
    if (this.enrolling) return this.enrolling;
    if (this.redirect && this.redirect.method.type !== method.type) return Promise.reject(new PaymentEnrollmentPending());
    this.controller = new AbortController();
    this.enrolling = this.createSource(method, address, authorization).finally(() => { this.enrolling = undefined; });
    return this.enrolling;
  }
  private async createSource(method: EnrollmentMethod, address: BillingAddress & { email?: string }, authorization?: EnrollmentAuthorization): Promise<PaymentSource> {
    const signal = this.controller.signal;
    const assertActive = () => { this.assertAccess(); if (signal.aborted) throw new PaymentEnrollmentCanceled(); };
    assertActive();
    if (this.redirect) return this.finishRedirect(this.redirect);
    let token = authorization?.token;
    if (!token && [1, 2, 11, 17, 20, 99].includes(method.type)) throw new Error(t("khEaRI"));
    if (!token && [5, 15, 16].includes(method.type) && !authorization?.bank) throw new Error(t("khEaRI"));
    let billingToken: string | undefined;
    if (method.gateway !== 2) {
      billingToken = await validateBillingAddress(address);
      assertActive();
    }
    if (method.gateway === 1 && !token) {
      const provider = await paymentProvider(undefined, signal);
      try {
        assertActive();
        const stripeTypes = { 5: "p24", 14: "bancontact", 15: "eps", 16: "ideal" } as const;
        const type = stripeTypes[method.type as keyof typeof stripeTypes];
        if (!type) throw new Error(t("khEaRI"));
        const bank = authorization?.bank;
        const options: StripePaymentMethodOptions = { type, billing_details: { name: address.name, email: address.email,
          address: { line1: address.line_1, line2: address.line_2, city: address.city, state: address.state, postal_code: address.postal_code, country: address.country } },
          ...(bank && method.type === 5 ? { p24: { bank } } : bank && method.type === 15 ? { eps: { bank } } : bank && method.type === 16 ? { ideal: { bank } } : {}) };
        const result = await provider.createPaymentMethod(options);
        assertActive();
        if (result.error || !result.paymentMethod) throw new Error(result.error?.message ?? t("khEaRI"));
        token = result.paymentMethod.id;
      } finally { provider.destroy(); }
    }
    if (method.gateway === 5 && method.type !== 17) token = JSON.stringify({ type: adyenTypes.get(method.type) });
    if (!token) throw new Error(t("khEaRI"));
    const bridge = redirectEnrollmentTypes.has(method.type) ? await this.createBridge(method.type) : undefined;
    try {
      assertActive();
      const source = await api<PaymentSource>("POST", "/users/@me/billing/payment-sources", {
        payment_gateway: method.gateway, token, billing_address: address, billing_address_token: billingToken,
        bank: authorization?.bank, pix: authorization?.pix, return_url: bridge ? `${bridge.returnURL}/success` : undefined, default: false,
      }, undefined, undefined, undefined, assertActive);
      assertActive();
      this.assertAccess();
      this.acceptSource(source, method);
      bridge?.close();
      return source;
    } catch (error) {
      this.assertAccess();
      if (!(error instanceof DiscordAPIError) || error.code !== 100047 || !bridge || !("adyen_redirect_url" in error.body) || typeof error.body.adyen_redirect_url !== "string") {
        bridge?.close();
        throw error;
      }
      this.redirect = { method, bridge, url: trustedPaymentURL(error.body.adyen_redirect_url) };
      assertActive();
      if (isMock) throw new PaymentEnrollmentPending();
      await Browser.OpenURL(this.redirect.url);
      this.assertAccess();
      return this.finishRedirect(this.redirect);
    }
  }
  private acceptSource(source: PaymentSource, method: EnrollmentMethod): void {
    if (!source.id || source.invalid || source.payment_gateway !== method.gateway || source.type !== (method.type === 99 ? 1 : method.type)) throw new Error(t("khEaRI"));
    this.savedSource = source;
    this.redirect?.bridge.close();
    this.redirect = undefined;
  }
  private async finishRedirect(redirect: { method: EnrollmentMethod; bridge: PaymentPopupBridge; url: string }): Promise<PaymentSource> {
    const callback = await redirect.bridge.wait(this.controller.signal);
    this.assertAccess();
    if (callback.path !== "success" && callback.path !== "/success") {
      this.redirect = undefined;
      redirect.bridge.close();
      throw new PaymentEnrollmentCanceled();
    }
    const sourceId = callback.query.payment_source_id;
    if (!sourceId) throw new PaymentEnrollmentPending();
    this.sourceId = sourceId;
    const source = await api<PaymentSource>("GET", `/users/@me/billing/payment-sources/${encodeURIComponent(sourceId)}`);
    this.assertAccess();
    this.acceptSource(source, redirect.method);
    return source;
  }
  async resume(): Promise<PaymentSource> {
    this.assertAccess();
    if (this.savedSource) return this.savedSource;
    const redirect = this.redirect;
    if (!redirect) throw new Error(t("khEaRI"));
    if (this.enrolling) return this.enrolling;
    this.controller = new AbortController();
    this.enrolling = (async () => {
      if (!this.sourceId && !isMock) { await Browser.OpenURL(redirect.url); this.assertAccess(); }
      return this.finishRedirect(redirect);
    })().finally(() => { this.enrolling = undefined; });
    return this.enrolling;
  }
  cancel(): void { this.controller.abort(); }
  dispose(): void {
    this.cancel();
    for (const bridge of this.bridges) bridge.close();
    this.bridges.clear();
    activeEnrollments.delete(this);
  }
}
