import { isMock } from "@/platform/native";
import { stripeIntentID, validateSDKResult } from "./isolatedSDKResults";

const stripeKeys: Record<string, string> = {
  "1527736866172829696": "pk_live_CUQtlpQUF0vufWpnpUmQvcdi",
  "1527736866177024000": "pk_live_51U3O5oFvPmMb4USIG7EcwsqswwmagHDVpHGs5pI1MvRW7EQAUeajQPM0nfvPN91c5zuJq176HTle86at4xmqOlp6002j3KeM8n",
};
export function stripePublishableKey(merchant?: string | null): string { return merchant && stripeKeys[merchant] || stripeKeys["1527736866172829696"]; }
export interface StripePaymentIntent {
  id: string;
  object: "payment_intent";
  status: string;
  next_action?: { type: string; redirect_to_url?: { url: string } } | null;
}
export async function readStripePaymentIntent(clientSecret: string, merchant?: string | null): Promise<StripePaymentIntent> {
  const id = stripeIntentID(clientSecret, "pi");
  let value: unknown;
  if (isMock) {
    const [{ readMockStripePaymentIntent }, { mockState }] = await Promise.all([import("@/platform/mock/rest/billing"), import("@/platform/mock/state")]);
    value = readMockStripePaymentIntent(mockState(), clientSecret);
  } else {
    const endpoint = new URL(`https://api.stripe.com/v1/payment_intents/${id}`);
    endpoint.searchParams.set("client_secret", clientSecret);
    const response = await fetch(endpoint.href, {
      method: "GET", headers: { Authorization: `Bearer ${stripePublishableKey(merchant)}` }, credentials: "omit", redirect: "error", cache: "no-store",
      referrerPolicy: "no-referrer", signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error("Payment redirect verification unavailable");
    value = await response.json();
  }
  if (!value || typeof value !== "object" || !("object" in value) || value.object !== "payment_intent") throw new Error("Invalid payment intent response");
  validateSDKResult("stripe.confirmCardPayment", [clientSecret], { paymentIntent: value });
  return value as StripePaymentIntent;
}
