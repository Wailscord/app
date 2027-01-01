import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Anchor, Button, Heading, Modal, Spinner, Text, TextButton, Tooltip } from "@/components/common";
import { t, tx, type MessageKey } from "@/i18n";
import { ChevronLargeLeftIcon, ChevronLargeRightIcon, CircleInformationIcon, CollectionIcon } from "@/icons";
import { fetchShopProduct, Kind, shopImage, type ShopProduct, type ShopSelection } from "@/stores/actions/shop";
import { useExperimentBucket } from "@/stores/experiments";
import { bundleSaving, isDynamic, nitroPrice, regularPrice, shopOwnership } from "@/stores/shopOffers";
import { collectingItems, offerAction, productPromotion, promotionTag, useShopPromotion } from "@/stores/shopPromotions";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { navigateSwatches } from "@/views/settings/ThemeGallery";
import { PromotionTag } from "./PromotionTag";
import { openCollection, ShopShare, ShopWishlist } from "./ShopCard";
import { ShopPreview } from "./ShopPreview";
import { isOrbPrice, NitroPriceUpsell, ShopAmount, ShopBadge, shopBadges, struckPrice, useShopPrices } from "./ShopPrice";
import { isNitroCredit, ShopProductPreview } from "./ShopProductPreview";
import { ShopVariants } from "./ShopVariants";
import { ShopPurchaseActions } from "./shopCheckout";
import { useShopRequest } from "./useShopRequest";
import "./shopProductDetails.css";

const creditHelp = "https://support.discord.com/hc/articles/26362805097623";
const descriptions: Partial<Record<number, MessageKey>> = {
  [Kind.decoration]: "3lv7q2", [Kind.effect]: "VhJL72", [Kind.nameplate]: "ik37EZ", [Kind.frame]: "fWzWPp",
};
const partNames: Partial<Record<number, "Ntv9Jt" | "3Y8q7a" | "2keXky">> = {
  [Kind.decoration]: "Ntv9Jt", [Kind.effect]: "3Y8q7a", [Kind.nameplate]: "2keXky",
};
const itemTypes: Partial<Record<number, MessageKey>> = {
  [Kind.decoration]: "7v0T9P", [Kind.effect]: "wR5wOo", [Kind.nameplate]: "x5CoXR", [Kind.frame]: "GWrZOd",
};

function bundleContents(product: ShopProduct) {
  const names: string[] = [];
  let nameplate = false;
  for (const part of product.bundled_products ?? []) {
    const key = partNames[part.type];
    if (!key) continue;
    names.push(t(key, { itemName: part.name }));
    nameplate ||= part.type === Kind.nameplate;
  }
  const joinedItems = nameplate ? names.join(", ").replace(/, ([^,]*)$/, " & $1") : names.join(" & ");
  return t("Ofrqj6", { joinedItems });
}

export function productDescription(product: ShopProduct, collecting: number | null = null) {
  const bundle = product.type === Kind.bundle;
  if (bundle && collecting != null) return t("vI+3Ok", { itemCount: collecting });
  const fallback = descriptions[product.type];
  const text = bundle ? t("1tUCAO", { count: product.items?.length ?? 0 })
    : product.summary ? product.summary.replace("{joinedItems}", () => bundleContents(product)) : fallback ? t(fallback) : "";
  return collecting == null ? text : t("wBhFsO", { itemDescription: text.replace(/\.$/, "") });
}

function BundleItems({ product, slide, select }: { product: ShopProduct; slide: number; select(index: number): void }) {
  const items = product.items ?? [];
  const part = product.bundled_products?.[slide];
  const type = items[slide] && itemTypes[items[slide].type];
  return <div className="shopBundle">
    <div className="shopBundleItems" role="radiogroup" aria-label={t("cTbdgu")} onKeyDown={navigateSwatches}>
      {items.map((item, index) => <button key={item.sku_id} type="button" role="radio" className="shopBundleItem wc-focus-ring"
        aria-checked={index === slide} aria-label={product.bundled_products?.[index]?.name ?? item.sku_id} tabIndex={index === slide ? 0 : -1}
        onClick={() => select(index)}>
        <ShopPreview product={{ sku_id: item.sku_id, name: "", type: item.type, items: [item] }} />
      </button>)}
    </div>
    {part && <Text variant="body-sm/medium" aria-live="polite" className="shopBundleActive"><span>{part.name}</span>{type && <span> - {t(type)}</span>}</Text>}
  </div>;
}

