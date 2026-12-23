import { Browser } from "@wailsio/runtime";
import { getLocale, t } from "@/i18n";
import { isMock } from "@/platform/native";
import { api } from "@/stores/actions/messages";
import { PaymentEnrollmentCanceled, PaymentEnrollmentPending, trustedPaymentURL, type EnrollmentAuthorization, type EnrollmentMethod, type PaymentPopupBridge, type PaymentSourceEnrollment } from "./enrollment";
import { PaymentSDKHost } from "./isolatedSDK";
import { initializeStripeHost } from "./isolatedStripe";
import type { BillingAddress, StripePaymentMethodOptions } from "./provider";
import type { PaymentSource } from "./data";

export interface HostedEnrollment {
  authorize(signal: AbortSignal, address: BillingAddress & { email?: string }): Promise<EnrollmentAuthorization>;
  destroy(): void;
}
export async function saveHostedEnrollment(method: EnrollmentMethod, enrollment: PaymentSourceEnrollment, provider: HostedEnrollment,
  address: BillingAddress & { email?: string }, signal: AbortSignal): Promise<PaymentSource> {
  enrollment.assertMethod(method, address);
  const authorization = await provider.authorize(signal, address);
  enrollment.assertAccess();
  if (signal.aborted) throw new PaymentEnrollmentCanceled();
  return enrollment.save(method, address, authorization);
}

interface HostedResult extends EnrollmentAuthorization {
  error?: { message?: string; code?: string; setup_intent?: { status: string } };
  setupIntent?: { status: string; payment_method: string | null };
  paymentMethod?: { id: string; billing_details?: { tax_id?: string } };
}

export async function createHostedEnrollment(method: EnrollmentMethod, enrollment: PaymentSourceEnrollment, mount: HTMLElement,
  signal?: AbortSignal, venmoWebLogin = false): Promise<HostedEnrollment> {
  enrollment.assertMethod(method);
  if (isMock) return (await import("./mockEnrollmentSDK")).createMockHostedEnrollment(method, enrollment, mount);
  const host = await PaymentSDKHost.start(enrollment.account, method.gateway === 1 ? "stripe" : method.gateway === 2 ? "braintree" : "adyen", signal);
  let clientSecret: string | undefined;
  try {
    enrollment.assertAccess();
    host.mount(mount);
    if (method.gateway === 1) await initializeStripeHost(host);
    if (method.type === 20 || method.type === 99) {
      const setup = await api<{ client_secret: string }>("POST", "/users/@me/billing/stripe/payment-elements/setup-intents");
      enrollment.assertAccess();
      clientSecret = setup.client_secret;
      if (!clientSecret) throw new Error(t("khEaRI"));
    }
    const paymentMethods = method.type === 17 ? await api<unknown>("GET", "/users/@me/billing/adyen/payment-methods") : undefined;
    enrollment.assertAccess();
    if (method.type === 11 && venmoWebLogin) await host.configureVenmoWebLogin();
    await host.request("enrollment.mount", { method: method.type, clientSecret, paymentMethods, locale: getLocale(), venmoWebLogin: method.type === 11 && venmoWebLogin }, signal);
    enrollment.assertAccess();
    return new IsolatedEnrollment(host, method, enrollment, clientSecret);
  } catch (error) { host.destroy(); throw error; }
}

