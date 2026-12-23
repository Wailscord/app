import { useEffect, useSyncExternalStore } from "react";
import { getLocale, t, type MessageKey } from "@/i18n";
import type { DiscountOffer, PremiumOffer, TrialOffer } from "@/platform/native";
import { api } from "@/stores/actions/messages";
import { useStartupFacts } from "@/stores/startupFacts";
import { useCurrentUser } from "@/stores/user";

export const basicSKU = "978380684370378762", nitroSKU = "521847234246082599";
export const yearlyDiscounts = new Set(["1503844767820152833", "1503844767820152834"]);
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;

export interface NitroOffer { trial?: TrialOffer & { subscription_trial: NonNullable<TrialOffer["subscription_trial"]> }; discount?: DiscountOffer }
const current = (offer: { expires_at?: string | null }, now: number) => !offer.expires_at || Date.parse(offer.expires_at) > now;
export function activeOffer(offer: PremiumOffer | null, account: string, now = Date.now()): NitroOffer {
  const { user_discount_offer: discount, user_trial_offer: trial } = offer ?? {};
  if (discount && discount.user_id === account && !discount.applied_at && current(discount, now)) return { discount };
  const plan = trial?.subscription_trial;
  return trial && plan && trial.user_id === account && !trial.redeemed_at && current(trial, now) ? { trial: { ...trial, subscription_trial: plan } } : {};
}

let tick = Date.now();
const minute = (listener: () => void) => {
  const timer = setInterval(() => { tick = Date.now(); listener(); }, MINUTE);
  return () => clearInterval(timer);
};
export function useNitroOffer(): NitroOffer & { now: number } {
  const offer = useStartupFacts((state) => state.premiumOffer);
  const user = useCurrentUser(), now = useSyncExternalStore(minute, () => tick);
  return { ...(user && !user.premium_type ? activeOffer(offer, user.id, Math.max(now, Date.now())) : {}), now };
}

const announcedTrials = new Set(["520373071933079552", "902329034132684800", "983601860436819968", "983601860436819969", "984244797441048577", "1004850445463584768",
  "1070132870233980928", "1073698058383917056", "1268347360493174784", "1161363847311785984"]);
const quietDiscounts = new Set(["1223319122125783040", "1223380890109870080"]);

export function useUnseenOffers() {
  const { trial, discount } = useNitroOffer();
  return Number(!!trial && !trial.expires_at && announcedTrials.has(trial.trial_id)) + Number(!!discount && !discount.expires_at && !quietDiscounts.has(discount.discount_id));
}

export function useAcknowledgeOffer(shown: boolean, { trial, discount }: NitroOffer) {
  const waiting = [trial, discount].find((offer) => offer && !offer.expires_at)?.id;
  useEffect(() => {
    if (shown && waiting) void acknowledgeOffer(waiting).catch(() => undefined);
  }, [shown, waiting]);
}
let acknowledging: string | undefined;
async function acknowledgeOffer(id: string) {
  const before = useStartupFacts.getState().premiumOffer;
  if (acknowledging === id || !before) return;
  acknowledging = id;
  const pending = (offer?: { id: string; expires_at?: string | null } | null) => offer && !offer.expires_at ? offer.id : undefined;
  const { user_trial_offer: trial, user_discount_offer: discount } = await api<{ user_trial_offer?: TrialOffer | null; user_discount_offer?: DiscountOffer | null }>("POST", "/users/@me/billing/user-offer/ack",
    { user_trial_offer_id: pending(before.user_trial_offer), user_discount_offer_id: pending(before.user_discount_offer) });
  if (useStartupFacts.getState().premiumOffer === before) useStartupFacts.setState({ premiumOffer: { user_trial_offer: trial ?? before.user_trial_offer, user_discount_offer: discount ?? before.user_discount_offer } });
}

const parts = (ms: number) => ({ days: Math.floor(ms / DAY), hours: Math.floor(ms % DAY / HOUR), minutes: Math.floor(ms % HOUR / MINUTE) });

