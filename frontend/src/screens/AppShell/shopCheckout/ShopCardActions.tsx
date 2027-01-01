import type { ReactNode } from "react";
import { Button } from "@/components/common";
import { t, tx } from "@/i18n";
import { NitroWheelIcon, OrbsIcon } from "@/icons";
import { canApplyShopProduct, Kind, type ShopProduct } from "@/stores/actions/shop";
import { shopOwnership, type Currency } from "@/stores/shopOffers";
import { useCurrentUser } from "@/stores/user";
import { billingMoney, billingSessionId } from "@/views/billing/data";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { openSettings } from "@/views/settings";
import { isOrbPrice, useShopPrices } from "../ShopPrice";
import { GiftButton } from "./GiftButton";
import { usePurchase } from "./usePurchase";

interface CardActionProps {
  product: ShopProduct; label: string; owned?: Set<string>; prefer?: Currency; offer?: string; expired: boolean; active: boolean;
  details(): void; onOwnershipChange(): void;
}

type Action = { text: string; content?: ReactNode; run(): void; icon?: typeof NitroWheelIcon };

function useCardAction({ product, owned, prefer, offer, expired, details, onOwnershipChange }: CardActionProps) {
  const { user, prices, enoughOrbs } = useShopPrices(product, prefer);
  const purchase = usePurchase(product, onOwnershipChange);
  const ownership = shopOwnership(product, owned);
  const premium = product.premium_type != null, [first] = prices;
  const choose = (): Action => {
    if (premium && user?.premium_type !== 2) return { text: t("sEAnVH"), run: () => openNitroPurchase(), icon: NitroWheelIcon };
    if (!owned || expired || product.type === Kind.external || ownership === "partial") return { text: t("FdGl5A"), run: details };
    if (ownership === "owned") return canApplyShopProduct(product) ? { text: t("MAS7uK"), run: () => void purchase.act("apply") }
      : { text: t("2p2aYz"), run: () => openSettings("profiles") };
    if (premium) return { text: t("zp6caO"), run: () => void purchase.act("claim") };
    if (!first) return { text: t("FdGl5A"), run: details };
    if (!isOrbPrice(first)) return { text: offer ?? t("cNSL/j", { price: billingMoney(first.amount, first.currency) }), run: () => purchase.open("fiat") };
    if (enoughOrbs) return { text: t("yi41qQ", { orbPrice: first.amount }), run: () => purchase.open("orbs"),
      content: tx("JC15qj", { orbPrice: first.amount, orbIconHook: (_children, key) => <OrbsIcon key={key} size="xs" /> }) };
    return { text: t(prices.length > 1 ? "GpnHfH" : "FdGl5A"), run: details };
  };
  const giftable = !expired && !premium && product.type !== Kind.external && prefer !== "orbs" && prices.some((price) => !isOrbPrice(price) && price.amount > 0);
  return { action: choose(), purchase, giftable };
}

function Actions(props: CardActionProps) {
  const { action, purchase, giftable } = useCardAction(props);
  return <div className="shopCardActions">
    <div>
      <Button fullWidth variant={action.icon ? "expressive" : "brand"} icon={action.icon} submitting={purchase.busy} aria-label={t("5UYoSr", { ctaLabel: action.text, productLabel: props.label })}
        onClick={action.run}>{action.content ?? action.text}</Button>
      {giftable && <GiftButton productLabel={props.label} animate={props.active} onClick={() => purchase.open("gift")} />}
    </div>
    {purchase.ui}
  </div>;
}

export function ShopCardActions(props: CardActionProps) {
  const account = useCurrentUser()?.id;
  return <Actions key={`${account}:${billingSessionId()}:${props.product.sku_id}`} {...props} />;
}