class IsolatedEnrollment implements HostedEnrollment {
  private bridge: PaymentPopupBridge | undefined;
  private readonly callbacks = new AbortController();
  private working = false;
  private closed = false;
  constructor(private readonly host: PaymentSDKHost, private readonly method: EnrollmentMethod,
    private readonly enrollment: PaymentSourceEnrollment, private clientSecret: string | undefined) {}
  private async beginPayPal(signal: AbortSignal): Promise<{ callback: Promise<void> }> {
    const bridge = await this.enrollment.createBridge(2);
    this.bridge = bridge;
    this.enrollment.assertAccess();
    if (signal.aborted || this.closed) { bridge.close(); throw new PaymentEnrollmentCanceled(); }
    let agreementRequested = false;
    let agreementToken: string | undefined;
    let approvalOpened = false;
    this.host.handlePaymentRequests(async (request) => {
      this.enrollment.assertAccess();
      if (signal.aborted || this.bridge !== bridge || this.closed) throw new PaymentEnrollmentCanceled();
      if (request.operation === "paypal.agreement") {
        if (agreementRequested || request.returnURL !== `${bridge.returnURL}/return` || request.cancelURL !== `${bridge.returnURL}/cancel`) throw new Error(t("BAr3rB"));
        agreementRequested = true;
        const response = await api<{ token: string }>("POST", "/users/@me/billing/paypal/billing-agreement-tokens", { return_url: request.returnURL, cancel_url: request.cancelURL });
        this.enrollment.assertAccess();
        if (signal.aborted || this.bridge !== bridge || this.closed) throw new PaymentEnrollmentCanceled();
        if (!response.token) throw new Error(t("khEaRI"));
        agreementToken = response.token;
        return agreementToken;
      }
      const url = trustedPaymentURL(request.url);
      if (approvalOpened || !agreementToken || url !== `https://www.paypal.com/agreements/approve?nolegacy=1&ba_token=${encodeURIComponent(agreementToken)}`) throw new Error(t("BAr3rB"));
      approvalOpened = true;
      await Browser.OpenURL(url);
      this.enrollment.assertAccess();
    });
    const callback = bridge.wait(this.callbacks.signal).then(async (value) => {
      this.enrollment.assertAccess();
      if (signal.aborted || this.bridge !== bridge || this.closed) throw new PaymentEnrollmentCanceled();
      if (value.path === "cancel" || value.path === "/cancel") throw new PaymentEnrollmentCanceled();
      if (value.path !== "return" && value.path !== "/return") throw new Error(t("BAr3rB"));
      await this.host.request("paypal.callback", { path: value.path, query: value.query }, signal);
    });
    void callback.catch(() => {});
    return { callback };
  }
  private async authorizeProvider(signal: AbortSignal, address: BillingAddress & { email?: string }, callback?: Promise<void>): Promise<EnrollmentAuthorization> {
    const billingDetails: StripePaymentMethodOptions["billing_details"] = { name: address.name, email: address.email,
      address: { line1: address.line_1, line2: address.line_2, city: address.city, state: address.state, postal_code: address.postal_code, country: address.country } };
    const authorize = () => this.host.request<HostedResult>("enrollment.authorize", { billingDetails, clientSecret: this.clientSecret, returnURL: this.bridge?.returnURL }, signal);
    const authorization = authorize();
    let result = await (callback ? Promise.race([authorization, callback.then(() => authorization)]) : authorization);
    this.enrollment.assertAccess();
    if (this.method.type === 99 && result.error?.code === "setup_intent_unexpected_state" && ["succeeded", "canceled"].includes(result.error.setup_intent?.status ?? "")) {
      const setup = await api<{ client_secret: string }>("POST", "/users/@me/billing/stripe/payment-elements/setup-intents");
      this.enrollment.assertAccess();
      if (signal.aborted) throw new PaymentEnrollmentCanceled();
      this.clientSecret = setup.client_secret;
      if (!this.clientSecret) throw new Error(t("khEaRI"));
      result = await authorize();
      this.enrollment.assertAccess();
    }
    if (result.error) throw new Error(result.error.message ?? t("khEaRI"));
    if (this.method.type === 99) {
      if (result.setupIntent?.status === "processing") throw new PaymentEnrollmentPending();
      if (result.setupIntent?.status !== "succeeded" || !result.setupIntent.payment_method) throw new Error(t("BAr3rB"));
      return { token: result.setupIntent.payment_method };
    }
    if (this.method.type === 20) {
      const taxId = result.paymentMethod?.billing_details?.tax_id;
      if (!result.paymentMethod?.id || !taxId) throw new Error(t("khEaRI"));
      return { token: result.paymentMethod.id, pix: { tax_id: taxId } };
    }
    if ([5, 15, 16].includes(this.method.type)) {
      if (!result.bank) throw new Error(t("khEaRI"));
      return { bank: result.bank };
    }
    if (!result.token) throw new Error(t("khEaRI"));
    return { token: result.token, account: result.account, address: result.address };
  }
  async authorize(signal: AbortSignal, address: BillingAddress & { email?: string }): Promise<EnrollmentAuthorization> {
    this.enrollment.assertAccess();
    if (this.closed || signal.aborted) { this.destroy(); throw new PaymentEnrollmentCanceled(); }
    if (this.working) throw new PaymentEnrollmentPending();
    this.working = true;
    const cancel = () => this.destroy();
    signal.addEventListener("abort", cancel, { once: true });
    let callback: Promise<void> | undefined;
    try {
      if (this.method.type === 2) ({ callback } = await this.beginPayPal(signal));
      const run = () => this.authorizeProvider(signal, address, callback);
      const result = await ([2, 11, 99].includes(this.method.type) ? this.host.present(run) : run());
      if (callback) await callback;
      this.enrollment.assertAccess();
      if (signal.aborted || this.closed) throw new PaymentEnrollmentCanceled();
      return result;
    } catch (error) {
      this.enrollment.assertAccess();
      const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
      if (signal.aborted || this.closed || error instanceof Error && error.name === "AbortError" || ["PAYPAL_POPUP_CLOSED", "VENMO_APP_CANCELED", "VENMO_DESKTOP_CANCELED", "VENMO_CANCELED", "VENMO_CUSTOMER_CANCELED", "VENMO_TOKENIZATION_CANCELED_BY_MERCHANT"].includes(String(code))) throw new PaymentEnrollmentCanceled();
      throw error;
    } finally {
      signal.removeEventListener("abort", cancel);
      this.destroy();
      if (callback) await callback.catch(() => {});
    }
  }
  destroy(): void {
    if (this.closed) return;
    this.closed = true;
    this.callbacks.abort(); this.bridge?.close(); this.bridge = undefined;
    this.host.handlePaymentRequests(undefined);
    this.host.destroy();
  }
}
