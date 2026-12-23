import { Browser } from "@wailsio/runtime";
import { t } from "@/i18n";
import { isMock } from "@/platform/native";
import { IsolatedStripe } from "./isolatedStripe";
import { readStripePaymentIntent, type StripePaymentIntent } from "./isolatedStripeAPI";
import { stripeIntentID, stripeRedirectURL } from "./isolatedSDKResults";
import { on } from "@/stores/dispatcher";
import { api, DiscordAPIError } from "@/stores/actions/messages";
import { getCurrentUserId } from "@/stores/user";
import { billingAccess, billingSessionId, type PaymentSource } from "./data";

interface ProviderError { message?: string; type?: string }
export class PaymentAuthenticationFailed extends Error {}
export class PaymentRedirectVerificationPending extends Error {}
const bankConfirmationStarted = new Set<string>();
const bankAuthentications = new Set<string>();
let bankGatewaySession = "";
on<{ session_id?: string }>("READY", (ready) => { bankConfirmationStarted.clear(); bankGatewaySession = ready.session_id ?? ""; });
on("LOGOUT", () => { bankConfirmationStarted.clear(); bankGatewaySession = ""; });
interface PaymentIntent { id: string; status: string; next_action?: { type: string; redirect_to_url?: { url: string } } | null }
interface SetupIntent { id: string; status: string; payment_method: string | null }
export interface CardElement { mount(element: HTMLElement): void | Promise<void>; destroy(): void }
export interface ProviderResult { error?: ProviderError; paymentIntent?: PaymentIntent }
export interface CardTokenResult { error?: ProviderError; token?: { id: string } }
export interface PaymentMethodResult { error?: ProviderError; paymentMethod?: { id: string } }
export interface CardSetupResult { error?: ProviderError; setupIntent?: SetupIntent }
export interface StripePaymentMethodOptions {
  type: "giropay" | "sofort" | "bancontact" | "ideal" | "p24" | "eps" | "pix";
  billing_details: {
    name?: string; email?: string; tax_id?: string;
    address: { line1?: string; line2?: string; city?: string; state?: string; postal_code?: string; country?: string };
  };
  sofort?: { country: string };
  ideal?: { bank?: string };
  p24?: { bank: string };
  eps?: { bank: string };
}

export interface Stripe {
  destroy(): void;
  elements(): { create(type: "card", onChange: (complete: boolean) => void): CardElement };
  createToken(card: CardElement, name: string): Promise<CardTokenResult>;
  createPaymentMethod(options: StripePaymentMethodOptions): Promise<PaymentMethodResult>;
  confirmCardSetup(secret: string, options: unknown): Promise<CardSetupResult>;
  confirmCardPayment(secret: string, options?: unknown): Promise<ProviderResult>;
  confirmGiropayPayment(secret: string, options: unknown, actions?: unknown): Promise<ProviderResult>;
  confirmSofortPayment(secret: string, options: unknown, actions?: unknown): Promise<ProviderResult>;
  confirmP24Payment(secret: string, options: unknown, actions?: unknown): Promise<ProviderResult>;
  confirmBancontactPayment(secret: string, options: unknown, actions?: unknown): Promise<ProviderResult>;
  confirmEpsPayment(secret: string, options: unknown, actions?: unknown): Promise<ProviderResult>;
  confirmIdealPayment(secret: string, options: unknown, actions?: unknown): Promise<ProviderResult>;
  confirmSepaDebitPayment(secret: string, options: unknown): Promise<ProviderResult>;
  confirmPixPayment(secret: string, options: unknown): Promise<ProviderResult>;
}
export async function paymentProvider(merchant?: string | null, signal?: AbortSignal): Promise<Stripe> {
  if (isMock) return (await import("./mockProvider")).mockPaymentProvider;
  const account = getCurrentUserId();
  if (!account) throw new DOMException(t("w6zHX/"), "AbortError");
  return IsolatedStripe.create(account, merchant, signal);
}

const tokenlessSavedMethods = new Set([1, 2, 6, 8, 10, 11, 13, 12, 17, 19, 21]);
const adyenSavedMethods = new Map([[7, "paysafecard"], [8, "gcash"], [9, "grabpay_MY"], [10, "momo_wallet"], [13, "kakaopay"], [12, "gopay_wallet"], [17, "cashapp"]]);
const updateRedirectMethods = new Set([7, 9, 3, 5, 4, 14, 15, 16]);

export interface SavedPaymentOptions { payment_source_token: string | null; return_url?: string | null }

