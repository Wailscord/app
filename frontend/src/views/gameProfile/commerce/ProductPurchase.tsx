import { useEffect } from "react";
import { Anchor, Button, Spinner, Text, Tooltip } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { ChevronSmallRightIcon, GiftIcon, NitroWheelIcon, OrbsIcon } from "@/icons";
import { getLocale, t, tx } from "@/i18n";
import { navigate } from "@/router";
import { useOrbBalance } from "@/stores/orbs";
import { useCurrentUser } from "@/stores/user";
import { billingMoney } from "@/views/billing/data";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { storefrontPrice, type CommerceSKU, type Storefront } from "./data";
import { useGameEligibility } from "./eligibility";
import { gameOrbOffer, orbGate, type OrbOffer } from "./offers";
import { loadProductPricing, productPricing, useCommerceStore } from "./store";

function OfferBanner({ offer }: { offer: OrbOffer }) {
  const user = useCurrentUser();
  const promotion = offer.promotion;
  const label = promotion?.pdp?.label;
  if (!label || label.includes("{value}")) return null;
  const nitro = promotion.flavor === "nitro";
  const upsell = nitro && !offer.earned && user && user.premium_type !== 2;
  const content = <>{nitro && <NitroWheelIcon size="sm" />}<span>{label}</span>{upsell && <ChevronSmallRightIcon size="xs" />}</>;
  const className = `gameOfferBanner${nitro ? " isNitro" : ""}`;
  return <Tooltip text={promotion.pdp?.tooltip}>{upsell ?
    <button type="button" className={`${className} wc-focus-ring`} onClick={openNitroPurchase}>{content}</button> :
    <div className={className}>{content}</div>}
  </Tooltip>;
}

interface PurchaseProps {
  storefront: Storefront; sku: CommerceSKU; owned: boolean; available: boolean;
  onClose(): void; onCheckout(gift: boolean): void; onOrbs(): void;
}
export function ProductPurchase({ storefront, sku, owned, available, onClose, onCheckout, onOrbs }: PurchaseProps) {
  useCommerceStore((state) => state.v);
  useEffect(() => { void loadProductPricing(storefront, sku.id); }, [storefront, sku.id]);
  const pricing = productPricing(storefront, sku.id);
  const price = storefrontPrice(pricing, sku);
  const offer = gameOrbOffer(storefront, sku, pricing);
  useDeadline(offer?.expires ?? Infinity);
  const { balance } = useOrbBalance(offer?.earned === true);
  const gate = orbGate(offer, balance);
  const eligibility = useGameEligibility(sku.application_id, sku.id, available && !owned && !sku.external_purchase_url ? "details" : undefined);
  const giftOnly = owned || eligibility === "ineligible";
  const checking = !eligibility || eligibility === "checking";
  const amount = price && billingMoney(price.amount, price.currency);
  const orbPrice = offer && <span className={`gameOrbPrice${gate === "redeem" ? "" : " muted"}`}>
    <OrbsIcon size="xs" />{offer.amount.toLocaleString(getLocale())}
  </span>;
  const orbAction = offer && (gate === "earn" ?
    <Button fullWidth variant="secondary" icon={OrbsIcon} onClick={() => { onClose(); navigate("/quest-home"); }}>{t("H57f41")}</Button> :
    <Button fullWidth variant={gate === "redeem" ? "brand" : "secondary"} disabled={checking || gate !== "redeem"} onClick={onOrbs}>
      {tx("lOtBOI", { orbPrice: offer.amount, orbIconHook: (_children, key) => <OrbsIcon key={key} size="sm" /> })}
    </Button>);
  return <>
    {(price || offer || !available) && <div className="gameProductPrices">
      <Text variant="body-sm/medium" color="text-subtle">{t("V91tvy")}</Text>
      <div>{gate === "redeem" && orbPrice}{amount && <strong>{amount}</strong>}{gate !== "redeem" && orbPrice}</div>
    </div>}
    {offer && <OfferBanner offer={offer} />}
    {!available ? <>
      <p role="status">{t("35vxnc")}</p>
      <Button fullWidth variant="secondary" disabled>{t("RWouSQ")}</Button>
    </> : sku.external_purchase_url ? <Anchor href={sku.external_purchase_url}>{t("boqtTA")}</Anchor> : giftOnly ? <>
      <p role="status">{t("IqlPbQ")}</p>
      <Button fullWidth variant="secondary" icon={GiftIcon} onClick={() => onCheckout(true)}>{t("QAZA5f")}</Button>
    </> : <>
      {checking && <Spinner />}
      {(eligibility === "error" || eligibility === "timeout") && <p role="status">Discord could not check this item's eligibility. You can continue to checkout.</p>}
      {gate === "redeem" && orbAction}
      <div className="gameProductBuy">
        <Button fullWidth variant={gate === "redeem" ? "secondary" : "brand"} disabled={checking} onClick={() => onCheckout(false)}>{price?.amount === 0 ? t("Oxqca4") : amount ? t("Xp5WTn", { price: amount }) : t("boqtTA")}</Button>
        <Button variant="secondary" aria-label={t("JCFN/y")} icon={GiftIcon} onClick={() => onCheckout(true)} />
      </div>
      {gate !== "redeem" && orbAction}
    </>}
  </>;
}
