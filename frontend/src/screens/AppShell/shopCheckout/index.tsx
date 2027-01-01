import { useEffect, useState } from "react";
import { Button, Spinner, Tooltip } from "@/components/common";
import { t, tx } from "@/i18n";
import { GiftIcon, NitroWheelIcon, OrbsIcon } from "@/icons";
import { shopOwnership } from "@/stores/shopOffers";
import { useOrbBalance } from "@/stores/orbs";
import { useCurrentUser } from "@/stores";
import { canApplyShopProduct, fetchOwnedCollectibles, type ShopProduct } from "@/stores/actions/shop";
import { billingError, billingMoney, billingSessionId } from "@/views/billing/data";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { openSettings } from "@/views/settings";
import { GiftButton } from "./GiftButton";
import { usePurchase } from "./usePurchase";
import "@/views/gameProfile/commerce/commerce.css";

interface PurchaseProps {
  product: ShopProduct; owned?: Set<string>; disabled?: boolean; onOwnershipChange?: () => void; offer?: string;
  card?: { details: () => void; giftRecipientId?: string };
}

function ChooseCurrency({ amount, fiat, redeem }: { amount: number; fiat?: React.ReactNode; redeem: () => void }) {
  const { balance } = useOrbBalance();
  if (fiat && (balance == null || balance < amount)) return fiat;
  return <Button fullWidth onClick={redeem}>{tx("JC15qj", { orbPrice: amount, orbIconHook: () => <OrbsIcon size="xs" /> })}</Button>;
}

function RedeemButton({ amount, secondary, disabled, busy, redeem }: { amount: number; secondary: boolean; disabled: boolean; busy: boolean; redeem: () => void }) {
  const { balance } = useOrbBalance();
  const blocked = disabled || balance == null || balance < amount;
  const label = t("yi41qQ", { orbPrice: amount }), reason = t(disabled ? "cTdr3x" : "zqh7ZM");
  const button = <Button fullWidth disabled={blocked || busy} variant={secondary ? "secondary" : "brand"} aria-label={blocked ? `${label}, ${reason}` : label}
    onClick={redeem}>{tx("JC15qj", { orbPrice: amount, orbIconHook: () => <OrbsIcon key="orbs" size="sm" /> })}</Button>;
  return blocked ? <Tooltip text={reason} labelChild={false}><div className="shopRedeem">{button}</div></Tooltip> : button;
}

export function ShopPurchaseActions(props: PurchaseProps) {
  const account = useCurrentUser()?.id;
  return <PurchaseActions key={`${account}:${billingSessionId()}:${props.product.sku_id}`} {...props} />;
}
function PurchaseActions({ product, owned, disabled = false, onOwnershipChange, offer, card }: PurchaseProps) {
  const embedded = !!card;
  const user = useCurrentUser();
  const [ownership, setOwnership] = useState<Set<string>>();
  const [failedOwnership, setFailedOwnership] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const { busy, guard, setError, act, open, ui } = usePurchase(product, refresh, card?.giftRecipientId);
  useEffect(() => {
    if (embedded) return;
    let active = true;
    fetchOwnedCollectibles().then((items) => {
      guard(); if (active) { setOwnership(items); setFailedOwnership(false); }
    }).catch((reason) => { if (active) { setFailedOwnership(true); setError(billingError(reason)); } });
    return () => { active = false; };
  }, [guard, setError, attempt, embedded]);
  const ownedState = shopOwnership(product, ownership ?? owned), isOwned = ownedState === "owned";
  const prices = product.prices?.[0]?.country_prices?.prices;
  const discounted = user?.premium_type === 2 ? product.prices?.[4]?.country_prices?.prices : undefined;
  const fiat = discounted?.find((price) => price.currency !== "discord_orb") ?? prices?.find((price) => price.currency !== "discord_orb");
  const orbs = discounted?.find((price) => price.currency === "discord_orb") ?? prices?.find((price) => price.currency === "discord_orb");
  const { balance } = useOrbBalance(!!orbs);
  const orbsFirst = !!orbs && balance != null && balance >= orbs.amount;
  async function refresh() {
    if (!embedded) { const items = await fetchOwnedCollectibles(); guard(); setOwnership(items); }
    onOwnershipChange?.();
  }
  const canBuy = owned && !isOwned && !product.premium_type && !product.bundled_products?.some((part) => owned.has(part.sku_id));
  const buy = fiat && <Button fullWidth variant={orbsFirst && !card ? "secondary" : "brand"} disabled={disabled || busy} onClick={() => open("fiat")}>{offer ?? t("cNSL/j", { price: billingMoney(fiat.amount, fiat.currency) })}</Button>;
  const giftable = !!fiat && fiat.amount > 0 && !product.premium_type;
  const gift = giftable && <GiftButton variant={orbsFirst && !isOwned ? "secondary" : undefined} disabled={disabled || busy} onClick={() => open("gift")} />;
  const buyRow = buy && <div className="shopBuyRow">{buy}{gift}</div>;
  return <div className="shop-purchase-actions">
    {card ? <>
      <Button fullWidth variant="secondary" onClick={card.details}>{t("KLBTgF")}</Button>
      {canBuy && !disabled && (orbs ? <ChooseCurrency amount={orbs.amount} fiat={buy} redeem={() => open("orbs")} /> : buy)}
      {giftable && !disabled && <GiftButton onClick={() => open("gift")} />}
    </> : !ownership && !owned && !failedOwnership ? <Spinner /> : failedOwnership ? <Button onClick={() => { setError(""); setAttempt(attempt + 1); }}>{t("hxmQ/e")}</Button> :
      isOwned ? <div className="shopBuyRow"><Button fullWidth submitting={busy} onClick={() => canApplyShopProduct(product) ? void act("apply") : openSettings("profiles")}>
        {canApplyShopProduct(product) ? t("MAS7uK") : t("2p2aYz")}
      </Button>{gift}</div> : product.premium_type === 2 ? user?.premium_type !== 2 ?
        <Button fullWidth variant="expressive" icon={NitroWheelIcon} disabled={disabled} onClick={() => openNitroPurchase()}>{t("sEAnVH")}</Button> :
        <Button fullWidth submitting={busy} disabled={disabled}
          onClick={() => void act("claim")}>{t("zp6caO")}</Button> : <>
        {ownedState !== "partial" && !orbsFirst && buyRow}
        {ownedState !== "partial" && orbs && <RedeemButton amount={orbs.amount} secondary={!!fiat && !orbsFirst} disabled={disabled} busy={busy} redeem={() => open("orbs")} />}
        {ownedState !== "partial" && orbsFirst && buyRow}
      </>}
    {!card && ownedState === "partial" && giftable && <Button fullWidth icon={GiftIcon} disabled={disabled || busy} onClick={() => open("gift")}>{t("gmnzqM")}</Button>}
    {ui}
  </div>;
}
