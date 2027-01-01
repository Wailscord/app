import { createContext, useContext, useId, useState } from "react";
import { Button, Heading, Text, Tooltip } from "@/components/common";
import { t, tx, type MessageKey } from "@/i18n";
import { ArrowAngleRightUpIcon, CheckmarkLargeBoldIcon } from "@/icons";
import { shopItemURL } from "@/markdown/shopItems";
import { getRoute, navigate } from "@/router";
import { Kind, type ShopCategory, type ShopHit, type ShopProduct, type ShopSelection } from "@/stores/actions/shop";
import { codedLinkSession } from "@/stores/codedLinks";
import { useExperimentBucket } from "@/stores/experiments";
import { shopOwnership } from "@/stores/shopOffers";
import { offerAction, productPromotion, useShopPromotion } from "@/stores/shopPromotions";
import { getCurrentUserId } from "@/stores/user";
import { WishlistButton } from "@/views/profile/WishlistButton";
import { ShareEmbed } from "@/views/sdkTools/EmbedBuilder";
import type { CollectibleShare } from "@/views/sdkTools/sendEmbed";
import { assetURL } from "@/utils/cdn";
import { ShopCardActions } from "./shopCheckout/ShopCardActions";
import { ShopPreview } from "./ShopPreview";
import { ShopVariants } from "./ShopVariants";
import { isOrbPrice, ShopBadge, ShopCardPrice, shopBadges, useShopPrices } from "./ShopPrice";

const kinds: Record<number, MessageKey> = {
  [Kind.decoration]: "9o4F45", [Kind.effect]: "wR5wOo", [Kind.nameplate]: "HNnSVZ",
  [Kind.frame]: "GWrZOd", [Kind.bundle]: "Zr5tjn",
};

export function openCollection(category: ShopCategory) {
  const id = category.sku_id;
  navigate(category.is_orbs_exclusive ? `/shop?tab=orbs&category=${id}` : `/shop/collection/${id}`);
}

export type Selection = ShopSelection | (ShopHit & { variantId?: string });

const wishlistNames: Partial<Record<number, MessageKey>> = {
  [Kind.decoration]: "lvBzLi", [Kind.effect]: "eR7moP", [Kind.nameplate]: "YFOwHj", [Kind.frame]: "vov8LX",
};

function productName(product: ShopProduct, baseVariantName?: string) {
  const label = product.variant_label;
  return baseVariantName && label && label !== t("z7y5vF") ? t("BZN5k2", { baseVariantName, variantLabel: label }) : product.name;
}

function productLabel(product: ShopProduct, baseVariantName?: string) {
  const name = productName(product, baseVariantName), key = wishlistNames[product.type];
  return key ? t(key, { product: name }) : name;
}

export function ShopWishlist({ product, baseVariantName, owned, card = false }: {
  product: ShopProduct; baseVariantName?: string; owned?: Set<string>; card?: boolean;
}) {
  if (!owned || owned.has(product.sku_id)) return null;
  if (product.type === Kind.bundle && product.items?.length && product.items.every((item) => owned.has(item.sku_id))) return null;

  return <WishlistButton skuId={product.sku_id} productName={productLabel(product, baseVariantName)}
    disabled={!!product.premium_type || product.type === Kind.external} hiddenUntilHover={card}
    variant={card ? "default" : "overlay-secondary"} size={card ? "md" : "sm"} />;
}

export function ShopShare({ product, name, tab, small, current }: {
  product: ShopProduct; name: string; tab?: string; small?: boolean; current?: () => boolean;
}) {
  const [share, setShare] = useState<CollectibleShare>();
  function open() {
    const userId = getCurrentUserId(), signal = codedLinkSession();
    const live = () => !!userId && !signal.aborted && getCurrentUserId() === userId && (!current || current());
    if (!live()) return;
    const route = getRoute();
    const page = route.name === "shop" ? new URLSearchParams(route.search).get("tab") : null;
    const url = shopItemURL({ skuId: product.sku_id, tab: tab ?? page ?? undefined });
    setShare({ product, name, url, current: live, label: t(kinds[product.type] ?? "pWG4ze") });
  }
  return <>
    <Tooltip text={t("RDE0Sc")}><Button variant="overlay-secondary" size={small ? "small" : "medium"} icon={ArrowAngleRightUpIcon} aria-label={t("Ej3B3Y")} onClick={open} /></Tooltip>
    {share && <ShareEmbed share={share} onClose={() => setShare(undefined)} />}
  </>;
}

