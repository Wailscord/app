import { Avatar, Button, Text } from "@/components/common";
import { t } from "@/i18n";
import { GiftIcon } from "@/icons";
import { useExperimentBucket } from "@/stores/experiments";
import { displayName, userAvatarURL } from "@/utils";
import { openGiftSelection } from "@/views/billing/gifting/openGiftSelection";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { loadNitroFriends } from "@/views/nitroSubscription/NitroAffinity";
import { NitroButton } from "@/views/nitroSubscription/NitroOffer";
import { useNitroOffer } from "@/views/nitroSubscription/offers";
import { useReferrer } from "@/views/nitroSubscription/referrer";
import { useShopRequest } from "./useShopRequest";

function NitroFriends() {
  const { data } = useShopRequest(loadNitroFriends);
  const [first, second, third] = data ?? [];
  if (!first) return null;
  const username = displayName(first);
  return <div className="nitro-friends">
    <div>{[third, second, first].map((friend) => friend && <Avatar key={friend.id} size={24} src={userAvatarURL(friend, false, 48)} aria-label={displayName(friend)} />)}</div>
    <Text variant="body-sm/medium" color="text-strong">{third ? t("c7ETJH", { username }) :
      second ? t("st8Rh/", { username, otherUsername: displayName(second) }) : t("dpjXPL", { username })}</Text>
  </div>;
}

function PlanTerms({ cheapest }: { cheapest?: string }) {
  const recurring = useExperimentBucket("2026-07-onyx") === 1;
  return <Text variant="body-xs/medium" color="text-muted">{recurring ? t("jHqrJW") : t("kt9wxs", { cheapestMonthlyPrice: cheapest ?? "\u2026" })}</Text>;
}

export function SubscribeButton({ short = false }: { short?: boolean }) {
  const { trial } = useNitroOffer();
  return <NitroButton short={short} sku={trial?.subscription_trial.sku_id} onClick={openNitroPurchase}>{t("2pG5Ga")}</NitroButton>;
}

export function OfferPill() {
  const { trial, discount } = useNitroOffer();
  const label = trial ? t(trial.referrer_id ? "gtNqJQ" : "IBYG5U") : discount && t("iiLbvu", { percent: Number(discount.discount.amount) });
  return label ? <Text tag="span" className="nitro-offerPill" variant="body-sm/semibold" color="none">{label}</Text> : null;
}

export function NitroPitch({ cheapest }: { cheapest?: string }) {
  const { trial, discount } = useNitroOffer(), referrer = useReferrer();
  const offered = !!trial || !!discount;
  return <>
    {referrer ? <div className="nitro-referrer"><Avatar size={32} src={userAvatarURL(referrer, false, 64)} aria-hidden />
      <Text variant="heading-xs/medium" color="text-strong">{t("IqxblS", { username: displayName(referrer) })}</Text></div> : <NitroFriends />}
    <div className="nitro-actions"><SubscribeButton />
      {!offered && <Button variant="secondary" icon={GiftIcon} onClick={openGiftSelection}>{t("Ve9Ge6")}</Button>}</div>
    <PlanTerms cheapest={cheapest} />
  </>;
}
