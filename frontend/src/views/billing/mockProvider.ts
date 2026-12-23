import { t } from "@/i18n";
import { mockState } from "@/platform/mock/state";
import { completeMockBillingPayment, readMockStripePaymentIntent } from "@/platform/mock/rest/billing";
import type { CardElement, Stripe } from "./provider";
import { stripeIntentID } from "./isolatedSDKResults";

class MockCardElement implements CardElement {
  select: HTMLSelectElement | null = null;
  constructor(private readonly onChange: (complete: boolean) => void) {}
  mount(element: HTMLElement) {
    const select = document.createElement("select");
    select.setAttribute("aria-label", t("azZaZa"));
    for (const [last4, brand] of [["4242", "Mock Visa"], ["0002", "Mock declined Visa"], ["3155", "Mock authentication Visa"], ["3184", "Mock failed authentication Visa"]]) {
      const option = document.createElement("option");
      option.value = last4;
      option.textContent = `${brand} ${t("QvBAQk", { last4 })}`;
      select.append(option);
    }
    element.replaceChildren(select);
    this.select = select;
    this.onChange(true);
  }
  destroy() { this.select?.remove(); this.select = null; }
}

const invalidPayment = async () => ({ error: { message: t("BAr3rB") } });

export const mockPaymentProvider: Stripe = {
  destroy() {},
  elements: () => ({ create: (_type, onChange) => new MockCardElement(onChange) }),
  createToken: async (card) => card instanceof MockCardElement && card.select ? { token: { id: `mock_card_${card.select.value}` } } : { error: { message: t("khEaRI") } },
  createPaymentMethod: async (options) => {
    if ((options.type === "eps" && !options.eps?.bank) || (options.type === "p24" && !options.p24?.bank) ||
      (options.type === "sofort" && !options.sofort?.country) || (options.type === "pix" && !options.billing_details.tax_id)) return { error: { message: t("khEaRI") } };
    const state = mockState().roleSubscriptions;
    const id = `pm_mock_${state.sequence++}`;
    state.paymentMethods.set(id, structuredClone(options));
    return { paymentMethod: { id } };
  },
  confirmCardSetup: async (secret, options) => {
    if (!options || typeof options !== "object" || !("payment_method" in options) || !options.payment_method || typeof options.payment_method !== "object" || !("card" in options.payment_method)) return { error: { message: t("khEaRI") } };
    const card = options.payment_method.card;
    const state = mockState().roleSubscriptions;
    if (!state.setupIntents.has(secret) || !card || typeof card !== "object" || !("token" in card) || typeof card.token !== "string" || !/^mock_card_(4242|0002|3155|3184)$/.test(card.token)) return { error: { message: t("khEaRI") } };
    const id = stripeIntentID(secret, "seti");
    state.setupIntents.set(secret, card.token.slice("mock_card_".length));
    return { setupIntent: { id, status: "succeeded", payment_method: `mock_payment_method_${secret}` } };
  },
  confirmCardPayment: async (secret) => {
    const id = stripeIntentID(secret, "pi");
    const state = mockState();
    if (completeMockBillingPayment(state, secret)) return { paymentIntent: { id, status: "succeeded" } };
    if (readMockStripePaymentIntent(state, secret).status === "processing") return { paymentIntent: { id, status: "processing" } };
    return { error: { message: t("BAr3rB") } };
  },
  confirmGiropayPayment: invalidPayment,
  confirmSofortPayment: invalidPayment,
  confirmP24Payment: invalidPayment,
  confirmBancontactPayment: invalidPayment,
  confirmEpsPayment: invalidPayment,
  confirmIdealPayment: invalidPayment,
  confirmSepaDebitPayment: invalidPayment,
  confirmPixPayment: invalidPayment,
};
