import type { StripePaymentIntent } from "@/views/billing/isolatedStripeAPI";
import { mockPaymentId } from "../paymentIntents";
import type { MockState } from "../state";
import { DAY, NOW, sf } from "../util";
import { billingHistoryRoutes } from "./billingHistory";
import { completeMockRolePayment } from "./roleSubscriptions";
import { completeMockBoostPayment } from "./guildBoosts";
import { completeMockProgramRewardsPayment } from "./programRewards";
import { purchasedGiftRoutes, recurringGiftSubscriptions } from "./purchasedGifts";
import { squadRoutes } from "./squad";
import { referralRoutes } from "./referrals";
import { ok, q1, type Route } from "./core";

const paymentIntentStates = new WeakMap<MockState, Map<string, StripePaymentIntent["status"]>>();

export function readMockStripePaymentIntent(s: MockState, secret: string): StripePaymentIntent {
  const id = mockPaymentId(secret);
  if (!id) throw new Error("Unknown offline payment intent.");
  const known = s.programRewards.pendingPayments.has(id) || s.roleSubscriptions.pendingPayments.has(id) || s.guildBoosts.pendingPayments.has(id);
  const status = paymentIntentStates.get(s)?.get(id) ?? (known ? "requires_payment_method" : undefined);
  if (!status) throw new Error("Unknown offline payment intent.");
  return { id: `pi_mock${id}`, object: "payment_intent", status };
}

export function completeMockBillingPayment(s: MockState, secret: string): boolean {
  const id = mockPaymentId(secret);
  if (!id) return false;
  const programPayment = s.programRewards.pendingPayments.get(id);
  if (!programPayment && !s.roleSubscriptions.pendingPayments.has(id) && !s.guildBoosts.pendingPayments.has(id)) return false;
  const complete = programPayment ? completeMockProgramRewardsPayment(s, secret) :
    s.roleSubscriptions.pendingPayments.has(id) ? completeMockRolePayment(s, secret) : completeMockBoostPayment(s, secret);
  const processing = programPayment && s.programRewards.pendingSettlement &&
    s.paymentSources.some((source) => source.id === programPayment.sourceId && !source.invalid && source.last_4 !== "3184");
  let intents = paymentIntentStates.get(s);
  if (!intents) { intents = new Map(); paymentIntentStates.set(s, intents); }
  intents.set(id, complete ? "succeeded" : processing ? "processing" : "requires_payment_method");
  return complete;
}

export const billingRoutes: Route[] = [
  ...billingHistoryRoutes,
  ...purchasedGiftRoutes,
  ...squadRoutes,
  ...referralRoutes,
  { method: "GET", pattern: /^\/users\/@me\/billing\/payment-sources$/, handler: (_req, s) => ok(s.paymentSources) },
  {
    method: "GET", pattern: /^\/users\/@me\/billing\/subscriptions$/,
    handler: (req, s) => ok([...s.guildBoosts.subscriptions.map((row) => q1(req, "include_gift_expiration_context") !== "true" ? row :
      { ...row, gift_expiration_context: { gift_period_invoice_id: sf(NOW - 27 * DAY, 88), expires_at: row.current_period_end } }),
      ...s.roleSubscriptions.subscriptions, ...s.gameCommerce.appSubscriptions,
      ...s.hosting.subscriptions,
      ...q1(req, "with_gift_subscription") === "true" ? recurringGiftSubscriptions(s) : []]),
  },
  {
    method: "GET", pattern: /^\/users\/@me\/guilds\/premium\/subscription-slots$/,
    handler: (_req, s) => ok(s.guildBoosts.slots),
  },
];
