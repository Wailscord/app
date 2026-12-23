import { useEffect, useState } from "react";
import { Button, Spinner, Text, Tooltip } from "@/components/common";
import { hasSocialLayerIntegration } from "@/discord/connections";
import { ChannelType, type Channel, type Message } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { ArrowAngleRightUpIcon, GiftIcon, ShopIcon } from "@/icons";
import type { GameShopLink } from "@/markdown/gameShopLinks";
import { navigate } from "@/router";
import { renderEmbeds, useUserSetting } from "@/stores";
import { getApplication, useApplications } from "@/stores/applications";
import { useExperimentBucket } from "@/stores/experiments";
import { isApplicationInTestMode } from "@/stores/testMode";
import { storeAssetURL } from "@/utils/cdn";
import { billingMoney } from "@/views/billing/data";
import { ProductDialog, type ProductSelection } from "@/views/gameProfile/commerce";
import { gameOrbOffer } from "@/views/gameProfile/commerce/offers";
import { OrbOrFiat } from "@/views/gameProfile/commerce/OrbOrFiat";
import { useGameEligibility } from "@/views/gameProfile/commerce/eligibility";
import { ownsSKU, storefrontPageForSKU, storefrontPrice, type CommerceSKU, type Storefront } from "@/views/gameProfile/commerce/data";
import { loadCommerceListing, productPricing, useCommerceStore, useGameStorefront, useStorefrontConfig } from "@/views/gameProfile/commerce/store";
import { WishlistButton } from "@/views/profile/WishlistButton";
import { ShareEmbed, SKUImage } from "@/views/sdkTools/EmbedBuilder";
import { productShare, type EmbedShare } from "@/views/sdkTools/embedSelection";
import { useShopSource } from "./useShopSource";
import { shopApplication, shopPreviewKey, useShopPreviews, watchShopApplication, watchShopPreview } from "./shopPreviews";
import { ObscuredMedia } from "./attachments";
import "./gameShopEmbeds.css";

interface EmbedProps { links: GameShopLink[]; message: Message; channel: Channel; spoiler: boolean; edited: string | null }
interface PreviewProps { link: GameShopLink; channel: Channel; current: () => boolean }

export function GameShopEmbeds({ links, message, channel, spoiler, edited }: EmbedProps) {
  const visible = useUserSetting(renderEmbeds);
  const multiple = useExperimentBucket("2026-09-multi-sku-embed-rendering") === 1;
  const current = useShopSource(message, channel);
  if (!visible) return null;
  return links.map((link) => {
    if (!multiple && link.skuIds.length > 1) return null;
    const key = `${link.applicationId ?? `guild:${link.guildId}`}:${link.skuIds.join(",")}`;
    const preview = current && <ShopPreview key={key} link={link} channel={channel} current={current} />;
    return spoiler ? <ObscuredMedia key={`${key}:${edited}`} spoiler>{preview}</ObscuredMedia> : preview;
  });
}

function ShopPreview(props: PreviewProps) {
  const config = useStorefrontConfig();
  const generation = useCommerceStore((state) => state.generation);
  const id = shopApplication(props.link, config?.value);
  if (!id) return !config || config.state === "loading" ? <Loading /> : null;
  return <StorefrontItems key={`${id}:${generation}`} applicationId={id} {...props} />;
}

function Loading() {
  return <div className="gameShopEmbedLoading"><Spinner /></div>;
}