export async function prepareSavedPayment(guildId: string | null, account: string, source: PaymentSource | undefined, updating: boolean,
  guard?: () => void): Promise<SavedPaymentOptions> {
  const session = billingSessionId();
  const assertActive = () => { billingAccess(guildId, account, session); guard?.(); };
  assertActive();
  let returnURL: string | null | undefined = updating ? undefined : null;
  if (source && (updating ? updateRedirectMethods.has(source.type) : adyenSavedMethods.has(source.type))) {
    const { state } = await api<{ state: string }>("POST", `/billing/popup-bridge/${source.type}`);
    assertActive();
    returnURL = `https://discord.com/api/v9/billing/popup-bridge/${source.type}/callback/${state}/success`;
  }
  if (!source || tokenlessSavedMethods.has(source.type)) return { payment_source_token: null, return_url: returnURL };
  const adyenType = adyenSavedMethods.get(source.type);
  if (adyenType) return { payment_source_token: JSON.stringify({ type: adyenType }), return_url: returnURL };
  const address = source.billing_address ?? {};
  const billingDetails: StripePaymentMethodOptions["billing_details"] = {
    name: address.name, address: { line1: address.line_1, line2: address.line_2, city: address.city,
      state: address.state, postal_code: address.postal_code, country: address.country },
  };
  let options: StripePaymentMethodOptions;
  switch (source.type) {
    case 3: options = { type: "giropay", billing_details: billingDetails }; break;
    case 4: options = { type: "sofort", sofort: { country: address.country ?? "" }, billing_details: { ...billingDetails, email: address.email ?? source.email } }; break;
    case 14: options = { type: "bancontact", billing_details: billingDetails }; break;
    case 16: options = { type: "ideal", ideal: { bank: source.bank }, billing_details: billingDetails }; break;
    case 5:
      if (!source.bank) throw new Error(t("khEaRI"));
      options = { type: "p24", p24: { bank: source.bank }, billing_details: { ...billingDetails, email: source.email } };
      break;
    case 15:
      if (!source.bank) throw new Error(t("khEaRI"));
      options = { type: "eps", eps: { bank: source.bank }, billing_details: billingDetails };
      break;
    case 20: options = { type: "pix", billing_details: { ...billingDetails, email: source.email, tax_id: source.pix?.tax_id } }; break;
    default: throw new Error(t("khEaRI"));
  }
  const provider = await paymentProvider();
  try {
    assertActive();
    const { paymentMethod, error } = await provider.createPaymentMethod(options);
    assertActive();
    if (error || !paymentMethod) throw new Error(error?.message ?? t("khEaRI"));
    return { payment_source_token: paymentMethod.id, return_url: returnURL };
  } finally { provider.destroy(); }
}

export interface BillingAddress { name: string; line_1: string; line_2: string; city: string; state: string; postal_code: string; country: string }

export class PaymentStepError extends Error {
  constructor(readonly step: "card" | "address", cause?: unknown) { super(t(step === "card" ? "4vnhKV" : "vZ8y7l"), { cause }); }
}

export async function validateBillingAddress(address: BillingAddress & { email?: string }): Promise<string> {
  try {
    return (await api<{ token: string }>("POST", "/users/@me/billing/payment-sources/validate-billing-address", { billing_address: address })).token;
  } catch (error) {
    if (error instanceof DiscordAPIError && error.status === 400 && error.code === 50035) throw new PaymentStepError("address", error);
    throw error;
  }
}

export async function tokenizeCard(provider: Stripe, card: CardElement, name: string): Promise<string> {
  const { token, error } = await provider.createToken(card, name);
  if (error || !token) throw new PaymentStepError("card", error);
  return token.id;
}

export async function saveCard(guildId: string | null, account: string, provider: Stripe, cardToken: string, billingAddress: BillingAddress, signal?: AbortSignal): Promise<PaymentSource> {
  const session = billingSessionId();
  const assertActive = () => { billingAccess(guildId, account, session); signal?.throwIfAborted(); };
  assertActive();
  const billingToken = await validateBillingAddress(billingAddress);
  assertActive();
  const { client_secret: clientSecret } = await api<{ client_secret: string }>("POST", "/users/@me/billing/stripe/setup-intents");
  assertActive();
  const { setupIntent, error: setupError } = await provider.confirmCardSetup(clientSecret, { payment_method: {
    card: { token: cardToken }, billing_details: { name: billingAddress.name, address: {
      line1: billingAddress.line_1, line2: billingAddress.line_2, city: billingAddress.city,
      state: billingAddress.state, postal_code: billingAddress.postal_code, country: billingAddress.country,
    } },
  } });
  assertActive();
  if (setupError || setupIntent?.status !== "succeeded" || !setupIntent.payment_method) throw new PaymentStepError("card", setupError);
  const source = await api<PaymentSource>("POST", "/users/@me/billing/payment-sources", {
    payment_gateway: 1, token: setupIntent.payment_method, billing_address: billingAddress, billing_address_token: billingToken, default: false,
  }, undefined, undefined, undefined, assertActive);
  assertActive();
  return source;
}

