import type { ReactNode } from "react";
import { Anchor, Button, Heading, Modal, Text, Tooltip } from "@/components/common";
import { Stepper } from "@/components/common/Stepper";
import { BoostGemIcon, ChevronSmallRightIcon, CircleErrorIcon, EmojiSlightlySmilingFaceIcon, NitroWheelIcon, ReactionIcon, ScreenArrowIcon, ScreenStreamIcon, UploadIcon } from "@/icons";
import type { CurrentUser } from "@/discord/types";
import { getLocale, t, tx } from "@/i18n";
import { proxied } from "@/platform/native";
import { useExperimentBucket } from "@/stores/experiments";
import { useCountryCode, useCurrentUser } from "@/stores/user";
import { billingMoney, planRate } from "@/views/billing/data";
import { nitroPlanTier, prepaidSource } from "@/views/billing/planNames";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { useNitroOffer } from "@/views/nitroSubscription/offers";
import { openSettings } from "@/views/settings/store";
import { checkoutPlan, type BoostBillingContext, type BoostPlan } from "./checkoutData";
import { itemsPrice } from "./itemsPrice";
import { ownedBoostSubscription, type BoostSubscription } from "./policy";
import { availableBoostSlots } from "./model";
import { boostSlotCanceled } from "./manageData";

const nitroMonthly = "511651880837840896", nitroSKU = "521847234246082599";
const percent = (value: number) => new Intl.NumberFormat(getLocale(), { style: "percent" }).format(value);

function eachPrice(plan: BoostPlan, price: string) {
  if (plan.interval === 2) return t("8M04YJ", { price });
  return t(plan.interval_count > 1 ? "xJvAFU" : "VStWCR", { price });
}

export interface PlanChoice { plan: BoostPlan; amount: number; currency: string; prepaid: boolean; discounted: boolean; active: BoostSubscription | null }
export function boostPlanChoice(billing: BoostBillingContext, account: string, premiumType: number | null | undefined): PlanChoice {
  const active = ownedBoostSubscription(billing.subscriptions, account);
  const plan = checkoutPlan(billing, active);
  const source = billing.paymentSources.find((item) => item.id === active?.payment_source_id) ?? billing.paymentSources.find((item) => item.default);
  const member = premiumType === 1 || premiumType === 2;
  const currency = active?.currency ?? plan.prices?.["0"]?.country_prices.prices[0]?.currency ?? plan.currency;
  const nitro = member ? [{ plan_id: nitroMonthly, quantity: 0 }] : [];
  const { amount } = itemsPrice([...nitro, { plan_id: plan.id, quantity: 1 }], billing.plans, currency, source?.id);
  const tier = active && nitroPlanTier(active.items);
  return { plan, amount, currency, active, prepaid: prepaidSource(source?.type), discounted: member && (tier === 1 || tier === 2) };
}

const onReverseTrial = (user: CurrentUser | undefined) => (user?.premium_state as { premium_source?: number } | undefined)?.premium_source === 3;

function DiscountCallout({ choice, onNitro }: { choice: PlanChoice; onNitro(): void }) {
  const trial = useNitroOffer().trial?.subscription_trial.sku_id === nitroSKU;
  const lent = onReverseTrial(useCurrentUser()) && choice.active;
  const tier = choice.active && nitroPlanTier(choice.active.items);
  const values = { planName: t(tier === 1 ? "FSOz78" : "lG6a5x"), discountPercentage: percent(0.3), freeSubscriptionCount: 2,
    $b: (children: ReactNode, key: string) => <b key={key}>{children}</b>, $link: (children: ReactNode, key: string) => <button key={key} type="button" className="guildBoostLearn" onClick={onNitro}>{children}</button> };
  return <div className="boostPlanCallout"><NitroWheelIcon size="sm" aria-hidden />
    <Text variant="body-sm/medium" color="text-subtle">{tx(lent ? "f5VHKm" : choice.discounted ? "hf6YOY" : trial ? "ba1L74" : "fkffDT", values)}</Text></div>;
}