function StorefrontItems({ applicationId, link, channel, current }: PreviewProps & { applicationId: string }) {
  const { skuIds } = link;
  const { resource, account, testMode } = useGameStorefront(applicationId, "cached");
  const application = useApplications(() => getApplication(applicationId));
  const key = shopPreviewKey(link, applicationId);
  const preview = useShopPreviews((s) => s.entries.get(key));
  const failed = useShopPreviews((s) => s.failures.get(applicationId));
  const [action, select] = useState<ProductSelection | "share">();
  const { listings } = useCommerceStore.getState();
  const active = resource?.value;
  const single = skuIds.length === 1 ? skuIds[0] : undefined;
  const partial = !!single && !listings.has(single) && active != null && storefrontPageForSKU(active, single) >= 0 &&
    !active.store_listings?.some((item) => item.sku.id === single && item.published === false);
  useEffect(() => {
    if (!application && account) return watchShopApplication(applicationId, current);
  }, [account, application, applicationId, current]);
  useEffect(() => {
    if ((!active || partial) && application && account) return watchShopPreview(link, applicationId, current);
  }, [active, partial, account, application, applicationId, current, link]);
  if (!account || !application && failed) return null;
  if (!application) return <Loading />;
  if (!hasSocialLayerIntegration(application)) return null;
  if ((!active || partial) && !preview) return <Loading />;
  const storefront = active ?? preview?.storefront;
  if (storefront && storefront.application_id !== applicationId) return null;
  const products: CommerceSKU[] = [];
  for (const id of skuIds) {
    if (storefront && storefrontPageForSKU(storefront, id) < 0) continue;
    const item = active && !partial ? listings.get(id) : preview?.listing ?? storefront?.store_listings?.find((entry) => entry.sku.id === id);
    if (item?.sku.id === id && item.sku.application_id === applicationId && (testMode || item.published !== false)) products.push(item.sku);
  }
  if (!products.length || skuIds.length > 1 && !storefront) return null;
  const recipient = channel.type === ChannelType.DM ? channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id : undefined;
  return <div className="gameShopMessage" onClick={(event) => event.stopPropagation()}>
    {skuIds.length > 1 && storefront ? <ProductGrid products={products} storefront={storefront} select={select} /> :
      <SingleProduct storefront={storefront} sku={products[0]} account={account} select={select} onShare={() => select("share")} />}
    {action && <Review applicationId={applicationId} skuId={action === "share" ? products[0].id : action.skuId}
      action={action} recipient={recipient} select={select} current={current} />}
  </div>;
}

interface ReviewProps {
  applicationId: string; skuId: string; action: ProductSelection | "share"; recipient?: string;
  select: (action?: ProductSelection) => void; current: () => boolean;
}

function Review({ applicationId, skuId, action, recipient, select, current }: ReviewProps) {
  const { resource, testMode } = useGameStorefront(applicationId);
  const shop = resource?.value;
  const listing = useCommerceStore.getState().listings.get(skuId);
  const [share, setShare] = useState<EmbedShare>();
  const [selection, setSelection] = useState(action === "share" ? undefined : action);
  const invalid = !!shop && (shop.application_id !== applicationId || storefrontPageForSKU(shop, skuId) < 0 ||
    !!listing && (listing.sku.application_id !== applicationId || !testMode && listing.published === false));
  useEffect(() => {
    function reject() {
      if (current()) showToast(t("OvBwPV"), { kind: "error" });
      select();
    }
    if (invalid || resource?.state === "error") return reject();
    if (!shop || !current()) return;
    if (!listing) {
      let live = true;
      void loadCommerceListing(applicationId, skuId).catch(() => { if (live) reject(); });
      return () => { live = false; };
    }
    if (action !== "share") return;
    const next = productShare(shop, listing.sku);
    if (!next) return reject();
    setShare({ ...next, current: () => current() && next.current() });
  }, [applicationId, skuId, action, resource, shop, listing, current, invalid, select]);
  if (invalid || !current() || !shop || !listing) return <Loading />;
  if (!selection) return share && <ShareEmbed share={share} onClose={() => select()} />;
  return <ProductDialog selection={selection} select={(next) => next ? setSelection(next) : select()} storefront={shop} giftRecipientId={recipient} />;
}

type SelectItem = (selection: ProductSelection) => void;
interface ItemProps { sku: CommerceSKU; storefront?: Storefront; select: SelectItem }
function available(sku: CommerceSKU) { return !!(sku.flags & 4) || isApplicationInTestMode(sku.application_id); }

function Price({ sku, storefront }: Pick<ItemProps, "sku" | "storefront">) {
  if (!available(sku)) return <span>{t("RWouSQ")}</span>;
  const pricing = productPricing(storefront, sku.id);
  const price = storefrontPrice(pricing, sku);
  if (!price) return null;
  const offer = storefront && gameOrbOffer(storefront, sku, pricing);
  if (offer) return <OrbOrFiat orbs={offer.amount} fiat={billingMoney(price.amount, price.currency)} />;
  const regular = sku.prices?.["0"]?.country_prices?.prices.find((entry) => entry.currency === price.currency);
  const discount = regular && regular.amount > price.amount ? Math.round((1 - price.amount / regular.amount) * 100) : 0;
  return <span className="gameShopEmbedPrice">
    {discount > 0 && regular && <s>{billingMoney(regular.amount, regular.currency)}</s>}
    {billingMoney(price.amount, price.currency)}
    {discount > 0 && <strong>(-{discount}%)</strong>}
  </span>;
}

