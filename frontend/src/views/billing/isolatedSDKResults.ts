import type { SDKOperation } from "./isolatedSDK";

function record(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
function identifier(value: unknown): value is string { return typeof value === "string" && value.trim().length > 0; }
const paymentStatuses = ["requires_payment_method", "requires_confirmation", "requires_action", "processing", "requires_capture", "canceled", "succeeded"];
const setupStatuses = ["requires_payment_method", "requires_confirmation", "requires_action", "processing", "canceled", "succeeded"];
const stripeErrorTypes = ["api_connection_error", "api_error", "authentication_error", "card_error", "idempotency_error", "invalid_request_error", "rate_limit_error", "validation_error"];

export function stripeIntentID(secret: unknown, kind: "pi" | "seti"): string {
  if (typeof secret !== "string") throw new Error("Invalid payment intent secret");
  const match = /^(pi_[A-Za-z0-9]+|seti_[A-Za-z0-9]+)_secret_[A-Za-z0-9]+$/.exec(secret);
  if (!match || !match[1].startsWith(`${kind}_`)) throw new Error("Invalid payment intent secret");
  return match[1];
}
function providerError(value: unknown): boolean {
  if (!record(value) || !(identifier(value.message) || typeof value.type === "string" && stripeErrorTypes.includes(value.type))) return false;
  if (value.message !== undefined && typeof value.message !== "string" || value.code !== undefined && !identifier(value.code) ||
    value.type !== undefined && (typeof value.type !== "string" || !stripeErrorTypes.includes(value.type))) return false;
  return value.setup_intent === undefined || record(value.setup_intent) && typeof value.setup_intent.status === "string" && setupStatuses.includes(value.setup_intent.status);
}
function intent(value: unknown, setup: boolean, secret: unknown): boolean {
  if (!record(value) || !identifier(value.id) || typeof value.status !== "string" || !(setup ? setupStatuses : paymentStatuses).includes(value.status)) return false;
  if (value.id !== stripeIntentID(secret, setup ? "seti" : "pi")) return false;
  if (setup && value.payment_method !== null && !identifier(value.payment_method)) return false;
  if (setup && value.status === "succeeded" && !identifier(value.payment_method)) return false;
  if (value.next_action != null) {
    if (!record(value.next_action) || !identifier(value.next_action.type)) return false;
    if (value.next_action.type === "redirect_to_url" && (!record(value.next_action.redirect_to_url) || !identifier(value.next_action.redirect_to_url.url))) return false;
  }
  return true;
}
function stripeResult(value: unknown, field: "token" | "paymentMethod" | "paymentIntent" | "setupIntent", secret?: unknown): boolean {
  if (!record(value)) return false;
  if (value.error !== undefined) return providerError(value.error) && value[field] === undefined;
  const result = value[field];
  return field === "paymentIntent" || field === "setupIntent" ? intent(result, field === "setupIntent", secret) : record(result) && identifier(result.id);
}
export function stripeRedirectURL(value: unknown, expectedId: string): string {
  if (!record(value) || value.id !== expectedId || value.status !== "requires_action" || !record(value.next_action) || value.next_action.type !== "redirect_to_url" ||
    !record(value.next_action.redirect_to_url) || !identifier(value.next_action.redirect_to_url.url)) throw new Error("Invalid payment redirect action");
  const url = new URL(value.next_action.redirect_to_url.url);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Invalid payment redirect URL");
  return url.href;
}
export function validateSDKResult(operation: SDKOperation, payload: unknown, value: unknown, enrollmentMethod?: number): void {
  let valid = false;
  if (operation === "stripe.init" || operation === "stripe.card.mount" || operation === "enrollment.mount" || operation === "paypal.callback") valid = value === undefined;
  else if (operation === "stripe.card.token") valid = stripeResult(value, "token");
  else if (operation === "stripe.method.create") valid = stripeResult(value, "paymentMethod");
  else if (operation.startsWith("stripe.confirm")) valid = Array.isArray(payload) && stripeResult(value, operation === "stripe.confirmCardSetup" ? "setupIntent" : "paymentIntent", payload[0]);
  else if (operation === "enrollment.authorize" && record(value)) {
    if (enrollmentMethod === 99) valid = record(payload) && stripeResult(value, "setupIntent", payload.clientSecret);
    else if (enrollmentMethod === 20) {
      valid = stripeResult(value, "paymentMethod");
      if (valid && value.error === undefined) valid = record(value.paymentMethod) && record(value.paymentMethod.billing_details) && identifier(value.paymentMethod.billing_details.tax_id);
    } else if (enrollmentMethod === 5 || enrollmentMethod === 15 || enrollmentMethod === 16) valid = identifier(value.bank);
    else if (enrollmentMethod === 2 || enrollmentMethod === 11 || enrollmentMethod === 17) {
      valid = identifier(value.token) && (value.account === undefined || typeof value.account === "string") &&
        (value.address === undefined || record(value.address) && Object.values(value.address).every((part) => part === undefined || typeof part === "string"));
    }
  }
  if (!valid) throw new Error("Invalid payment SDK result");
}
