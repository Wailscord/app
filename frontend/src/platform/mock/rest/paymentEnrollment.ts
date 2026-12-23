import type { PaymentSource } from "@/views/billing/data";
import { enrollmentMethods } from "@/views/billing/enrollmentMethods";
import type { MockEnrollmentRedirect } from "../fixtures/paymentEnrollment";
import { GAME_COMMERCE_FIXTURE } from "../fixtures/gameCommerce";
import type { MockState } from "../state";
import { NOW, sf } from "../util";
import { fail, isRecord, notFound, ok, type Req, type Route } from "./core";

const adyenTypes = new Map([["paysafecard", 7], ["gcash", 8], ["grabpay_MY", 9], ["momo_wallet", 10], ["gopay_wallet", 12], ["kakaopay", 13], ["cashapp", 17]]);
const stripeTypes: Record<string, number> = { p24: 5, bancontact: 14, eps: 15, ideal: 16, pix: 20 };

function saveEnrollment(req: Req, s: MockState) {
  const state = s.paymentEnrollment;
  const token = typeof req.body.token === "string" ? req.body.token : "";
  const authorization = state.tokens.get(token);
  const paymentMethod = s.roleSubscriptions.paymentMethods.get(token);
  let type = authorization?.type ?? (paymentMethod ? stripeTypes[paymentMethod.type] : undefined);
  if (!type && req.body.payment_gateway === 5) {
    try {
      const method: unknown = JSON.parse(token);
      if (isRecord(method) && typeof method.type === "string" && Object.keys(method).length === 1) type = adyenTypes.get(method.type);
    } catch { return fail(400, 50035, "Invalid mock wallet token"); }
  }
  const bank = authorization?.bank ?? paymentMethod?.p24?.bank ?? paymentMethod?.eps?.bank ?? paymentMethod?.ideal?.bank;
  if ([5, 15, 16].includes(type ?? 0) && (!bank || req.body.bank !== bank)) return fail(400, 50035, "Invalid mock bank authorization");
  const method = enrollmentMethods.find((method) => method.type === type);
  if (!method || method.gateway !== req.body.payment_gateway || !state.context.allowed_payment_source_types.includes(method.type === 99 ? 1 : method.type)) return fail(400, 50035, "Payment method is unavailable for this mock store");
  if (authorization?.source) return ok(authorization.source);
  if (authorization?.outcome === "declined") return fail(400, 50048, "Mock provider declined authorization");
  if (authorization?.outcome === "canceled") return fail(400, 50035, "Mock authorization was canceled");
  const address = req.body.billing_address;
  if (!isRecord(address) || typeof address.country !== "string" || !state.context.allowed_billing_address_countries.includes(address.country)) return fail(400, 50035, "Billing country is unavailable for this mock store");
  if (method.gateway !== 2 && (typeof req.body.billing_address_token !== "string" || !s.roleSubscriptions.addresses.has(req.body.billing_address_token))) return fail(400, 50035, "Missing mock billing address validation");
  const source: PaymentSource = {
    id: sf(NOW, state.sequence++), type: method.type === 99 ? 1 : method.type, payment_gateway: method.gateway,
    billing_address: { name: String(address.name ?? ""), line_1: String(address.line_1 ?? ""), line_2: String(address.line_2 ?? ""),
      city: String(address.city ?? ""), state: String(address.state ?? ""), postal_code: String(address.postal_code ?? ""), country: address.country },
    ...(method.type === 2 ? { email: "mock-payer@example.invalid" } : method.type === 11 || method.type === 17 ? { username: "mock-payer" } : {}),
    ...(method.type === 99 ? { brand: "Mock Wallet", last_4: "4242" } : {}),
    ...([5, 15, 16].includes(method.type) ? { bank } : {}),
    ...(method.type === 5 || method.type === 20 ? { email: String(address.email ?? "mock-payer@example.invalid") } : {}),
    ...(method.type === 20 ? { pix: { tax_id: "mock-tax-id" } } : {}),
  };
  if (authorization?.outcome === "pending" || [8, 10, 12, 13].includes(method.type)) {
    let returnURL: URL;
    try { returnURL = new URL(String(req.body.return_url)); } catch { return fail(400, 50035, "Missing mock authorization return URL"); }
    const match = /^\/api\/v9\/billing\/popup-bridge\/(\d+)\/callback\/([^/]+)\/success$/.exec(returnURL.pathname);
    if (returnURL.origin !== "https://discord.com" || !match || Number(match[1]) !== method.type || state.bridges.get(match[2]) !== method.type) return fail(400, 50035, "Invalid mock popup state");
    const previous = state.redirects.get(match[2]);
    const redirect: MockEnrollmentRedirect = previous ?? { type: method.type, source, completed: false };
    state.redirects.set(match[2], redirect);
    return { status: 400, body: { code: 100047, message: "Mock provider authorization is pending", adyen_redirect_url: `https://payments.example.invalid/mock/${match[2]}` } };
  }
  s.paymentSources.push(source);
  if (authorization) authorization.source = source;
  else if (paymentMethod) state.tokens.set(token, { type: method.type, outcome: "approved", bank, source });
  return ok(source);
}

