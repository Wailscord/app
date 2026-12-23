import { useEffect, useRef, useState } from "react";
import { Button, ContextMenu, MenuItem, Modal, Popout, Spinner, TabBar } from "@/components/common";
import { ChevronSmallDownIcon, CheckmarkSmallIcon, OrbsIcon, TagIcon } from "@/icons";
import { getLocale, t, tx } from "@/i18n";
import { storeAssetURL } from "@/utils/cdn";
import { navigate } from "@/router";
import { api } from "@/stores/actions/messages";
import { fetchShopProduct, type ShopProduct } from "@/stores/actions/shop";
import { useMyWishlist } from "@/stores/actions/wishlist";
import { ShopPurchaseActions } from "@/screens/AppShell/shopCheckout";
import { ShopPreview } from "@/screens/AppShell/ShopPreview";
import { billingMoney } from "@/views/billing/data";
import { WishlistButton } from "@/views/profile/WishlistButton";
import type { GameRecord } from "@/discord/games";
import { GameCommerceCheckout } from "./Checkout";
import { GameGift } from "./GameGift";
import { GameCommerceOrbsCheckout } from "./OrbsCheckout";
import { ProductPresentation } from "./ProductPresentation";
import { ShopLayout } from "./ShopLayout";
import { isApplicationInTestMode, useApplicationTestMode } from "@/stores/testMode";
import { commerceAccount, guardCheckout, ownsSKU, promotionActive, storefrontPageForSKU, storefrontPrice, type CommerceSKU, type Storefront } from "./data";
import { assertOrbOffer, fetchGameRecommendations, loadCommerceConfig, loadCommerceListing, loadStorefront, productPricing, useCommerceStore, useGameStorefront, useStorefrontConfig } from "./store";
import { gameOrbOffer } from "./offers";
import { OrbOrFiat } from "./OrbOrFiat";
import { ProductPurchase } from "./ProductPurchase";
import { useEmbedSelection } from "@/views/sdkTools/embedSelection";
import type { GameShopTarget } from "./gameShopTarget";
import { GameCommerceHeaderActions } from "./HeaderActions";
import "./commerce.css";
export { GameCommerceHeaderActions };

