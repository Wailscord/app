import { useEffect, useState, type ReactNode } from "react";
import { Button, Checkbox, Spinner, Text, Tooltip, cx } from "@/components/common";
import { getLocale, t, tx } from "@/i18n";
import { ClydeIcon, GiftIcon, NitroWheelIcon, OrbsIcon, TagIcon, TicketIcon } from "@/icons";
import { useOrbBalance } from "@/stores/orbs";
import { isApplicationInTestMode } from "@/stores/testMode";
import { storeAssetURL } from "@/utils/cdn";
import { billingMoney } from "@/views/billing/data";
import { WishlistButton } from "@/views/profile/WishlistButton";
import { useEmbedSelection } from "@/views/sdkTools/embedSelection";
import { promotionActive, storefrontPrice, type CommerceSKU, type Storefront } from "./data";
import { useGameEligibility } from "./eligibility";
import { gameOrbOffer, orbGate } from "./offers";
import { OrbOrFiat } from "./OrbOrFiat";
import { loadCommerceListing, productPricing, useCommerceStore } from "./store";

const DAY = 86_400_000;
export type CardSize = "small" | "medium" | "wide";
export interface ProductSelection { skuId: string; action?: "purchase" | "gift" | "orbs" }
interface CardProps {
  storefront: Storefront; skuId: string; size?: CardSize; bundleContent?: boolean; onOpen: (skuId: string, action?: ProductSelection["action"]) => void;
}

function useListing(storefront: Storefront, skuId: string) {
  useCommerceStore((state) => state.v);
  const cached = useCommerceStore.getState().listings.get(skuId);
  const listing = cached?.sku.application_id === storefront.application_id ? cached : undefined;
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (listing) return;
    let active = true;
    loadCommerceListing(storefront.application_id, skuId)
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Unable to load item."); });
    return () => { active = false; };
  }, [storefront.application_id, skuId, attempt, listing]);
  return { listing, error, retry: () => { setError(""); setAttempt(attempt + 1); } };
}

export function cardPrices(storefront: Storefront, sku: CommerceSKU, gift = false) {
  const pricing = productPricing(storefront, sku.id);
  const price = storefrontPrice(pricing, sku, gift);
  const former = price && sku.price && sku.price.currency === price.currency && sku.price.amount > price.amount ? sku.price : undefined;
  const promoted = pricing?.sku_price_map[sku.id]?.storefront_promotion_ids;
  const promotion = Object.values(storefront.promotions ?? {}).find((entry) => promotionActive(entry) && promoted?.includes(entry.id));
  return {
    price, former, offer: gameOrbOffer(storefront, sku, pricing), nitro: promotion?.flavor === "nitro",
    percentage: former && price ? Math.round((1 - price.amount / former.amount) * 100) : 0,
  };
}
type CardPrices = ReturnType<typeof cardPrices>;

function CardBadge({ sku, percentage }: { sku: CommerceSKU; percentage: number }) {
  const expires = Date.parse(sku.tenant_metadata?.social_layer?.expires_at ?? "");
  const days = Math.max(Math.trunc((expires - Date.now()) / DAY), 1);
  const [label, Icon] = sku.exclusive ? [t("RiDMFz"), ClydeIcon] : percentage > 0 && percentage < 100 ? [t("4C4nNA", { percentage }), TagIcon]
    : days <= 3 ? [t("PWw4Vp", { days })] : [];
  return label && <span className="gameCardBadge" data-exclusive={sku.exclusive || undefined}>
    {Icon && <Icon size="xxs" color="currentColor" />}<Text tag="span" variant="body-xs/semibold" color="none">{label}</Text>
  </span>;
}

export function CardPrice({ sku, prices: { price, former, offer, nitro } }: { sku: CommerceSKU; prices: CardPrices }) {
  if (!price) return null;
  const fiat = billingMoney(price.amount, price.currency);
  const before = former && billingMoney(former.amount, former.currency);
  if (nitro && former) return <span className="gameCardPrice gameCardNitroPrice">
    <NitroWheelIcon size="xs" color="currentColor" /><Text tag="span" variant="body-md/semibold" color="none">{fiat}</Text>
    <Text tag="s" variant="body-xs/medium" color="text-muted">{before}</Text>
  </span>;
  if (offer) return <OrbOrFiat orbs={offer.amount} fiat={fiat} />;
  return <span>
    <span className="gameCardPrice">
      {before && <Text tag="s" variant="body-md/medium" color="text-muted">{before}</Text>}
      <Text tag="span" variant="body-md/semibold" color="text-overlay-light">{fiat}</Text>
    </span>
    {!!sku.orbs_reward && <Text variant="body-sm/semibold" color="none" className="gameCardReward">{tx("GiVd2Q", {
      orbCount: sku.orbs_reward, orbIconHook: (_children, key) => <OrbsIcon key={key} size="xs" />, $b: (children, key) => <b key={key}>{children}</b>,
    })}</Text>}
  </span>;
}

