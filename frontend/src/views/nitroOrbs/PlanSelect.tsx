import type { ReactNode } from "react";
import { Anchor, Avatar, Button, Heading, RadioGroup, Text } from "@/components/common";
import { NitroWheelIcon } from "@/icons";
import { getLocale, t, tx, type MessageKey } from "@/i18n";
import type { TrialOffer } from "@/platform/native";
import { refreshed } from "@/stores/copyRefresh";
import { useExtraMonth } from "@/stores/marketing";
import { useExperimentBucket } from "@/stores/experiments";
import { useCountryCode, useCurrentUser } from "@/stores/user";
import { billingMoney, planRate } from "@/views/billing/data";
import { nitroPlanTier } from "@/views/billing/planNames";
import type { BoostPlan } from "@/views/guildSpace/boosts/checkoutData";
import { discountedAmount, trialEnd, trialPrice, yearlyDiscounts, type NitroOffer } from "@/views/nitroSubscription/offers";
import { CreditBanner, useNitroCredit } from "@/views/nitroSubscription/credit";
import { useReferrer } from "@/views/nitroSubscription/referrer";
import { displayName, userAvatarURL } from "@/utils";
import { onReverseTrial } from "@/views/settings/nitroCreditAccess";
import { isSquadPlan } from "@/views/nitroSubscription/model";
import { planMonths } from "@/views/nitroSubscription/planMonths";
import { basicSKU, classicSKU, nitroSKU, tierNames, type NitroBilling, type NitroSKU } from "./checkout";

const cancelArticle = "https://support.discord.com/hc/articles/115000435108#h_01GFV3PNMEJEF92W0XX69MEE2W";
const nitroMonthly = "511651880837840896", basicYearly = "1024422698568122368";
export const classicYearly = "511651876987469824";
const purchaseLabels: Readonly<Record<string, readonly [buy: MessageKey, change: MessageKey]>> = {
  "978380692553465866": ["/G3aKw", "0ggVqN"], "1024422698568122368": ["2eQpsL", "jm+ZQw"], "511651880837840896": ["LQVQIq", "5l1MuV"], "511651885459963904": ["0nfg1x", "G0mISV"],
  "511651871736201216": ["gueLg5", "uph4Jx"], "511651876987469824": ["MhH/vW", "D/l7Yt"],
};
export function purchaseLabel(plan: BoostPlan, change: boolean): string {
  if (isSquadPlan(plan.id)) return t("LwdrNi", { premiumGroupProductName: t("aFBQ3d") });
  const labels = purchaseLabels[plan.id];
  return labels ? t(labels[change ? 1 : 0]) : t("BCD4fT", { intervalCount: plan.interval_count });
}

export const currentPlan = (billing: NitroBilling) => billing.active?.items.find((item) => nitroPlanTier([item]) !== undefined)?.plan_id;
export function planBlocked(billing: NitroBilling, planId: string): boolean {
  const current = currentPlan(billing);
  return current === planId && billing.active?.status === 1 || planId === nitroMonthly && (current === basicYearly || current === classicYearly);
}
export function selectablePlan(billing: NitroBilling, plans: readonly BoostPlan[], offer: NitroOffer): string {
  const open = plans.filter((plan) => !planBlocked(billing, plan.id));
  const discounted = open.find((plan) => offer.discount?.discount.plan_ids.includes(plan.id));
  const current = currentPlan(billing);
  return (discounted ?? open.find((plan) => plan.id === current) ?? open.find((plan) => plan.interval === 1 && plan.interval_count === 1) ?? open[0])?.id ?? "";
}

export interface PlanPrice { amount: number; currency: string }
export function priceOf(billing: NitroBilling, plan: BoostPlan): PlanPrice {
  const source = billing.active?.payment_source_id ?? billing.sources.find((row) => row.default && !row.invalid)?.id;
  const prices = plan.prices?.["0"], currency = billing.active?.currency;
  const options = [...(source && prices?.payment_source_prices[source] || []), ...(prices?.country_prices.prices ?? [])];
  return options.find((price) => !currency || price.currency === currency) ?? { amount: plan.price, currency: plan.currency };
}

function savings(billing: NitroBilling, plans: readonly BoostPlan[], plan: BoostPlan): number | undefined {
  const months = planMonths(plan.id) ?? 1, monthly = plans.find((row) => row.interval === 1 && row.interval_count === 1);
  if (months <= 1 || !monthly) return;
  const base = priceOf(billing, monthly), price = priceOf(billing, plan);
  return base.amount && base.currency === price.currency ? Math.floor(100 * (1 - price.amount / (base.amount * months))) : undefined;
}