export function ShopFailure({ retry }: { retry: () => void }) {
  return <div className="shop-status shop-failure" role="alert">
    <img width={150} height={150} alt="" src={assetURL("content/ca0857da281051f734229e1994112aaa95b21d6f7fce7a1e509357d94c58a949.png")} />
    <Heading level={2} variant="heading-xl/semibold">{t("p8+qtU")}</Heading>
    <Text variant="body-md/medium">{t("UEiyvs")}</Text>
    <Button onClick={retry}>{t("+hivLW")}</Button>
  </div>;
}

export function ShopSkeleton() {
  return <div className="shop-card-wrap shop-skeleton" aria-hidden><span /><span /></div>;
}

export const ShopOwnershipChange = createContext<() => void>(() => undefined);

export function ShopCard({ selection, owned, orbs, open }: {
  selection: Selection; owned?: Set<string>; orbs: boolean; open: (s: Selection) => void;
}) {
  const [active, setActive] = useState(false);
  const [variant, setVariant] = useState(0);
  const [hovered, hover] = useState<number>();
  const promotion = useShopPromotion();
  const pricing = useExperimentBucket("2026-10-collectibles-storefront-pricing-integration") > 0;
  const onOwnershipChange = useContext(ShopOwnershipChange);
  const id = useId();
  const { product } = selection;
  const category = "category" in selection ? selection.category : undefined;
  const preview = product.variants?.[variant] ?? product;
  const pictured = product.variants?.[hovered ?? variant] ?? product;
  const variants = product.variants && product.variants.length > 1 ? product.variants : undefined;
  const ownership = shopOwnership(preview, owned), pieces = product.type === Kind.bundle ? product.items?.length : 0;
  const offered = productPromotion(promotion, preview, category);
  const expiry = category?.unpublished_at ? Date.parse(category.unpublished_at) : undefined;
  const expired = expiry != null && expiry <= Date.now();
  const tall = product.type === Kind.effect || product.variants?.every((variant) => variant.type === Kind.effect);
  const prefer = orbs ? "orbs" : offered?.reward_config?.discount?.fiat_enabled ? "fiat" : undefined;
  const [price] = useShopPrices(preview, prefer).prices;
  const badge = expired ? undefined : shopBadges({ product, selected: preview, expiry, promotion, collection: category, orbs: price && isOrbPrice(price) })
    .find((entry) => entry.key !== "promotion");
  const label = productLabel(preview, product.variants && product.name);
  const details = () => open(variants ? { ...selection, variantId: preview.sku_id } : selection);
  return <div className="shop-card-wrap" data-shape={tall ? "tall" : product.type === Kind.bundle ? "wide" : undefined}
    data-foreground={product.type === Kind.bundle && product.preview_assets?.fg_static ? "" : undefined}
    data-owned={ownership !== "none" || undefined}
    onMouseEnter={() => setActive(true)} onMouseLeave={() => setActive(false)}
    onFocus={() => setActive(true)} onBlur={() => setActive(false)}>
    <button className="shop-card wc-focus-ring" onClick={details} aria-haspopup="dialog" aria-label={label} aria-describedby={id} />
    <div className="shopCardBody">
      <ShopPreview product={pictured} active={active} />
      <div className="shopCardGradient" />
      {ownership === "owned" && <span className="shopCardOwned"><CheckmarkLargeBoldIcon size="custom" width={40} height={40} color="currentColor" /></span>}
      <div className="shop-card-info">
        <div id={id}>
          <Text variant="heading-sm/medium" color="text-strong" lineClamp={1}>{pieces ? tx("UTc0ny", { count: pieces, productName: product.name }) : product.name}</Text>
          <div className="shopCardPrice"><ShopCardPrice product={preview} owned={owned} prefer={prefer} expired={expired} /></div>
        </div>
        {variants && <ShopVariants product={product} variants={variants} selected={variant} owned={owned} max={4} onSelect={setVariant} onPreview={hover} onMore={details} />}
      </div>
      <ShopCardActions {...{ label, owned, prefer, expired, active, details, onOwnershipChange }} product={preview} offer={offerAction(offered, pricing)} />
    </div>
    {badge && <div className="shopCardBadge"><ShopBadge badge={badge} /></div>}
    <ShopWishlist product={preview} baseVariantName={product.variants ? product.name : undefined} owned={owned} card />
  </div>;
}
