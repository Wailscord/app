import type { ReactNode } from "react";
import { Button, Heading, Text, cx } from "@/components/common";
import { t } from "@/i18n";
import { ChevronLargeRightIcon } from "@/icons";
import { MarkdownNodes, parseEmbedDescription } from "@/markdown";
import { shopImage, type ShopCategory } from "@/stores/actions/shop";
import { daysUntil } from "@/stores/shopOffers";
import { collectHero, collectionSale, collectOffer, promotionActive, useShopPromotion } from "@/stores/shopPromotions";
import { CollectionSale } from "./ShopBlocks";
import { CollectCard } from "./ShopCollect";
import { hasVoidBanner, VoidHotspot } from "./VoidHotspot";

function leavesSoon(category: ShopCategory) {
  const days = category.unpublished_at ? daysUntil(Date.parse(category.unpublished_at)) : NaN;
  return days <= 60 ? days : undefined;
}

export function CatalogBanner({ category, onOpen }: { category: ShopCategory; onOpen?: () => void }) {
  const src = shopImage(category.catalog_banner_url) ?? shopImage(category.hero_banner_url), days = leavesSoon(category);
  return <div className="shop-banner">
    {src && <img className="shop-background" alt="" src={src} loading="lazy" />}
    <Heading level={2} variant="heading-lg/semibold" color="currentColor" className={category.catalog_banner_url ? "hiddenVisually" : undefined}>{category.name}</Heading>
    {onOpen && <button className="shop-banner-link wc-focus-ring" aria-label={category.name} title={t("o1ol+T")} onClick={onOpen}>
      <span><ChevronLargeRightIcon size="sm" /></span>
    </button>}
    {days != null && <Text tag="span" variant="body-xs/semibold" color="none" className="textBadge shopBadge shopBannerDays">
      {days > 1 ? t("8gsP5M", { days }) : t("Bc13HF")}</Text>}
  </div>;
}

export function useCollectOffer(categoryId: string, surface: "home" | "collection") {
  const offer = collectOffer(useShopPromotion(), categoryId);
  return offer && surface === "home" && offer.data.subtype === "TAKEOVER" && !promotionActive(offer) ? null : offer;
}

interface HeroProps { category: ShopCategory; surface: "home" | "collection"; orbs?: boolean; title?: string; action?: string; onOpen?: () => void; children?: ReactNode }

export function ShopHero({ category, surface, orbs, title, action, onOpen, children }: HeroProps) {
  const sale = collectionSale(useShopPromotion(), category.sku_id);
  const offer = useCollectOffer(category.sku_id, surface);
  const changes = offer && collectHero(offer, surface);
  const src = shopImage(changes?.banner) ?? shopImage(category.hero_banner_url) ?? shopImage(category.catalog_banner_url);
  const logo = shopImage(category.hero_logo_url), summary = changes?.summary ?? category.summary;
  const heading = changes?.title ?? title ?? (logo ? undefined : category.name);
  const takeover = offer?.data.subtype === "TAKEOVER" && surface === "home";
  const art = src ? { backgroundImage: `url("${src}")` } : undefined;
  const countdown = sale && <CollectionSale collection={category} onShop={onOpen} />;
  const hotspot = orbs && !changes?.banner && !takeover && hasVoidBanner(category.hero_banner_url);
  return <div className={cx("shopHero", takeover && "shopHero-takeover")} data-hotspot={hotspot || undefined}>
    <div className="shopHero-banner" style={art} />
    {hotspot && <VoidHotspot />}
    {takeover && <div className="shopHero-card" style={art} />}
    <div className="shopHero-bar theme-dark" data-sale={sale ? "" : undefined}>
      <div className="shopHero-copy">
        {!takeover && leavesSoon(category) != null && <Text tag="span" variant="body-xs/semibold" color="none" className="textBadge shopBadge">{t("h/uBCR")}</Text>}
        <div>
          {logo && <img className="shopHero-logo" alt={category.name} src={logo} draggable={false} />}
          {heading && <Heading level={2} variant="heading-xxl/semibold">{heading}</Heading>}
          {summary && <Text tag="div" variant={takeover ? "body-sm/normal" : "body-md/normal"} color="white" className="shopHero-summary">
            {changes?.summary ? <MarkdownNodes nodes={parseEmbedDescription(summary)} /> : summary}</Text>}
        </div>
        {offer && (takeover || surface === "collection") && <CollectCard offer={offer} condensed={takeover} />}
        {sale?.left && countdown}
      </div>
      {sale && !sale.left ? countdown : onOpen && !sale && !takeover && <Button variant="overlay-primary" onClick={onOpen}>{action ?? t("xYKa1T")}</Button>}
    </div>
    {takeover && <div className="shopEligible theme-dark"><Heading level={2} variant="heading-lg/semibold">{t("Pla5Vk")}</Heading>
      {onOpen && <Button variant="overlay-primary" size="small" onClick={onOpen}>{t("xYKa1T")}</Button>}</div>}
    {children}
    {offer && !takeover && surface === "home" && <CollectCard offer={offer} />}
  </div>;
}