export function switchText(current: BoostPlan, sku: NitroSKU): string {
  const from = nitroPlanTier([{ plan_id: current.id }]);
  if (sku === basicSKU && from !== 3) return t(from === 1 ? "q6mxDS" : "seZVS0");
  if (sku === nitroSKU && from !== 2) return t("eB0/w9");
  if (sku === classicSKU && from !== 1) return t(from === 3 ? "7+u2zg" : "NG2qcc");
  if (current.interval === 2) return t("BYa62u");
  return sku === nitroSKU ? t("RqUv86", { numFreeGuildSubscriptions: 2 }) : t("CDa6Dq");
}

function periodName(plan: BoostPlan): string {
  return plan.interval === 2 ? t("M2mY1J") : plan.interval_count > 1 ? t("AcRCMp", { intervalCount: plan.interval_count }) : t("8gVLB3");
}
const percent = (share: number) => new Intl.NumberFormat(getLocale(), { style: "percent" }).format(share / 100);

interface PlanRadioProps {
  billing: NitroBilling; plans: readonly BoostPlan[]; sku: NitroSKU; value: string; offer: NitroOffer; trial?: TrialOffer; disabled: boolean;
  note?: ReactNode;
  onChange(id: string): void;
}
interface PlanRow { price: string; oldPrice?: string; note?: ReactNode; badge?: string }

function discountRow(plan: BoostPlan, price: PlanPrice, discount: NonNullable<NitroOffer["discount"]>, saved?: number): PlanRow {
  const regular = billingMoney(price.amount, price.currency), applies = discount.discount.plan_ids.includes(plan.id);
  const now = applies ? t("hXcaLT", { price: billingMoney(discountedAmount(discount, price.amount), price.currency) }) : regular;
  const off = percent(Number(discount.discount.amount));
  if (yearlyDiscounts.has(discount.discount_id)) {
    return applies && plan.interval === 2 ? { price: now, oldPrice: regular, note: t("VZ8Tvh", { regularPrice: regular }), badge: t("nsG1jw", { savingsText: off }) } : { price: regular };
  }
  const badge = applies ? t("MSB4E4", { amountOrPercentOffText: off }) : undefined;
  if (plan.interval === 2) return { price: regular, note: saved === undefined ? undefined : t("ODKoJd", { percent: saved }), badge };
  return { price: now, badge, note: applies ? tx("JsSin7", { priceRate: planRate(plan, regular), intervalCount: discount.discount.user_usage_limit_interval_count }) : undefined };
}

function planRow({ billing, plans, offer, trial }: PlanRadioProps, plan: BoostPlan): PlanRow {
  const price = priceOf(billing, plan), regular = billingMoney(price.amount, price.currency), saved = savings(billing, plans, plan);
  if (plan.id === currentPlan(billing)) return { price: regular, note: t(refreshed("ymSxhy", "6LdapR")) };
  const saving = saved ? t("IAybsG", { discount: percent(saved) }) : undefined;
  if (trial) return { price: t("hXcaLT", { price: trialPrice() }), note: t(plan.interval === 2 ? "ECT4A5" : "v9QeON", { price: regular }), badge: saving };
  if (offer.discount) return discountRow(plan, price, offer.discount, saved);
  const monthly = plans.find((row) => row.interval === 1 && row.interval_count === 1);
  if (plan.interval !== 2 || !saved || !monthly) return { price: regular, badge: saving };
  const off = priceOf(billing, monthly).amount * 12 - price.amount;
  return { price: regular, note: t("uVgNlo", { price: billingMoney(Math.round(price.amount / 12), price.currency) }),
    badge: t("zYz/ME", { amount: billingMoney(off, price.currency, undefined, true) }) };
}

