import { getLocale, t } from "@/i18n";
import { PaymentSDKHost, type SDKOperation } from "./isolatedSDK";
import type { CardElement, CardSetupResult, CardTokenResult, PaymentMethodResult, ProviderResult, Stripe, StripePaymentMethodOptions } from "./provider";
import { stripePublishableKey } from "./isolatedStripeAPI";

export async function initializeStripeHost(host: PaymentSDKHost, merchant?: string | null, signal?: AbortSignal): Promise<void> {
  await host.request("stripe.init", { key: stripePublishableKey(merchant), locale: getLocale().split("-")[0] }, signal);
}

export class IsolatedStripe implements Stripe {
  private card: CardElement | undefined;
  private cardReady: Promise<unknown> | undefined;
  private constructor(private readonly host: PaymentSDKHost) {}
  static async create(account: string, merchant?: string | null, signal?: AbortSignal): Promise<Stripe> {
    const host = await PaymentSDKHost.start(account, "stripe", signal);
    try {
      await initializeStripeHost(host, merchant, signal);
      return new IsolatedStripe(host);
    } catch (error) { host.destroy(); throw error; }
  }
  elements(): { create(type: "card", onChange: (complete: boolean) => void): CardElement } {
    return { create: (_type, onChange) => {
      if (this.card) throw new Error("Card element already created");
      this.host.onCardChange = onChange;
      this.card = {
        mount: async (element) => {
          this.host.mount(element);
          this.cardReady = this.host.request("stripe.card.mount", {
            labels: { number: t("cVyJ3o"), expiry: t("CeBa/4"), cvc: t("Fd3rOz") },
            placeholders: { number: t("gPRHfw"), expiry: t("xeEWQ6"), cvc: t("wZz04F") },
            errors: { empty: t("eOIfuy"), number: t("x4pWtJ"), expiry: t("9/zZdl"), cvc: t("ro4isZ") },
          });
          await this.cardReady;
        },
        destroy: () => this.destroy(),
      };
      return this.card;
    } };
  }
  async createToken(card: CardElement, name: string): Promise<CardTokenResult> {
    if (card !== this.card || !this.cardReady) throw new Error("Card element does not belong to this payment attempt");
    await this.cardReady;
    return this.host.request("stripe.card.token", { name });
  }
  createPaymentMethod(options: StripePaymentMethodOptions): Promise<PaymentMethodResult> { return this.host.request("stripe.method.create", options); }
  private confirm<T>(operation: SDKOperation, args: unknown[]): Promise<T> { return this.host.present(() => this.host.request<T>(operation, args)); }
  confirmCardSetup(secret: string, options: unknown): Promise<CardSetupResult> { return this.confirm("stripe.confirmCardSetup", [secret, options]); }
  confirmCardPayment(secret: string, options?: unknown): Promise<ProviderResult> { return this.confirm("stripe.confirmCardPayment", [secret, options]); }
  confirmGiropayPayment(secret: string, options: unknown, actions?: unknown): Promise<ProviderResult> { return this.confirm("stripe.confirmGiropayPayment", [secret, options, actions]); }
  confirmSofortPayment(secret: string, options: unknown, actions?: unknown): Promise<ProviderResult> { return this.confirm("stripe.confirmSofortPayment", [secret, options, actions]); }
  confirmP24Payment(secret: string, options: unknown, actions?: unknown): Promise<ProviderResult> { return this.confirm("stripe.confirmP24Payment", [secret, options, actions]); }
  confirmBancontactPayment(secret: string, options: unknown, actions?: unknown): Promise<ProviderResult> { return this.confirm("stripe.confirmBancontactPayment", [secret, options, actions]); }
  confirmEpsPayment(secret: string, options: unknown, actions?: unknown): Promise<ProviderResult> { return this.confirm("stripe.confirmEpsPayment", [secret, options, actions]); }
  confirmIdealPayment(secret: string, options: unknown, actions?: unknown): Promise<ProviderResult> { return this.confirm("stripe.confirmIdealPayment", [secret, options, actions]); }
  confirmSepaDebitPayment(secret: string, options: unknown): Promise<ProviderResult> { return this.confirm("stripe.confirmSepaDebitPayment", [secret, options]); }
  confirmPixPayment(secret: string, options: unknown): Promise<ProviderResult> { return this.confirm("stripe.confirmPixPayment", [secret, options]); }
  destroy(): void { this.host.destroy(); }
}