export class CardEnrollment {
  private savedSource: PaymentSource | undefined;
  private enrolling: Promise<PaymentSource> | undefined;
  readonly sessionId = billingSessionId();
  get source(): PaymentSource | undefined { return this.savedSource; }
  constructor(private readonly guildId: string | null, private readonly account: string) {}
  async save(provider: Stripe, cardToken: string, address: BillingAddress, signal?: AbortSignal): Promise<PaymentSource> {
    billingAccess(this.guildId, this.account, this.sessionId);
    signal?.throwIfAborted();
    if (!this.savedSource) {
      this.enrolling ??= saveCard(this.guildId, this.account, provider, cardToken, address, signal);
      try { this.savedSource = await this.enrolling; } finally { this.enrolling = undefined; }
    }
    billingAccess(this.guildId, this.account, this.sessionId);
    return this.savedSource;
  }
}

export type PaymentAuthenticationProgress =
  | { type: "confirmation-started" }
  | { type: "redirect-ready"; url: string }
  | { type: "redirect-opened" };

interface PaymentIntentDetails {
  stripe_payment_intent_client_secret: string;
  stripe_payment_intent_payment_method_id?: string;
  payment_gateway_merchant_account_id?: string;
}
const redirectConfirmations = { 3: "confirmGiropayPayment", 4: "confirmSofortPayment", 5: "confirmP24Payment", 14: "confirmBancontactPayment", 15: "confirmEpsPayment", 16: "confirmIdealPayment" } as const;

async function authenticateBankPayment(confirmationKey: string, source: PaymentSource, intent: PaymentIntentDetails, assertActive: () => void,
  openRedirect: (url: string) => Promise<"pending">, onProgress?: (progress: PaymentAuthenticationProgress) => void): Promise<"authenticated" | "pending"> {
  if (bankAuthentications.has(confirmationKey)) throw new PaymentRedirectVerificationPending(t("y7F0Re"));
  bankAuthentications.add(confirmationKey);
  const readIntent = async (): Promise<StripePaymentIntent> => {
    try {
      const current = await readStripePaymentIntent(intent.stripe_payment_intent_client_secret, intent.payment_gateway_merchant_account_id);
      assertActive();
      return current;
    } catch (error) { assertActive(); throw new PaymentRedirectVerificationPending(t("y7F0Re"), { cause: error }); }
  };
  const state = (current: StripePaymentIntent): "authenticated" | "pending" | undefined => {
    if (current.status === "canceled" || current.status === "requires_payment_method" && bankConfirmationStarted.has(confirmationKey)) throw new PaymentAuthenticationFailed(t("BAr3rB"));
    if (current.status === "succeeded") return "authenticated";
    if (current.status === "processing" || current.status === "requires_capture") return "pending";
  };
  const redirect = async (current: StripePaymentIntent, reported?: PaymentIntent): Promise<"pending"> => {
    let url: string;
    try {
      const id = stripeIntentID(intent.stripe_payment_intent_client_secret, "pi");
      url = stripeRedirectURL(current, id);
      if (reported && stripeRedirectURL(reported, id) !== url) throw new Error("Payment redirect verification failed");
    } catch (error) { throw new PaymentRedirectVerificationPending(t("y7F0Re"), { cause: error }); }
    return openRedirect(url);
  };
  let provider: Stripe | undefined;
  try {
    const current = await readIntent();
    const status = state(current);
    if (status) return status;
    if (current.status === "requires_action") return await redirect(current);
    if (current.status !== "requires_payment_method" && current.status !== "requires_confirmation") throw new PaymentRedirectVerificationPending(t("y7F0Re"));
    provider = await paymentProvider(intent.payment_gateway_merchant_account_id);
    assertActive();
    const { state: bridgeState } = await api<{ state: string }>("POST", `/billing/popup-bridge/${source.type}`);
    assertActive();
    const address = source.billing_address;
    const methodName = ({ 3: "giropay", 4: "sofort", 5: "p24", 14: "bancontact", 15: "eps", 16: "ideal" } as Record<number, string>)[source.type];
    const billingDetails = { name: address?.name, email: source.email, address: { line1: address?.line_1, line2: address?.line_2, city: address?.city, state: address?.state, postal_code: address?.postal_code, country: address?.country } };
    onProgress?.({ type: "confirmation-started" });
    bankConfirmationStarted.add(confirmationKey);
    let result: ProviderResult;
    try {
      const operation = redirectConfirmations[source.type as keyof typeof redirectConfirmations];
      result = await provider[operation](intent.stripe_payment_intent_client_secret, {
        payment_method: { billing_details: billingDetails, [methodName]: source.type === 4 ? { country: address?.country } : { bank: source.bank } },
        return_url: `https://discord.com/api/v9/billing/popup-bridge/${source.type}/callback/${bridgeState}/success`,
      }, { handleActions: false });
    } catch (error) {
      assertActive();
      if (error instanceof Error && error.name === "AbortError") throw error;
      throw new PaymentRedirectVerificationPending(t("y7F0Re"), { cause: error });
    }
    assertActive();
    const verified = await readIntent();
    const verifiedStatus = state(verified);
    if (verifiedStatus) return verifiedStatus;
    if (result.error) {
      if (verified.status === "requires_action") return await redirect(verified);
      throw new PaymentRedirectVerificationPending(result.error.message ?? t("y7F0Re"));
    }
    if (!result.paymentIntent) throw new PaymentRedirectVerificationPending(t("y7F0Re"));
    return await redirect(verified, result.paymentIntent);
  } finally { provider?.destroy(); bankAuthentications.delete(confirmationKey); }
}