export function BoostPlanSelect({ billing, choice, quantity, onQuantity, disabled, onClose }: {
  billing: BoostBillingContext; choice: PlanChoice; quantity: number; onQuantity(value: number): void; disabled: boolean; onClose(): void;
}) {
  const country = useCountryCode();
  const recurring = useExperimentBucket("2026-07-cobalt") === 1;
  const { plan, amount, currency, prepaid, active } = choice;
  const lent = active && onReverseTrial(useCurrentUser());
  const free = availableBoostSlots(billing.slots);
  const canceled = free.filter((slot) => boostSlotCanceled(slot, active ?? undefined)).length;
  const subtotal = billingMoney(amount * quantity, currency);
  const label = t(!prepaid ? "K9Bmze" : plan.interval === 2 ? "YDpAzZ" : plan.interval_count === 1 ? "6ZR3By" : "K9Bmze");
  return <div className="boostPlanSelect">
    <div className="boostPlanSteps"><Text tag="span" variant="body-md/medium">{t("r+SebU")}</Text><ChevronSmallRightIcon size="xs" color="var(--text-muted)" aria-hidden />
      <Text tag="span" variant="body-md/medium" color="text-muted">{t(billing.paymentSources.length ? "QBnNHq" : "CpOiEO")}</Text></div>
    <Text variant="body-md/medium" color="text-subtle">{lent ? tx("IeaYqg", { endDate: new Date(active.current_period_end) }) : t("jNY1FO")}</Text>
    {free.length > 0 && <div className="boostPlanCallout"><BoostGemIcon size="sm" color="var(--guild-boosting-pink)" aria-hidden />
      <Text variant="body-sm/medium">{t("F8xlhr", { slotCount: free.length })}</Text>
      {canceled > 0 && active && <Tooltip text={t("SFpsCH", { canceledCount: canceled, date: new Date(active.current_period_end) })}>
        <span tabIndex={0} role="img"><CircleErrorIcon width={20} height={20} color="var(--icon-feedback-warning)" /></span></Tooltip>}</div>}
    <div className="boostPlanRow"><div><Stepper aria-label={label} value={quantity} min={1} max={30} disabled={disabled} onChange={onQuantity} />
      <Text variant="body-md/medium">{label}</Text></div>
      <Text variant="body-md/medium" color="text-muted">{prepaid ? billingMoney(amount, currency) : eachPrice(plan, billingMoney(amount, currency))}</Text></div>
    <DiscountCallout choice={choice} onNitro={() => { onClose(); openSettings("nitro"); }} />
    <div className="boostPlanRow"><Heading variant="heading-lg/semibold">{t("RtA7nR")}</Heading>
      <Text variant="body-lg/semibold">{prepaid ? subtotal : planRate(plan, subtotal)}</Text></div>
    {country === "HR" && currency.toLowerCase() === "eur" && <Text variant="body-sm/normal" color="text-muted">
      {t("9hnZoK", { kunaPriceWithCurrency: billingMoney(Math.round(7.5345 * amount * quantity), "hrk") })}</Text>}
    <Text variant="body-xs/normal" color="text-muted">{recurring ? t("+nPHMl") : tx("Om31w8", { documentationLink: "https://support.discord.com/hc/articles/4407269525911",
      $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> })}</Text>
  </div>;
}

const upsellArt = "https://cdn.discordapp.com/assets/content/a9ce5551f37c49862694d063777be6e02b9190ff9a205c7c62f5fe9cecb673de.svg";
export function planChoice(...args: Parameters<typeof boostPlanChoice>): PlanChoice | undefined {
  try { return boostPlanChoice(...args); } catch { return undefined; }
}

export function BoostNitroUpsell({ billing, choice, busy, error, onBack, onSkip, onClose }: {
  billing: BoostBillingContext; choice: PlanChoice; busy: boolean; error?: ReactNode; onBack(): void; onSkip(): void; onClose(): void;
}) {
  const refreshed = useExperimentBucket("2026-11-nitro-trials-brand-refresh") === 1;
  const uploads = useExperimentBucket("2026-09-nitro-file-upload-rollout") === 1;
  const premium = useCurrentUser()?.premium_type, trial = useNitroOffer().trial?.subscription_trial.sku_id === nitroSKU;
  const tier = choice.active && nitroPlanTier(choice.active.items);
  const plan = billing.plans.find((item) => item.id === nitroMonthly && item.sku_id === nitroSKU);
  const price = plan && itemsPrice([{ plan_id: plan.id, quantity: 1 }], billing.plans, choice.currency);
  const perks: [Icon: typeof BoostGemIcon, text: string][] = [
    [BoostGemIcon, t("sQBgs2", { numFreeGuildSubscriptions: 2 })], [BoostGemIcon, t("1A6vXi", { percent: percent(0.3) })],
    ...(tier ? [] : [[refreshed ? EmojiSlightlySmilingFaceIcon : ReactionIcon, t("Z9b2x2")]] satisfies [typeof BoostGemIcon, string][]),
    [refreshed ? ScreenStreamIcon : ScreenArrowIcon, t("8dqG5E")],
    [UploadIcon, refreshed || uploads ? t("3MdBF7", { maxFileSize: uploads ? "1GB" : "500MB" }) : t("cBorIy")],
  ];
  const action = trial ? "Gd/XHF" : !refreshed ? "p2moip" : premium === 1 || premium === 3 ? "IJI7yk" : "pj0XBN";
  return <Modal aria-label={t(action)} onClose={onClose} dismissable={!busy} className="boostNitroUpsell" footerInput={<Button variant="secondary" disabled={busy} onClick={onBack}>{t("13/7kX")}</Button>} footer={<>
    <Button variant="secondary" submitting={busy} onClick={onSkip}>{t("SI/adm")}</Button>
    <Button variant={trial ? "success" : "expressive"} icon={trial ? undefined : NitroWheelIcon} disabled={busy} onClick={() => { onClose(); openNitroPurchase(); }}>{t(action)}</Button>
  </>}>
    <img src={proxied(upsellArt)} alt="" />
    <Text variant="body-md/medium">{trial ? t("AoSzEr") : tx("7vePZb", { monthlyPrice: price && billingMoney(price.amount, price.currency) })}</Text>
    <ul>{perks.map(([Icon, text]) => <li key={text}><Icon size="md" color={Icon === BoostGemIcon ? "var(--guild-boosting-pink)" : "var(--icon-strong)"} aria-hidden />
      <Text variant="body-md/medium" color="text-strong">{text}</Text></li>)}</ul>
    {error && <div role="alert" className="boostError">{error}</div>}
  </Modal>;
}
