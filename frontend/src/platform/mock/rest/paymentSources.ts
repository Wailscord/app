import type { PaymentSource } from "@/views/billing/data";
import type { StripePaymentMethodOptions } from "@/views/billing/provider";
import { type Req, fail } from "./core";

interface PaymentInitializationState {
  paymentMethods: ReadonlyMap<string, StripePaymentMethodOptions>;
  popupBridges: ReadonlyMap<string, number>;
}
const stripeTypes: Record<number, string> = { 3: "giropay", 4: "sofort", 5: "p24", 14: "bancontact", 15: "eps", 16: "ideal", 20: "pix" };
export function savedPaymentInitializationError(req: Req, state: PaymentInitializationState, source: PaymentSource) {
  const expectedType = stripeTypes[source.type];
  if (expectedType) {
    const method = typeof req.body.payment_source_token === "string" ? state.paymentMethods.get(req.body.payment_source_token) : undefined;
    if (!method || method.type !== expectedType ||
      source.type === 5 && method.p24?.bank !== source.bank || source.type === 15 && method.eps?.bank !== source.bank ||
      source.type === 16 && method.ideal?.bank !== source.bank || source.type === 20 && method.billing_details.tax_id !== source.pix?.tax_id) return fail(400, 50035, "Invalid payment source token");
  } else if (source.type === 7 || source.type === 9) {
    if (req.body.payment_source_token !== (source.type === 7 ? '{"type":"paysafecard"}' : '{"type":"grabpay_MY"}')) return fail(400, 50035, "Invalid Adyen payment source token");
  } else if (req.body.payment_source_token !== null) return fail(400, 50035, "Unexpected payment source token");
  const requiresBridge = req.method === "POST" ? [7, 8, 9, 10, 12, 13, 17].includes(source.type) : [7, 9, 3, 5, 4, 14, 15, 16].includes(source.type);
  if (requiresBridge) {
    if (typeof req.body.return_url !== "string") return fail(400, 50035, "Missing payment return URL");
    let url: URL;
    try { url = new URL(req.body.return_url); } catch { return fail(400, 50035, "Invalid payment return URL"); }
    const match = /^\/api\/v9\/billing\/popup-bridge\/(\d+)\/callback\/([^/]+)\/success$/.exec(url.pathname);
    if (url.origin !== "https://discord.com" || !match || Number(match[1]) !== source.type || state.popupBridges.get(match[2]) !== source.type) return fail(400, 50035, "Invalid payment return state");
  }
}