async function verifyProcessorFailure(intent: PaymentIntentDetails, assertActive: () => void, message: string): Promise<"authenticated" | "pending"> {
  let current: StripePaymentIntent;
  try { current = await readStripePaymentIntent(intent.stripe_payment_intent_client_secret, intent.payment_gateway_merchant_account_id); }
  catch (error) { assertActive(); throw new Error(message, { cause: error }); }
  assertActive();
  if (current.status === "canceled" || current.status === "requires_payment_method") throw new PaymentAuthenticationFailed(message);
  if (current.status === "succeeded") return "authenticated";
  if (current.status === "processing" || current.status === "requires_capture") return "pending";
  throw new Error(message);
}

export async function authenticatePayment(guildId: string | null, account: string, paymentId: string, source: PaymentSource | undefined, redirectURL?: string,
  onProgress?: (progress: PaymentAuthenticationProgress) => void, guard?: () => void): Promise<"authenticated" | "pending"> {
  const session = billingSessionId();
  const assertActive = () => { billingAccess(guildId, account, session); guard?.(); };
  assertActive();
  const openRedirect = async (url: string): Promise<"pending"> => {
    onProgress?.({ type: "redirect-ready", url });
    await Browser.OpenURL(url);
    assertActive();
    onProgress?.({ type: "redirect-opened" });
    return "pending";
  };
  if (redirectURL) {
    const url = new URL(redirectURL);
    if (url.protocol !== "https:" || url.username || url.password) throw new Error(t("BAr3rB"));
    return openRedirect(url.href);
  }
  const intent = await api<PaymentIntentDetails>("GET", `/users/@me/billing/stripe/payment-intents/payments/${paymentId}`);
  assertActive();
  if (source && source.type in redirectConfirmations) {
    return authenticateBankPayment(`${account}:${session}:${bankGatewaySession}:${paymentId}`, source, intent, assertActive, openRedirect, onProgress);
  }
  const provider = await paymentProvider(intent.payment_gateway_merchant_account_id);
  try {
    assertActive();
    onProgress?.({ type: "confirmation-started" });
    let result: ProviderResult;
    if (source?.type === 6) result = await provider.confirmSepaDebitPayment(intent.stripe_payment_intent_client_secret, { payment_method: intent.stripe_payment_intent_payment_method_id });
    else if (source?.type === 20) result = await provider.confirmPixPayment(intent.stripe_payment_intent_client_secret, { payment_method: intent.stripe_payment_intent_payment_method_id });
    else result = await provider.confirmCardPayment(intent.stripe_payment_intent_client_secret);
    assertActive();
    if (result.error || result.paymentIntent?.status === "canceled" || result.paymentIntent?.status === "requires_payment_method") {
      return await verifyProcessorFailure(intent, assertActive, result.error?.message ?? t("BAr3rB"));
    }
    return result.paymentIntent?.status === "succeeded" ? "authenticated" : "pending";
  } finally { provider.destroy(); }
}