function ProductImage({ storefront, sku, select, onShare }: ItemProps & { onShare?: () => void }) {
  return <div className="gameCommerceCard gameShopEmbedCard">
    <button className="gameShopEmbedArt wc-focus-ring" aria-label={sku.name} aria-haspopup="dialog" onClick={() => select({ skuId: sku.id })}>
      <SKUImage sku={sku} />
      {!onShare && <span className="gameShopEmbedCaption"><Text tag="span" variant="body-md/semibold" lineClamp={1} color="none">{sku.name}</Text>
        <Price sku={sku} storefront={storefront} /></span>}
    </button>
    {onShare && <button className="gameShopEmbedForward wc-focus-ring" aria-label={t("I3ltXO")} onClick={onShare}><ArrowAngleRightUpIcon size="sm" /></button>}
    <WishlistButton className="gameCommerceCardHeart" skuId={sku.id} productName={sku.name} hiddenUntilHover />
  </div>;
}

function SingleProduct({ storefront, sku, select, account, onShare }: ItemProps & { account: string; onShare: () => void }) {
  const state = useCommerceStore.getState();
  const canBuy = available(sku) && !sku.external_purchase_url;
  const eligible = useGameEligibility(sku.application_id, sku.id) !== "ineligible" &&
    (sku.type === 3 || !ownsSKU(state.entitlements.get(sku.application_id) ?? [], sku.id, account, Date.now(), isApplicationInTestMode(sku.application_id)));
  const price = storefrontPrice(productPricing(storefront, sku.id), sku);
  const first = sku.tenant_metadata?.social_layer?.carousel_items?.[0];
  const icon = storeAssetURL(sku.application_id, first?.label_icon_asset_id, 64);
  return <div className="gameShopSingle">
    <ProductImage storefront={storefront} sku={sku} select={select} onShare={onShare} />
    <div className="gameShopEmbedDetails">
      <div className="gameShopEmbedSummary">
        <Text variant="body-sm/medium" color="text-muted">{t("V91tvy")}</Text>
        <div className="gameShopEmbedTitle">{icon && <img alt={first?.label ?? ""} src={icon} width={20} height={20} />}
          <Text variant="body-md/medium" lineClamp={1}>{sku.name}</Text></div>
        <Price sku={sku} storefront={storefront} />
      </div>
      <div className="gameShopEmbedActions">
        <Tooltip text={eligible ? undefined : t("IqlPbQ")}><Button variant={canBuy && eligible ? "secondary" : "brand"} fullWidth onClick={() => select({ skuId: sku.id })}>{t("KLBTgF")}</Button></Tooltip>
        {canBuy && eligible && <Button fullWidth onClick={() => select({ skuId: sku.id, action: "purchase" })}>
          {price?.amount === 0 ? t("Oxqca4") : price ? t("Xp5WTn", { price: billingMoney(price.amount, price.currency) }) : t("boqtTA")}
        </Button>}
        {canBuy && <Tooltip text={t("JCFN/y")}><Button aria-label={t("JCFN/y")} icon={GiftIcon} onClick={() => select({ skuId: sku.id, action: "gift" })} /></Tooltip>}
      </div>
    </div>
  </div>;
}

function ProductGrid({ storefront, products, select }: { storefront: Storefront; products: CommerceSKU[]; select: SelectItem }) {
  const id = storefront.application_id;
  const background = storeAssetURL(id, storefront.pages.find((page) => page.leaderboard?.background_image_asset_id)?.leaderboard?.background_image_asset_id, 1024);
  const logo = storeAssetURL(id, storefront.logo_asset_id ?? storefront.light_theme_logo_asset_id, 128);
  return <div className="gameShopMulti theme-dark">
    <div className="gameShopEmbedBackground" aria-hidden>{background && <img alt="" src={background} />}</div>
    <div className="gameShopEmbedHeader">{logo && <img alt="" src={logo} />}
      <Text variant="heading-sm/semibold" color="text-overlay-light" lineClamp={1}>{storefront.title}</Text>
      <Button variant="overlay-secondary" size="small" icon={ShopIcon} onClick={() => navigate(`/shop?tab=game-shops&applicationId=${id}`)}>{t("RSyoZu")}</Button>
    </div>
    <div className="gameShopEmbedGrid">{products.map((sku) => <ProductImage key={sku.id} storefront={storefront} sku={sku} select={select} />)}</div>
  </div>;
}