function PriceLine({ product, owned, expired }: { product: ShopProduct; owned?: Set<string>; expired: boolean }) {
  const { user, source, prices, enoughOrbs } = useShopPrices(product);
  const ownership = shopOwnership(product, owned);
  if (ownership === "partial") return <Tooltip text={t("y1VWkZ")}><div className="shopPartlyOwned" tabIndex={0}>
    <CircleInformationIcon size="xs" /><Text variant="body-md/semibold">{t("BEjTij")}</Text></div></Tooltip>;
  if (ownership === "owned") return <Text variant="body-md/semibold">{t("6cfuDj")}</Text>;
  if (product.premium_type) return <div>
    <Text variant="body-md/semibold">{t("rt69oo")}</Text>
    <Text variant="footnote/normal" color={user?.premium_type === 2 ? "text-default" : "text-muted"}>{t("nKdAlO")}</Text>
  </div>;
  const [first, second] = prices;
  if (!first) return expired ? <Text variant="body-md/semibold" color="text-muted">{t("wu4gyV")}</Text> : null;
  const saving = bundleSaving(product, first);
  if (isOrbPrice(first)) return <div className="shopPriceLine">
    <Text variant="body-xs/normal" color={expired || !enoughOrbs ? "text-muted" : "text-default"}>{t(expired ? "wu4gyV" : "eFNRzU")}</Text>
    <Text tag="span" variant="body-md/semibold"><ShopAmount price={first} percentage={saving?.percentage} disabled={expired || !enoughOrbs} /></Text>
  </div>;
  const regular = regularPrice(product), nitro = nitroPrice(product);
  const original = saving ? { ...first, amount: saving.original } : regular;
  return <div className="shopPriceLine">
    <div>
      <Text tag="span" variant="body-md/semibold" className="shopPriceAmounts">
        {source && original && original.amount !== first.amount && struckPrice(original)}
        <ShopAmount price={first} percentage={saving?.percentage} source={source && nitro ? source : null} explain />
      </Text>
      {!source && nitro && <NitroPriceUpsell price={nitro} subscribe={() => openNitroPurchase()} />}
    </div>
    {second && isOrbPrice(second) && <Text tag="span" variant="body-md/semibold"><ShopAmount price={second} disabled={expired || !enoughOrbs} /></Text>}
  </div>;
}

export interface DetailsProps { owned?: Set<string>; onOwnershipChange: () => void; onClose: () => void }

export function ProductDetails({ selection, owned, onOwnershipChange, onClose }: DetailsProps & { selection: ShopSelection }) {
  const { product, category, variantId } = selection;
  const [index, setIndex] = useState(() => Math.max(0, variantId ? product.variants?.findIndex((v) => v.sku_id === variantId) ?? 0 : 0));
  const [hovered, hover] = useState<number>();
  const selected = product.variants?.[index] ?? product;
  const previewing = product.variants?.[hovered ?? index];
  const variants = product.variants && product.variants.length > 1 ? product.variants : undefined;
  return <Modal aria-label={product.name} size="dynamic" className="shopProductModal" onClose={onClose}>
    <Details key={selected.sku_id} {...{ product, selected, previewing, category, owned, onOwnershipChange, onClose }}>
      {variants && <div className="shopVariants">
        <Text variant="body-xs/medium" color="text-subtle" lineClamp={1}>{tx("EcaRWt", { value: <strong key="value">{(previewing ?? selected).variant_label || selected.name}</strong> })}</Text>
        <ShopVariants open product={product} variants={variants} selected={index} owned={owned} onSelect={setIndex} onPreview={hover} />
      </div>}
    </Details>
  </Modal>;
}