const DAY = 86_400_000;
export function useGameCommerceAvailable(game: GameRecord): boolean { return useGameStorefront(game).applicationId !== null; }
function ItemImage({ sku }: { sku: CommerceSKU }) {
  const asset = sku.tenant_metadata?.social_layer?.card_image_asset_id ?? sku.thumbnail_asset_id;
  const src = storeAssetURL(sku.application_id, asset, 512);
  return src ? <img className="gameCommerceItemImage" src={src} alt="" loading="lazy" /> : <div className="gameCommerceItemImage gameCommerceItemNoImage" />;
}
export function GameCommerceTabLabel({ game, selectedPageIndex, onSelectPage }: { game: GameRecord; selectedPageIndex: number; onSelectPage: (index: number) => void }) {
  const { resource } = useGameStorefront(game);
  const storefront = resource?.value;
  const [shown, setShown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const promotion = Object.values(storefront?.promotions ?? {}).some((entry) => entry.flavor === "nitro" && promotionActive(entry));
  const pages = storefront?.pages ?? [];
  const label = <><span>{t("apFNLU")}</span>{pages.length > 1 && <ChevronSmallDownIcon width={16} height={16} />}</>;
  const hover = (open: boolean) => { clearTimeout(timer.current); timer.current = setTimeout(() => setShown(open), 100); };
  return <Popout shouldShow={shown && pages.length > 1} onRequestOpen={() => setShown(true)} onRequestClose={() => setShown(false)} position="bottom" align="left"
    renderPopout={({ closePopout }) => <div onMouseEnter={() => hover(true)} onMouseLeave={() => hover(false)} onClick={(event) => event.stopPropagation()}>
      <ContextMenu inline onClose={closePopout} aria-label={t("J3/JCl")}>{pages.map((page, index) => <MenuItem key={index} id={`game-commerce-page-${index}`}
        label={page.title?.trim() || t("IGMs8S", { pageNumber: index + 1 })} color={index === selectedPageIndex ? "brand" : "default"}
        icon={index === selectedPageIndex ? CheckmarkSmallIcon : undefined} action={() => { onSelectPage(index); closePopout(); }} />)}</ContextMenu>
    </div>}>
    <span className="gameCommerceTabLabel" onMouseEnter={() => hover(true)} onMouseLeave={() => hover(false)}
      onKeyDown={(event) => { if (pages.length > 1 && event.key === "ArrowDown") { event.preventDefault(); setShown(true); } }} aria-haspopup={pages.length > 1 ? "menu" : undefined}>
      {promotion && <TagIcon width={20} height={20} className="gameCommercePromotionTag" aria-hidden="true" />}{label}
    </span>
  </Popout>;
}
export function ProductCard({ storefront, skuId, onOpen, bundleContent = false }: { storefront: Storefront; skuId: string; onOpen: (id: string) => void; bundleContent?: boolean }) {
  useCommerceStore((state) => state.v);
  const state = useCommerceStore.getState();
  const cached = state.listings.get(skuId);
  const listing = cached?.sku.application_id === storefront.application_id ? cached : undefined;
  const picking = useEmbedSelection(bundleContent ? undefined : listing?.sku);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (listing) return;
    let active = true;
    loadCommerceListing(storefront.application_id, skuId).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Unable to load item."); });
    return () => { active = false; };
  }, [storefront.application_id, skuId, attempt, listing]);
  if (!listing) return <div className="gameCommerceProductState">{error ? <><div role="alert">{error}</div><Button onClick={() => { setError(""); setAttempt(attempt + 1); }}>{t("w3ND8L")}</Button></> : <Spinner />}</div>;
  const sku = listing.sku;
  const pricing = productPricing(storefront, sku.id);
  const price = storefrontPrice(pricing, sku);
  const expires = Date.parse(sku.tenant_metadata?.social_layer?.expires_at ?? "");
  const days = Math.max(Math.trunc((expires - Date.now()) / DAY), 1);
  const former = sku.price && price && sku.price.currency === price.currency && sku.price.amount > price.amount ? sku.price : undefined;
  const offer = gameOrbOffer(storefront, sku, pricing);
  const off = former && price ? Math.round((1 - price.amount / former.amount) * 100) : 0;
  const product = <button className="gameCommerceProduct wc-focus-ring" onClick={picking ? picking.toggle : () => onOpen(skuId)}
    disabled={picking?.disabled} aria-pressed={picking?.selected} aria-haspopup={picking ? undefined : "dialog"}>
    {picking && <span className="gameShopSelection">{picking.selected && <CheckmarkSmallIcon size="sm" />}</span>}
    <ItemImage sku={sku} /><span className="gameCommerceProductInfo"><strong>{sku.name}</strong>
      <span>{!(sku.flags & 4) && !isApplicationInTestMode(sku.application_id) ? t("RWouSQ") : price && offer ? <OrbOrFiat orbs={offer.amount} fiat={billingMoney(price.amount, price.currency)} /> : price && <>{off > 0 && off < 100 && <span className="gameCommerceChip">{t("4C4nNA", { percentage: off })}</span>} {billingMoney(price.amount, price.currency)}</>}</span>
      {!!sku.orbs_reward && <span className="gameCommerceOrbs">{tx("GiVd2Q", { orbCount: sku.orbs_reward, orbIconHook: (_children, key) => <OrbsIcon key={key} size="xs" />, $b: (children, key) => <b key={key}>{children}</b> })}</span>}
      {days <= 3 && <span className="gameCommerceChip" data-deadline>{t("PWw4Vp", { days })}</span>}
      {Object.values(storefront.promotions ?? {}).filter((entry) => promotionActive(entry) && entry.pdp?.label && pricing?.sku_price_map[sku.id]?.storefront_promotion_ids?.includes(entry.id)).map((entry) => <span className="gameCommerceItemPromotion" key={entry.id}>{entry.pdp?.label}</span>)}
    </span>
  </button>;
  if (bundleContent) return product;
  return <div className="gameCommerceCard">
    {product}
    {!picking && <WishlistButton className="gameCommerceCardHeart" skuId={sku.id} productName={sku.name} hiddenUntilHover />}
  </div>;
}
function ProductDetails({ storefront, skuId, onClose, onCheckout, onOrbs, onViewItem }: { storefront: Storefront; skuId: string; onClose: () => void; onCheckout: (gift: boolean) => void; onOrbs: () => void; onViewItem: (id: string) => void }) {
  useCommerceStore((state) => state.v);
  const state = useCommerceStore.getState();
  const cached = state.listings.get(skuId);
  const listing = cached?.sku.application_id === storefront.application_id ? cached : undefined;
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    loadCommerceListing(storefront.application_id, skuId).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Unable to load item."); });
    return () => { active = false; };
  }, [storefront.application_id, skuId]);
  const sku = listing?.sku;
  const owned = sku?.type !== 3 && ownsSKU(state.entitlements.get(storefront.application_id) ?? [], skuId, commerceAccount().account,
    Date.now(), isApplicationInTestMode(storefront.application_id));
  if (!listing || !sku) return <Modal title={t("pfChQr")} onClose={onClose} size="large">
    {error ? <div role="alert">{error}</div> : <Spinner />}
  </Modal>;
  const available = !!(sku.flags & 4) || isApplicationInTestMode(sku.application_id);
  const bundle = sku.bundled_sku_ids?.map((id) => <ProductCard key={id} storefront={storefront} skuId={id} onOpen={onViewItem} bundleContent />);
  return <ProductPresentation storefront={storefront} listing={listing} onClose={onClose} bundle={bundle}>
    {error && <div role="alert">{error}</div>}
    <ProductPurchase storefront={storefront} sku={sku} available={available} owned={owned} onClose={onClose} onCheckout={onCheckout} onOrbs={onOrbs} />
  </ProductPresentation>;
}
export function GameShop({ applicationId, guildId, ...page }: GameShopTarget) {
  const config = useStorefrontConfig();
  const id = applicationId ?? config?.value?.storefronts.findLast((entry) => entry.guild_id === guildId)?.application_id;
  if (id) return <ResolvedShop applicationId={id} {...page} />;
  return <div className="gameCommerceState">{!config || config.state === "loading" ? <Spinner /> :
    <><h3>{t("OvBwPV")}</h3><Button onClick={() => void loadCommerceConfig(true)}>{t("w3ND8L")}</Button></>}</div>;
}
function ResolvedShop({ applicationId, pageIndex, skuId }: GameShopTarget & { applicationId: string }) {
  const { resource } = useGameStorefront(applicationId);
  const storefront = resource?.value;
  const pages = storefront?.pages ?? [];
  const listedPage = skuId && storefront ? storefrontPageForSKU(storefront, skuId) : -1;
  const index = listedPage >= 0 ? listedPage : pages[pageIndex] ? pageIndex : 0;
  const home = () => navigate("/shop");
  return <div className="shell-shop gameShop">
    <header>
      <h1><button className="wc-focus-ring" onClick={home}>{storefront?.title || t("apFNLU")}</button></h1>
      {pages.length > 1 && <TabBar items={pages.map((page, i) => ({ id: String(i), label: page.title || t("IGMs8S", { pageNumber: i + 1 }) }))}
        selected={String(index)} aria-label={t("apFNLU")} onSelect={(id) => navigate(`/shop?tab=game-shops&applicationId=${applicationId}&pageIndex=${id}`)} />}
      <div className="gameShopActions"><GameCommerceHeaderActions game={applicationId} /></div>
    </header>
    <GameCommerce game={applicationId} pageIndex={index} initialSkuId={listedPage >= 0 ? skuId : undefined} />
  </div>;
}