export const paymentEnrollmentRoutes: Route[] = [
  { method: "GET", pattern: /^\/users\/@me\/billing\/payment-source-creation-context$/, handler: (_req, s) => ok(s.paymentEnrollment.context) },
  { method: "POST", pattern: /^\/billing\/popup-bridge\/(\d+)$/, handler: (req, s) => {
    const type = Number(req.params[0]);
    if (![2, 3, 4, 5, 7, 8, 9, 10, 12, 13, 14, 15, 16, 17].includes(type)) return fail(400, 50035, "Unsupported mock payment source");
    const state = `mock_enrollment_bridge_${s.paymentEnrollment.sequence++}`;
    s.paymentEnrollment.bridges.set(state, type);
    s.roleSubscriptions.popupBridges.set(state, type);
    return ok({ state });
  } },
  { method: "GET", pattern: /^\/users\/@me\/billing\/payment-sources\/(\d+)$/, handler: (req, s) => {
    const source = s.paymentSources.find((source) => source.id === req.params[0]);
    return source ? ok(source) : notFound("Mock payment source");
  } },
  { method: "POST", pattern: /^\/users\/@me\/billing\/payment-sources\/validate-billing-address$/, handler: (req, s) => {
    const address = req.body.billing_address;
    if (!isRecord(address) || !["name", "line_1", "country"].every((field) => typeof address[field] === "string" && address[field].trim()) || typeof address.country !== "string" ||
      !s.paymentEnrollment.context.allowed_billing_address_countries.includes(address.country) || ["US", "CA"].includes(address.country) && !address.postal_code) return fail(400, 50035, "Enter a complete mock billing address");
    const token = `mock_address_${s.roleSubscriptions.sequence++}`;
    s.roleSubscriptions.addresses.set(token, { name: String(address.name), line_1: String(address.line_1), line_2: String(address.line_2 ?? ""), city: String(address.city ?? ""),
      state: String(address.state ?? ""), postal_code: String(address.postal_code ?? ""), country: address.country });
    return ok({ token });
  } },
  { method: "POST", pattern: /^\/users\/@me\/billing\/payment-sources$/, matches: (req, s) => req.body.payment_gateway !== 1 ||
    typeof req.body.token === "string" && (s.paymentEnrollment.tokens.has(req.body.token) || s.roleSubscriptions.paymentMethods.has(req.body.token)), handler: saveEnrollment },
  { method: "POST", pattern: /^\/billing\/gift-card\/redeem$/, handler: (req, s) => {
    const card = typeof req.body.pin === "string" ? s.paymentEnrollment.giftCards.get(req.body.pin) : undefined;
    if (!card || card.redeemed) return fail(400, 50035, "Invalid or redeemed mock gift card");
    if (!req.body.postal_code && !req.body.country_code) return fail(400, 50035, "Mock billing information is required");
    card.redeemed = true;
    s.gameCommerce.walletBalance += card.amount;
    if (!s.paymentSources.some((source) => source.type === 19)) s.paymentSources.push({ id: GAME_COMMERCE_FIXTURE.walletId, type: 19, payment_gateway: 10, brand: "Mock Gift Card" });
    return ok({ amount: card.amount, currency: card.currency });
  } },
];