function Details({ product, selected, previewing, category, owned, onOwnershipChange, onClose, children }: DetailsProps & {
  product: ShopProduct; selected: ShopProduct; previewing?: ShopProduct; category: ShopSelection["category"]; children: ReactNode;
}) {
  const { data, failed, retry } = useShopRequest(useCallback(() => fetchShopProduct(selected.sku_id), [selected.sku_id]));
  const current = data ?? selected;
  const shown = previewing && previewing !== selected ? previewing : current;
  const [slide, setSlide] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const promotion = productPromotion(useShopPromotion(), current, category);
  const pricing = useExperimentBucket("2026-10-collectibles-storefront-pricing-integration") > 0;
  const count = current.type === Kind.bundle ? current.items?.length ?? 0 : 0;
  const active = count ? current.items?.[slide] : undefined;
  const expiry = category.unpublished_at ? Date.parse(category.unpublished_at) : NaN;
  const expired = expiry <= Date.now();
  const background = shopImage(category.pdp_bg_url);
  useLayoutEffect(() => { heading.current?.focus(); }, [product.sku_id]);
  const step = (by: number) => setSlide((value) => (value + by + count) % count);
  function onKeyDown(event: KeyboardEvent) {
    const by = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!by || count < 2) return;
    event.preventDefault();
    step(by);
  }
  const [price] = useShopPrices(current).prices;
  const badges = shopBadges({ product, selected: current, expiry, promotion, collection: category, orbs: price && isOrbPrice(price),
    dynamic: !!active && isDynamic({ sku_id: active.sku_id, name: "", type: active.type, items: [active] }) });
  return <>
    <div className="shopProductInfo">
      <div className="shopBadges">{badges.map((badge) => <ShopBadge key={badge.key} badge={badge} />)}</div>
      <div className="shopProductArt" data-bundle={count > 0 || undefined}><ShopPreview product={active ? { ...shown, items: [active], preview_assets: undefined } : shown} active /></div>
      <Heading level={2} variant="heading-xl/semibold" ref={heading} tabIndex={-1}>{product.name}</Heading>
      <Text variant={count ? "body-sm/medium" : "body-sm/normal"}>{productDescription(current.summary ? current : { ...current, summary: product.summary }, collectingItems(promotion, current, category))}</Text>
      {isNitroCredit(current) && <Text variant="body-sm/normal">{tx("Q1scdE", { helpdeskArticle: creditHelp,
        $link: (text, key, href) => <Anchor key={key} href={href}>{text}</Anchor> })}</Text>}
      {children}
      {count > 0 && <BundleItems product={current} slide={slide} select={setSlide} />}
      <div className="shopProductBuy">
        {failed ? <div role="alert">{t("F8FvUy")} <TextButton onClick={retry}>{t("+hivLW")}</TextButton></div>
          : data ? <PriceLine product={data} owned={owned} expired={expired} /> : <Spinner />}
        <PromotionTag tag={promotionTag(promotion, undefined, owned?.has(current.sku_id))} />
        <ShopPurchaseActions product={current} owned={owned} disabled={expired || failed || !data} offer={offerAction(promotion, pricing)}
          onOwnershipChange={onOwnershipChange} />
      </div>
    </div>
    <div className="shopProductStage" onKeyDown={onKeyDown} style={background ? { backgroundImage: `url("${background}")` } : undefined}>
      <Tooltip text={t("Hr/q/6")}><Button variant="overlay-secondary" size="small" icon={CollectionIcon} className="shopProductCollection"
        onClick={() => { onClose(); openCollection(category); }}>{category.name}</Button></Tooltip>
      <ShopProductPreview product={shown} slide={slide} />
      {count > 1 && <>
        <Button className="shopPreviousItem" variant="overlay-secondary" size="small" icon={ChevronLargeLeftIcon} aria-label={t("3NdvMK")} onClick={() => step(-1)} />
        <Button className="shopNextItem" variant="overlay-secondary" size="small" icon={ChevronLargeRightIcon} aria-label={t("RYIeOX")} onClick={() => step(1)} />
      </>}
      <div className="shopProductControls">
        <ShopWishlist product={current} baseVariantName={product.variants ? product.name : undefined} owned={owned} />
        {!expired && data && <ShopShare product={data} name={data.name} small />}
      </div>
    </div>
  </>;
}
