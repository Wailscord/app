import { useCallback, useState } from "react";
import { Avatar, Button, RadioGroup, Spinner, Text, TextBadge, Tooltip } from "@/components/common";
import { t, tx, type MessageKey } from "@/i18n";
import { BoostGemIcon, CheckmarkLargeIcon, FriendsIcon, NitroWheelIcon, PencilIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { api } from "@/stores/actions/messages";
import { useExperimentBucket } from "@/stores/experiments";
import { useCurrentUser } from "@/stores/user";
import { userAvatarURL } from "@/utils/cdn";
import type { BoostPlan } from "@/views/guildSpace/boosts/checkoutData";
import { openNitroPlan } from "@/views/nitroOrbs";
import { planItem, type NitroSubscription } from "@/views/nitroSubscription/model";
import { basicSKU, discountedAmount, nitroSKU, offerAction, trialLength, trialTry, useNitroOffer, type NitroOffer } from "@/views/nitroSubscription/offers";
import { useNitroCredit } from "@/views/nitroSubscription/credit";
import { billingMoney } from "@/views/billing/data";
import { cardPlans, listPrice, planChoices, priceText, samePlanTier, squadAvailable, squadPlan, type CardSKU, type PlanChoice } from "./nitroPlanPrices";
import { plans as planFeatures, type NitroPlan } from "./NitroCatalog";
import { useShopRequest } from "./useShopRequest";
import "./nitroPlans.css";

const wumpus = "https://cdn.discordapp.com/assets/content/3aa94cb4beecb43100d482e94a5a707f188e2e2315d9b15865689b51409c4d56.png";
const squadPerks = [[FriendsIcon, "eP3Ar7"], [NitroWheelIcon, "woz1Kg"], [BoostGemIcon, "QnbVrt"], [PencilIcon, "409DEa"]] as const;
const squadSeats = 6;

export function useOwnSubscription(plan: NitroPlan) {
  const account = useCurrentUser()?.id;
  const load = useCallback(async (signal: AbortSignal) => (await api<NitroSubscription[]>("GET", "/users/@me/billing/subscriptions", undefined, undefined, undefined, signal))
    .find((row) => row.type === 1 && row.user_id === account && row.status !== 4), [account]);
  const { data, loading } = useShopRequest(plan ? load : null);
  return { subscription: data, loading: !!plan && loading };
}

function ChoiceLabel({ choice, selected }: { choice: PlanChoice; selected: boolean }) {
  return <span className="planCardChoice" data-highlighted={selected && choice.highlighted || undefined}>
    {selected && choice.badge && <span className="planCardBadge"><TextBadge>{choice.badge}</TextBadge></span>}
    <span><Text tag="span" variant="body-md/semibold" color="text-strong">{choice.name}</Text>
      {choice.note && <Text tag="span" variant="body-sm/medium" color="text-subtle">{choice.note}</Text>}</span>
    <span><Text tag="span" variant="heading-lg/semibold" color="text-strong">{choice.price}</Text>
      {choice.oldPrice && <Text tag="s" variant="body-sm/medium" color="text-subtle">{choice.oldPrice}</Text>}</span>
  </span>;
}

interface Action { label: string; disabled?: boolean; hint?: MessageKey }
function cardAction(sku: CardSKU, plan: NitroPlan, offer: NitroOffer, subscribed: boolean): Action {
  if (subscribed) return { label: t("ymSxhy"), disabled: true, hint: "jXaaRk" };
  if (plan === "basic" || plan === "classic") return sku === nitroSKU ? { label: t("IJI7yk") } : { label: t("2pG5Ga"), disabled: true, hint: "jXaaRk" };
  return { label: offerAction(offer, sku) ?? t("2pG5Ga") };
}

interface CardProps { sku: CardSKU; plan: NitroPlan; offer: NitroOffer; listings?: readonly BoostPlan[]; subscription?: NitroSubscription }

function OfferPrice({ sku, offer: { trial, discount }, listings }: Pick<CardProps, "sku" | "offer" | "listings">) {
  const { month } = cardPlans[sku], regular = listPrice(listings, month), regularPrice = priceText(regular);
  if (!regular || !regularPrice) return null;
  const free = trial?.subscription_trial.sku_id === sku ? trial.subscription_trial : undefined;
  const covered = discount?.discount.plan_ids.includes(month) && discount;
  if (!free && !covered) return null;
  return <Text variant="heading-md/medium" color="text-strong">{free
    ? t("9vyovu", { planName: t(sku === nitroSKU ? "lG6a5x" : "t9uG/o"), duration: trialLength(free), price: `${regularPrice}/${t("FPybU7")}` })
    : covered && tx("sJTwHQ", { numMonths: covered.discount.user_usage_limit_interval_count ?? 1, regularPrice,
      discountedPrice: billingMoney(discountedAmount(covered, regular.amount), regular.currency) })}</Text>;
}

function PlanCard({ sku, plan, offer, listings, subscription }: CardProps) {
  const nitro = sku === nitroSKU, current = subscription && planItem(subscription)?.plan_id;
  const { choices, initial } = planChoices(listings, sku, offer, current);
  const [picked, pick] = useState<string>();
  const selected = choices.some(({ id, disabled }) => id === picked && !disabled) ? picked : initial;
  const reduced = choices.some(({ id, oldPrice }) => id === selected && oldPrice);
  const { label, disabled, hint } = cardAction(sku, plan, offer.discount && !reduced ? {} : offer, samePlanTier(sku, current));
  const trial = nitro && offer.trial?.subscription_trial.sku_id === sku ? offer.trial.subscription_trial : undefined;
  const button = <Button fullWidth icon={NitroWheelIcon} variant={nitro && selected ? "expressive" : "secondary"} disabled={disabled || !selected}
    onClick={() => { if (selected) openNitroPlan(sku, selected); }}>{label}</Button>;
  return <article className="planCard" data-plan={nitro ? "nitro" : "basic"}>
    {nitro && <img className="planCardWumpus" alt="" src={proxied(wumpus)} />}
    <Text tag="h3" variant="nitro-md" color="text-strong">{t(nitro ? "lG6a5x" : "t9uG/o")}</Text>
    {!subscription && <OfferPrice sku={sku} offer={offer} listings={listings} />}
    <div className="planCardPerks">
      {nitro && <Text variant="body-sm/semibold">{t("AozD3Q")}</Text>}
      <ul>{planFeatures[nitro ? 1 : 0].features.map((key) => <li key={key}><CheckmarkLargeIcon size="sm" />{t(key)}</li>)}</ul>
    </div>
    <div className="planCardDivider">{trial && <Text variant="body-md/semibold" color="text-strong">{trialTry(trial)}</Text>}</div>
    <div className="planCardFooter">
      <RadioGroup aria-label={t("vLz3Zs")} value={selected ?? null} onChange={pick}
        options={choices.map((choice) => ({ value: choice.id, disabled: choice.disabled, label: <ChoiceLabel choice={choice} selected={choice.id === selected} /> }))} />
      {hint ? <Tooltip text={t(hint)}><div>{button}</div></Tooltip> : button}
    </div>
  </article>;
}

function SquadCard({ listings }: { listings?: readonly BoostPlan[] }) {
  const user = useCurrentUser(), price = priceText(listPrice(listings, squadPlan));
  return <article className="planCard" data-plan="squad">
    <header><Text tag="h3" variant="nitro-md" color="text-strong">{t("eSKiXk")}</Text>
      {user && <span className="planCardSeats" aria-hidden><Avatar size={32} src={userAvatarURL(user, false, 64)} />
        <Text tag="span" variant="body-xs/semibold">+{squadSeats - 1}</Text></span>}</header>
    <div className="planCardPerks">
      <Text variant="body-sm/semibold">{t("ItfIa5")}</Text>
      <ul>{squadPerks.map(([Icon, key]) => <li key={key}><Icon size="sm" />{t(key, { totalSeats: squadSeats })}</li>)}</ul>
    </div>
    <div className="planCardDivider" />
    <div className="planCardFooter">
      <div className="planCardMonthly"><Text variant="body-md/semibold" color="text-strong">{t("SvSwga")}</Text>
        {price ? <Text tag="span" variant="heading-lg/semibold" color="text-strong">{price}</Text> : <Spinner type="pulsingEllipsis" />}</div>
      <Button fullWidth icon={NitroWheelIcon} variant="secondary" disabled={!price} onClick={() => openNitroPlan(nitroSKU, squadPlan)}>{t("2pG5Ga")}</Button>
    </div>
  </article>;
}

export function NitroPlanCards({ plan, listings }: { plan: NitroPlan; listings?: readonly BoostPlan[] }) {
  const offer = useNitroOffer(), credit = useNitroCredit();
  const { subscription, loading } = useOwnSubscription(plan);
  const squad = useExperimentBucket("2025-12-katsudon") === 1 && !loading && !credit && squadAvailable(subscription);
  return <div className="planCards" data-squad={squad || undefined}>
    {[basicSKU, nitroSKU].map((sku) => <PlanCard key={sku} sku={sku === nitroSKU ? nitroSKU : basicSKU} plan={plan} offer={offer} listings={listings} subscription={subscription} />)}
    {squad && <SquadCard listings={listings} />}
  </div>;
}
