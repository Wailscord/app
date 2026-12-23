import type { CurrentUser } from "@/discord/types";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { nitroSKU, type Allowance } from "@/stores/actions/referrals";
import { getCurrentUser } from "@/stores/user";
import { boostPlanSKU, type BoostSubscription } from "../guildSpace/boosts/policy";
import { externalSubscription } from "./data";

export function paidReferrer(user: CurrentUser | undefined) {
  const state = user?.premium_state as { premium_subscription_type?: number } | undefined;
  return user?.verified === true && user.premium_type === 2 && state?.premium_subscription_type === 4;
}

type Plan = BoostSubscription & {
  gift_subscription?: boolean;
  trial_id?: string | null;
  trial_ends_at?: string | null;
  metadata?: { active_discount_expires_at?: string | null };
};

export async function referralProgram(session: PrivatePanelSession) {
  session.assertCurrent();
  if (!paidReferrer(getCurrentUser())) return;
  const plans = await session.request<Plan[]>("GET", "/users/@me/billing/subscriptions");
  session.assertCurrent();
  let eligible: { monthly: boolean } | undefined;
  const now = Date.now();
  for (const plan of plans) {
    if (plan.user_id !== session.account || plan.type !== 1 || plan.gift_subscription || ![1, 2, 3, 9].includes(plan.status)) continue;
    const item = plan.items?.find((i) => boostPlanSKU(i.plan_id) === nitroSKU);
    if (!item) continue;
    if (eligible || item.quantity !== 1) return;
    if (plan.trial_id != null || plan.trial_ends_at != null) {
      if (!plan.trial_ends_at || !(Date.parse(plan.trial_ends_at) <= now)) return;
    }
    const discount = plan.metadata?.active_discount_expires_at;
    if (discount != null && !(Date.parse(discount) < now)) return;
    eligible = { monthly: item.plan_id === "511651880837840896" && !externalSubscription(plan.payment_gateway) };
  }
  if (paidReferrer(getCurrentUser())) return eligible;
}

export function referralProgress(allowance: Allowance, monthly: boolean, bucket: number, settings: boolean) {
  let redeemed = 0, converted = 0, granted = 0;
  for (const status of allowance.recipients.values()) {
    if (status !== 2) redeemed++;
    if (status === 3 || status === 4) converted++;
    if (status === 4) granted++;
  }
  const reward = settings ? null : bucket === 1 || bucket === 3 ? "orbs" : monthly && (bucket === 2 || bucket === 4) ? "discount" : null;
  const sent = allowance.sent.size, full = sent === 3;
  const spend = reward === "orbs" && full && converted > 0;
  const title = reward === "orbs" ? "tAlkl4" : reward === "discount" ? "/JJ9I5" : "USo4s7";
  const action = spend ? "iw5Ccc" : settings && full ? "SY9tyI" : "Lm2nFc";
  const disabled = !settings && !spend && (!allowance.hasFriends || full || !allowance.remaining);
  const body = settings ? full ? "TYu+MH" : "omMr+V"
    : !allowance.hasFriends ? "zWhX/Q"
    : reward === "orbs" ? granted === 3 ? "OluhLp" : full ? "1aV1j9" : "cfE0uG"
    : reward === "discount" ? granted === 3 ? "8BYihN" : full ? "QNrPuS" : "+fcvlI"
    : !full ? "omMr+V" : redeemed === 3 ? "1aEjsH" : "+u3AOO";
  return { sent, redeemed, granted, reward, alternate: !!reward && bucket >= 3, title, action, disabled, body, spend } as const;
}