export type Interval = { interval: 1 | 2 | 3; interval_count: number };
type IntervalText = Record<"weeks" | "days" | "months" | "years", MessageKey>;
function intervalText(keys: IntervalText, { interval, interval_count: count }: Interval, values?: Record<string, unknown>) {
  if (interval === 3) return count >= 7 && count % 7 === 0 ? t(keys.weeks, { weeks: count / 7, ...values }) : t(keys.days, { days: count, ...values });
  return interval === 2 ? t(keys.years, { years: count, ...values }) : t(keys.months, { months: count, ...values });
}
export const trialLength = (trial: Interval) => intervalText({ weeks: "EmoBD2", days: "k2UNz+", months: "kridzK", years: "PClsrw" }, trial);
export const trialFree = (trial: Interval) => intervalText({ weeks: "EIpHEj", days: "kbBj/h", months: "4SEnCZ", years: "9DFiHk" }, trial);
export const trialPrice = () => new Intl.NumberFormat(getLocale(), { style: "currency", currency: "usd", maximumFractionDigits: 0 }).format(0);
export const trialTry = (trial: Interval) => intervalText({ weeks: "1MYPH0", days: "pYfIoO", months: "96hTLe", years: "B0ZmdG" }, trial);
const tryFree = (trial: Interval) => intervalText({ weeks: "C6i5Jt", days: "cR9ifw", months: "8FZfNo", years: "xzAcST" }, trial, { price: trialPrice() });

export const trialPeriod = ({ subscription_trial: plan }: TrialOffer) => t(plan?.interval !== 3 ? "+S5lrV" : plan.interval_count > 7 ? "Z1V2cs" : "MI1rHs");
export function trialEnd({ subscription_trial: plan }: TrialOffer): Date {
  const end = new Date(), count = plan?.interval_count ?? 0;
  if (plan?.interval === 3) end.setDate(end.getDate() + count);
  else end.setMonth(end.getMonth() + count * (plan?.interval === 2 ? 12 : 1));
  return end;
}

export function offerTooltip({ trial, discount }: NitroOffer, now = Date.now()): string | undefined {
  const ends = (trial ?? discount)?.expires_at;
  if (!ends) return;
  const { days, hours, minutes } = parts(Math.max(0, Date.parse(ends) - now));
  const pick = (byDays: MessageKey, byHours: MessageKey, byMinutes: MessageKey, values?: Record<string, unknown>) =>
    days > 0 ? t(byDays, { days, ...values }) : hours > 0 ? t(byHours, { hours, ...values }) : t(byMinutes, { minutes: Math.max(minutes, 1), ...values });
  if (trial) return trial.subscription_trial.sku_id === basicSKU ? pick("sP5OqC", "7Lhfu7", "coDiS0") :
    pick("GPqVWT", "WFMtg1", "SxXB42", { trialPeriod: trialLength(trial.subscription_trial) });
  if (!discount) return;
  const discountPercentage = new Intl.NumberFormat(getLocale(), { style: "percent", maximumFractionDigits: 0 }).format(Number(discount.discount.amount) / 100);
  return yearlyDiscounts.has(discount.discount_id) ? pick("3tVpo8", "TXUGPd", "CAxpzK", { discountPercentage }) : pick("7mw8CZ", "0hYT6o", "2rh7rw", { discountPercentage });
}

export function offerBadge({ trial, discount }: NitroOffer): string | undefined {
  return discount ? t("/DTtr6") : trial && trialFree(trial.subscription_trial);
}

export function offerEnds({ trial, discount }: NitroOffer, now = Date.now()): string | undefined {
  const ends = (trial ?? discount)?.expires_at;
  if (!ends) return;
  const left = Date.parse(ends) - now, hours = Math.floor(left / HOUR);
  if (hours > 24) return t("xs9VPm", { numDays: Math.floor(left / DAY) });
  return hours > 1 ? t("p7KX59", { numHours: hours }) : t("XtQ+Ap", { numMinutes: Math.max(0, Math.floor(left / MINUTE)) });
}

export function offerAction({ trial, discount }: NitroOffer, sku = nitroSKU, short = false): string | undefined {
  if (discount) {
    if (short) return t("fkPGat");
    return sku === nitroSKU ? t(yearlyDiscounts.has(discount.discount_id) ? "ZhPpOu" : "bkQ4bH", { percent: Number(discount.discount.amount) }) : undefined;
  }
  if (!trial || trial.subscription_trial.sku_id !== sku) return;
  return sku === nitroSKU || short ? tryFree(trial.subscription_trial) : t("nTmm2v", { freeTrialText: trialFree(trial.subscription_trial) });
}

export function discountedAmount(discount: DiscountOffer, amount: number) {
  return Math.round(amount * (1 - Number(discount.discount.amount) / 100));
}