export function GameCommerce({ game, pageIndex, initialSkuId }: {
  game: GameRecord | string; pageIndex: number; initialSkuId?: string;
}) {
  const { applicationId, resource, config, account } = useGameStorefront(game);
  const generation = useCommerceStore((state) => state.generation);
  const storefront = resource?.value;
  if (!account) return null;
  let catalog;
  if (config?.state === "error") catalog = <div className="gameCommerceState"><p role="alert">{config.error}</p><Button onClick={() => void loadCommerceConfig(true)}>{t("w3ND8L")}</Button></div>;
  else if (!applicationId || resource?.state === "loading" || !resource) catalog = <div className="gameCommerceState"><Spinner /></div>;
  else if (resource.state === "error" || !storefront) catalog = <div className="gameCommerceState"><h3>{t("OvBwPV")}</h3><p role="alert">{resource.error ?? t("Sy7D+/")}</p><Button onClick={() => void loadStorefront(applicationId, true)}>{t("w3ND8L")}</Button></div>;
  else catalog = <StorefrontView key={`${account}:${generation}:${storefront.id}:${pageIndex}:${initialSkuId ?? ""}`} storefront={storefront} pageIndex={pageIndex} initialSkuId={initialSkuId} />;
  return <div className="gameCommerceView">{catalog}</div>;
}
export interface ProductSelection { skuId: string; action?: "purchase" | "gift" | "orbs" }
export function ProductDialog({ storefront, selection, select, giftRecipientId }: {
  storefront: Storefront; selection: ProductSelection; select: (next?: ProductSelection) => void; giftRecipientId?: string;
}) {
  const { skuId, action } = selection;
  const applicationId = storefront.application_id;
  const close = () => select();
  if (action === "orbs") return <GameCommerceOrbsCheckout applicationId={applicationId} skuId={skuId} assertOffer={() => assertOrbOffer(storefront, skuId)} onClose={close} />;
  const giftSku = action === "gift" ? storefront.store_listings?.find(({ sku }) => sku.id === skuId)?.sku : undefined;
  if (giftSku) return <GameGift key={skuId} applicationId={applicationId} sku={giftSku} pricing={storefront.storefront_pricing} recipientId={giftRecipientId} onClose={close} />;
  if (action) return <GameCommerceCheckout key={`${skuId}:${action}`} applicationId={applicationId} skuId={skuId} gift={action === "gift"}
    giftRecipientId={action === "gift" ? giftRecipientId : undefined} onClose={close} />;
  return <ProductDetails key={skuId} storefront={storefront} skuId={skuId} onClose={close}
    onCheckout={(gift) => select({ skuId, action: gift ? "gift" : "purchase" })}
    onOrbs={() => select({ skuId, action: "orbs" })} onViewItem={(id) => select({ skuId: id })} />;
}
function StorefrontView({ storefront, pageIndex, initialSkuId }: { storefront: Storefront; pageIndex: number; initialSkuId?: string }) {
  const [selection, setSelection] = useState<ProductSelection | undefined>(() => initialSkuId ? { skuId: initialSkuId } : undefined);
  const template = useStorefrontConfig()?.value?.game_shop_template;
  const testing = useApplicationTestMode(() => isApplicationInTestMode(storefront.application_id));
  const index = Number.isInteger(pageIndex) && pageIndex >= 0 && pageIndex < storefront.pages.length ? pageIndex : 0;
  const page = storefront.pages[index];
  if (!page) return null;
  const product = (skuId: string) => <ProductCard key={skuId} storefront={storefront} skuId={skuId} onOpen={(id) => setSelection({ skuId: id })} />;
  const catalog = <><div className="gameCommerceGrid">{page.sku_ids.map(product)}</div>
    {page.sections?.map((section, sectionIndex) => <section key={sectionIndex}>{section.title && <h2>{section.title}</h2>}<div className="gameCommerceGrid">{section.sku_ids.map(product)}</div></section>)}</>;
  const background = storeAssetURL(storefront.application_id, page.leaderboard?.background_image_asset_id, 2048);
  return <div className="gameCommerceStorefront">
    {background && <img className="gameCommerceBackground" src={background} alt="" />}
    {Object.values(storefront.promotions ?? {}).filter((entry) => promotionActive(entry) && entry.storefront?.header_text).map((entry) => <div className="gameCommercePromotion" key={entry.id}><TagIcon width={20} height={20} />{entry.storefront?.header_text}</div>)}
    <section className="gameCommerceCatalog">
      {template && !testing ? <ShopLayout template={template} applicationId={storefront.application_id} pageIndex={index} product={product} fallback={catalog} /> : catalog}
    </section>
    {selection && <ProductDialog storefront={storefront} selection={selection} select={setSelection} />}
  </div>;
}
export function GameCommerceOverview({ game, onOpen, onClose }: { game: GameRecord; onOpen: () => void; onClose: () => void }) {
  const { resource, account, applicationId } = useGameStorefront(game);
  const generation = useCommerceStore((state) => state.generation);
  if (!account) return null;
  return <div className="gameCommerceOverview" key={`${account}:${generation}:${game.id}`}>
    {applicationId && <GameRecommendations applicationId={applicationId} storefront={resource?.value} onOpen={onOpen} />}
    {game.shop_collection_ids?.[0] && <LegacyCollection collectionId={game.shop_collection_ids[0]} onClose={onClose} />}
  </div>;
}
function GameRecommendations({ applicationId, storefront, onOpen }: { applicationId: string; storefront?: Storefront; onOpen: () => void }) {
  const wishlistVersion = useMyWishlist((state) => state.version);
  const [items, setItems] = useState<CommerceSKU[]>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [selection, setSelection] = useState<ProductSelection>();
  useEffect(() => {
    let active = true;
    fetchGameRecommendations(applicationId).then((value) => {
      if (!active) return;
      setError("");
      setItems(value);
    }, (reason) => { if (active) setError(reason instanceof Error ? reason.message : "Unable to load recommendations."); });
    return () => { active = false; };
  }, [applicationId, attempt, wishlistVersion]);
  if (items?.length === 0 && !selection && !error) return null;
  const promotion = Object.values(storefront?.promotions ?? {})[0];
  return <section><header><h2>{t("WDdlUb")}</h2><Button variant="link" onClick={onOpen}>{t("budhsM")}</Button></header>
    {promotion?.flavor === "nitro" && promotionActive(promotion) && promotion.storefront?.header_text && <div className="gameCommercePromotion"><TagIcon width={20} height={20} />{promotion.storefront.header_text}</div>}
    {error ? <div role="alert">{error}<Button onClick={() => { setError(""); setAttempt(attempt + 1); }}>{t("w3ND8L")}</Button></div> : !items || !storefront ? <Spinner /> :
      <div className="gameCommerceGrid" role="group" aria-label={t("kocF+6")}>{items.map((sku) => <ProductCard key={sku.id} storefront={storefront} skuId={sku.id} onOpen={(skuId) => setSelection({ skuId })} />)}</div>}
    {selection && storefront && <ProductDialog storefront={storefront} selection={selection} select={setSelection} />}
  </section>;
}
function LegacyCollection({ collectionId, onClose }: { collectionId: string; onClose: () => void }) {
  const [products, setProducts] = useState<ShopProduct[]>();
  const [selection, setSelection] = useState<ShopProduct>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const scope = commerceAccount();
    let active = true;
    api<{ products: { skus: { id: string }[] }[] }>("GET", `/storefront/collections/${collectionId}`, undefined, { locale: [getLocale()], include_pricing: ["true"], with_bundled_skus: ["true"] }).then(async (collection) => {
      guardCheckout(scope);
      if (!Array.isArray(collection?.products) || collection.products.some((product) => !Array.isArray(product.skus))) throw new Error("Discord did not return this collection.");
      const skus = collection.products.flatMap((product) => product.skus.map((sku) => sku.id));
      const items = await Promise.all(skus.map(fetchShopProduct));
      guardCheckout(scope);
      if (active) setProducts(items);
    }).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Unable to load collection."); });
    return () => { active = false; };
  }, [collectionId, attempt]);
  if (products?.length === 0) return null;
  return <section><header><h2>{t("5DYPT8")}</h2><Button variant="link" onClick={() => { onClose(); navigate("/shop?tab=catalog"); }}>{t("budhsM")}</Button></header>
    {error ? <div role="alert">{error}<Button onClick={() => { setError(""); setAttempt(attempt + 1); }}>{t("w3ND8L")}</Button></div> : !products ? <Spinner /> :
      <div className="gameCommerceGrid">{products.map((product) => <button key={product.sku_id} className="gameCommerceProduct wc-focus-ring" onClick={() => setSelection(product)}><ShopPreview product={product} active={false} /><strong>{product.name}</strong></button>)}</div>}
    {selection && <Modal title={selection.name} onClose={() => setSelection(undefined)}><ShopPreview product={selection} active /><p>{selection.summary}</p><ShopPurchaseActions product={selection} /></Modal>}
  </section>;
}
