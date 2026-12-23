import { getLocale, t } from "@/i18n";
import { api } from "@/stores/actions/messages";
import { billingMoney, externalSubscription } from "@/views/billing/data";
import type { BoostPlan } from "@/views/guildSpace/boosts/checkoutData";
import { isSquadPlan, planItem, type NitroSubscription } from "@/views/nitroSubscription/model";
import { basicSKU, discountedAmount, nitroSKU, type NitroOffer } from "@/views/nitroSubscription/offers";

export type CardSKU = typeof basicSKU | typeof nitroSKU;
export const cardPlans = {
  [basicSKU]: { month: "978380692553465866", year: "1024422698568122368" },
  [nitroSKU]: { month: "511651880837840896", year: "511651885459963904" },
} as const;
export const squadPlan = "1432523012455792640";
const classicPlans = { month: "511651871736201216", year: "511651876987469824" } as const;
const monthlyPlans = [classicPlans.month, ...Object.values(cardPlans).map(({ month }) => month)];
const yearly = 4;

export async function loadNitroPlans(signal: AbortSignal): Promise<BoostPlan[]> {
  const groups = await Promise.all(Object.keys(cardPlans).map((sku) =>
    api<BoostPlan[]>("GET", `/store/published-listings/skus/${sku}/subscription-plans`, undefined, undefined, undefined, signal)));
  return groups.flat();
}

export function listPrice(plans: readonly BoostPlan[] | undefined, id: string) {
  return plans?.find((plan) => plan.id === id)?.prices?.["0"]?.country_prices.prices[0];
}

export const priceText = (price: ReturnType<typeof listPrice>) => price && billingMoney(price.amount, price.currency);

export interface PlanChoice {
  id: string; name: string; price?: string; oldPrice?: string; note?: string; badge?: string; highlighted: boolean; disabled: boolean;
}

export const samePlanTier = (sku: CardSKU, planId: string | undefined) => planId === cardPlans[sku].month || planId === cardPlans[sku].year;
const monthlyBlocked = (sku: CardSKU, planId: string | undefined) =>
  sku === nitroSKU && (planId === cardPlans[basicSKU].year || planId === classicPlans.year);

function discountNote(yearlyPlan: boolean, { discount }: NonNullable<NitroOffer["discount"]>, discountedPrice: string, regularPrice: string) {
  const { user_usage_limit_interval: interval, user_usage_limit_interval_count: count } = discount;
  if ((interval === yearly) !== yearlyPlan) return;
  return yearlyPlan ? t("G88D2T", { discountedPrice, numYears: count, regularPrice }) : t("x+qUAi", { discountedPrice, numMonths: count, regularPrice });
}

export function planChoices(plans: readonly BoostPlan[] | undefined, sku: CardSKU, offer: NitroOffer, current?: string): { choices: PlanChoice[]; initial: string | null } {
  const { month, year } = cardPlans[sku], blocked = monthlyBlocked(sku, current), subscribed = samePlanTier(sku, current);
  const percent = Number(offer.discount?.discount.amount);
  const trial = offer.trial?.subscription_trial.sku_id === sku;
  const reduced = new Set(offer.discount?.discount.plan_ids.filter((id) => listPrice(plans, id)));
  const monthlyReduced = reduced.has(month), nitro = sku === nitroSKU;
  const choice = (id: string): PlanChoice => {
    const isYear = id === year, regular = listPrice(plans, id), price = priceText(regular);
    const lower = offer.discount && regular && reduced.has(id) && billingMoney(discountedAmount(offer.discount, regular.amount), regular.currency);
    const perMonth = nitro && isYear && !reduced.size && regular ? t("uVgNlo", { price: billingMoney(regular.amount / 12, regular.currency) }) : undefined;
    return {
      id, name: t(isYear ? "/Q4HRN" : "DKzs96"), price: lower || price, oldPrice: lower ? price : undefined,
      note: lower && offer.discount && price ? discountNote(isYear, offer.discount, lower, price) : perMonth,
      badge: lower ? t("IAybsG", { discount: new Intl.NumberFormat(getLocale(), { style: "percent" }).format(percent / 100) }) : undefined,
      highlighted: nitro && (trial || !!lower || isYear && (!monthlyReduced || blocked)), disabled: subscribed || !isYear && blocked,
    };
  };
  return { choices: [choice(year), choice(month)], initial: nitro ? monthlyReduced && !blocked ? month : year : null };
}

export function squadAvailable(subscription: NitroSubscription | undefined): boolean {
  if (!subscription) return true;
  const plan = planItem(subscription)?.plan_id;
  return !externalSubscription(subscription.payment_gateway) && !isSquadPlan(plan) && monthlyPlans.some((id) => id === plan);
}