export function PlanRadio(props: PlanRadioProps) {
  const { billing, plans, sku, value, disabled, note, onChange } = props;
  const extraMonth = useExtraMonth();
  const options = plans.map((plan) => {
    const row = planRow(props, plan), { price, oldPrice, note: detail } = row;
    const badge = !extraMonth ? row.badge : plan.id === nitroMonthly ? t("iQTfWx") : undefined;
    return { value: plan.id, disabled: planBlocked(billing, plan.id), label: <span className="nitroPlanOption">
      <span className="nitroPlanName">{periodName(plan)}{badge && <Text tag="span" variant="body-xs/semibold" color="none" className="nitroPlanBadge">{badge}</Text>}</span>
      <span className="nitroPlanPrice"><span>{oldPrice && <s>{oldPrice}</s>} {price}</span>
        {detail && <Text tag="span" variant="body-sm/medium" color="text-subtle">{detail}</Text>}</span>
    </span> };
  });
  return <div>
    <Text tag="h2" variant="nitro-sm" color="text-strong">{t(tierNames[sku])}</Text>
    {note && <Text variant="body-sm/medium" color="text-muted" className="nitroPlanNote">{note}</Text>}
    <RadioGroup className="nitroPlanRadio" aria-label={t("vLz3Zs")} value={value} disabled={disabled} options={options} onChange={onChange} />
  </div>;
}

function SharedTrial() {
  const referrer = useReferrer();
  if (!referrer) return null;
  return <div className="nitroSharedTrial"><Avatar size={32} src={userAvatarURL(referrer, false, 64)} aria-hidden />
    <Text variant="body-xs/semibold">{t("oxhCOl", { userName: displayName(referrer) })}</Text></div>;
}

export function NitroPlanSelect(props: PlanRadioProps) {
  const { billing, plans, sku, value, offer, trial } = props;
  const credit = useNitroCredit(true), user = useCurrentUser(), freeWeek = onReverseTrial(user);
  const country = useCountryCode();
  const recurring = useExperimentBucket("2026-07-cobalt") === 1;
  const current = billing.plans.find((plan) => plan.id === currentPlan(billing)), plan = plans.find((row) => row.id === value);
  const price = plan && priceOf(billing, plan), hasOffer = !!trial || !!offer.discount;
  const amount = price && billingMoney(price.amount, price.currency);
  const trialNote = trial && (!credit || freeWeek) ? tx(trial.referrer_id ? "nG95hA" : "s4E7kb", { endDate: trialEnd(trial), trialEnd: trialEnd(trial) }) : undefined;
  return <div className="nitroPlanSelect">
    {credit && <CreditBanner credit={credit} trial={trial} freeWeek={freeWeek} />}
    {sku === nitroSKU && trial?.referrer_id ? <SharedTrial /> : current && !credit && <Text variant="body-md/medium">{switchText(current, sku)}</Text>}
    <PlanRadio {...props} note={trialNote} />
    {!hasOffer && plan && <div className="nitroPlanTotal"><span>{t("txajQG")}</span><span>
      {plan.interval === 2 ? tx("3U719t", { price: amount }) : plan.interval_count > 1 ? tx("CNAGg4", { price: amount, intervalCount: plan.interval_count }) : tx("NkR7BU", { price: amount })}</span></div>}
    {country === "HR" && price?.currency.toLowerCase() === "eur" && <Text variant="body-sm/normal">
      {t("9hnZoK", { kunaPriceWithCurrency: billingMoney(Math.round(price.amount * 7.5345), "hrk") })}</Text>}
    {hasOffer && <Text variant="body-xs/normal">{tx("BHtnqA", { link: cancelArticle, $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> })}</Text>}
    {!hasOffer && <Text variant={recurring ? "body-xs/medium" : "body-sm/normal"} color={recurring ? "text-muted" : "text-subtle"}>{recurring ? t("jHqrJW") : tx("Om31w8", {
      $link: (children, key) => <Anchor key={key} href="https://support.discord.com/hc/articles/4407269525911">{children}</Anchor> })}</Text>}
  </div>;
}

export function NitroTierSelect({ billing, onSelect }: { billing: NitroBilling; onSelect(sku: NitroSKU): void }) {
  return <div className="nitroTierSelect">{([basicSKU, nitroSKU] as const).map((sku) => {
    const plan = billing.plans.find((row) => row.sku_id === sku && row.interval === 1 && row.interval_count === 1);
    const price = plan && priceOf(billing, plan), blocked = !billing.plans.some((row) => row.sku_id === sku && !planBlocked(billing, row.id));
    return <section key={sku} data-tier={sku === basicSKU ? "basic" : "nitro"}>
      <Heading variant="heading-lg/semibold" color="text-strong"><NitroWheelIcon size="md" aria-hidden />{t(tierNames[sku])}</Heading>
      {plan && price && <Text variant="body-md/normal">{planRate(plan, billingMoney(price.amount, price.currency))}</Text>}
      <Button fullWidth disabled={blocked} onClick={() => onSelect(sku)}>{t("3PatSz")}</Button>
    </section>;
  })}</div>;
}