function CardActions({ sku, prices: { price, offer }, available, onOpen }: {
  sku: CommerceSKU; prices: CardPrices; available: boolean; onOpen: CardProps["onOpen"];
}) {
  const skuId = sku.id;
  const { balance } = useOrbBalance(offer?.earned === true);
  const eligibility = useGameEligibility(sku.application_id, skuId);
  const details = () => onOpen(skuId);
  if (!available) return <div className="gameCardActions"><Button fullWidth onClick={details}>{t("RWouSQ")}</Button></div>;
  let action: ReactNode;
  if (sku.external_purchase_url) action = <Button fullWidth onClick={details}>{t("KLBTgF")}</Button>;
  else if (eligibility === "ineligible") action = <Tooltip text={t("IqlPbQ")} labelChild={false}><Button fullWidth onClick={details}>{t("KLBTgF")}</Button></Tooltip>;
  else if (offer && orbGate(offer, balance) === "redeem") {
    action = <Button fullWidth aria-label={t("yi41qQ", { orbPrice: offer.amount })} onClick={() => onOpen(skuId, "orbs")}>
      {tx("JC15qj", { orbPrice: offer.amount.toLocaleString(getLocale()), orbIconHook: (_children, key) => <OrbsIcon key={key} size="sm" /> })}
    </Button>;
  } else action = <Button fullWidth onClick={() => onOpen(skuId, "purchase")}>
    {price?.amount === 0 ? t("Oxqca4") : price ? t("Xp5WTn", { price: billingMoney(price.amount, price.currency) }) : t("boqtTA")}
  </Button>;
  return <div className="gameCardActions">{action}
    <Tooltip text={t("JCFN/y")} delay={250}><Button icon={GiftIcon} aria-label={t("JCFN/y")} onClick={() => onOpen(skuId, "gift")} /></Tooltip>
  </div>;
}

export function ProductCardSkeleton({ size = "small" }: { size?: CardSize }) {
  return <div className="gameCard" data-size={size} data-loading aria-hidden><div className="gameCardDetails"><span /><span /></div></div>;
}

export function ProductCard({ storefront, skuId, size = "small", bundleContent = false, onOpen }: CardProps) {
  const { listing, error, retry } = useListing(storefront, skuId);
  const picking = useEmbedSelection(bundleContent ? undefined : listing?.sku);
  if (error && !listing) return <div className="gameCard gameCardError" data-size={size}><Text role="alert">{error}</Text><Button size="small" onClick={retry}>{t("w3ND8L")}</Button></div>;
  if (!listing) return bundleContent ? <Spinner /> : <ProductCardSkeleton size={size} />;
  const { sku } = listing;
  const social = sku.tenant_metadata?.social_layer;
  const wide = size === "wide";
  const image = storeAssetURL(sku.application_id, social?.card_image_asset_id ?? sku.thumbnail_asset_id, wide ? 2048 : 512);
  const background = storeAssetURL(sku.application_id, social?.card_background_image_asset_id, wide ? 2048 : 1024);
  const prices = cardPrices(storefront, sku);
  const available = !!(sku.flags & 4) || isApplicationInTestMode(sku.application_id);
  const label = social?.carousel_items?.[0];
  const icon = storeAssetURL(sku.application_id, label?.label_icon_asset_id);
  const actions = !picking && !bundleContent;
  return <div className={cx("gameCard", actions && "gameCardActive", sku.exclusive && "gameCardFlair")} data-size={size} data-short={!prices.price && available || undefined}>
    <button type="button" className="gameCardOpen wc-focus-ring" aria-label={available ? sku.name : `${sku.name}, ${t("RWouSQ")}`} disabled={picking?.disabled}
      aria-pressed={picking?.selected} aria-haspopup={picking ? undefined : "dialog"} onClick={picking ? picking.toggle : () => onOpen(skuId)} />
    <div className="gameCardArt">
      {background && <img className="gameCardBackground" src={background} alt="" draggable={false} />}
      {image ? <img className="gameCardImage" src={image} alt="" loading="lazy" draggable={false} />
        : <span className="gameCardTicket"><TicketIcon size="custom" width={80} height={80} color="white" /></span>}
      <span className="gameCardShade" />
    </div>
    {picking ? <span className="gameCardCheck" inert><Checkbox displayOnly checked={picking.selected} /></span>
      : available && <CardBadge sku={sku} percentage={prices.percentage} />}
    <div className="gameCardDetails theme-dark">
      <div className="gameCardTitle">
        <Text className="gameCardKind" variant="body-sm/medium" color="text-overlay-light">{t("V91tvy")}</Text>
        {icon && <img src={icon} alt={label?.label} width={20} height={20} />}
        <Text variant="body-md/medium" color="text-overlay-light" lineClamp={1}>{sku.name}</Text>
      </div>
      <div className="gameCardDescription">{available ? <CardPrice sku={sku} prices={prices} /> : <Text variant="body-md/semibold" color="text-muted">{t("RWouSQ")}</Text>}</div>
    </div>
    {actions && <>
      <CardActions sku={sku} prices={prices} available={available} onOpen={onOpen} />
      <WishlistButton className="gameCardHeart" skuId={sku.id} productName={sku.name} hiddenUntilHover />
    </>}
  </div>;
}
