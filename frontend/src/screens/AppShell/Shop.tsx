import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, EmptyState, Heading, Modal, Scroller, Spinner, Text, cx } from "@/components/common";
import { MarkdownNodes, parseEmbedDescription } from "@/markdown";
import { useShopCursor } from "@/views/settings/shopCursor";
import { useCurrentUser } from "@/stores";
import { navigate } from "@/router";
import { proxied } from "@/platform/native";
import { snowflake } from "@/utils/snowflake";
import { openUserProfileModal } from "@/views/profile/UserProfileModal";
import { ShopOrbBalance } from "@/views/gameProfile/commerce/HeaderActions";
import { collectHero, collectionSale, collectOffer, promotionActive, useShopPromotion } from "@/stores/shopPromotions";
import { useShopCollectionBlocks, type ShopBlockComponent } from "@/stores/marketing";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { daysUntil } from "@/stores/shopOffers";
import { billingSessionId } from "@/views/billing/data";
import { GameShop } from "@/views/gameProfile/commerce";
import { useHostingEnabled } from "@/stores/gameServerAccess";
import { GameServerShop } from "@/views/gameServers/GameServerShop";
import { gameShopTarget } from "@/views/gameProfile/commerce/gameShopTarget";
import { t } from "@/i18n";
import { ChevronSmallLeftIcon, ChevronSmallRightIcon, HeartIcon, ShopIcon } from "@/icons";
import {
  fetchOwnedCollectibles, fetchRelatedCollections, fetchShop, fetchShopCollection, shopImage,
  fetchShelf, fetchShopSelections, shopSelection, type ShopBlock, type ShopCategory, type ShopHit, type ShopTab,
} from "@/stores/actions/shop";
import { CollectionSale, CountdownBanner, FeaturedTiles, HostingBanner, ImmersiveBanner, WideBanner } from "./ShopBlocks";
import { openCollection, ShopCard, ShopOwnershipChange, type Selection } from "./ShopCard";
import { ShopCatalog, shopKinds, ShopNavigation } from "./ShopCatalog";
import { CollectCard } from "./ShopCollect";
import { useLightTheme } from "./NitroPerkCard";
import { marketingAction, themedAsset } from "./nitroPerks";
import { PartnerBlock } from "./ShopPartnerBlock";
import { ShopFeed } from "./ShopFeed";
import { ProductDetails, type DetailsProps } from "./ShopProductDetails";
import { ShopSearch } from "./ShopSearch";
import { useShopRequest } from "./useShopRequest";
import "./Shop.css";

function SearchDetails({ hit, ...props }: DetailsProps & { hit: ShopHit }) {
  const { data: category, loading, retry } = useShopRequest(useCallback(() => fetchShopCollection(hit.collectionId), [hit.collectionId]));
  const selection = category && shopSelection(category, hit.product.sku_id);
  if (selection) return <ProductDetails {...props} selection={selection} />;
  return <Modal title={hit.product.name} onClose={props.onClose}>
    {loading ? <Spinner /> : <div role="alert">{t("F8FvUy")} <Button variant="link" onClick={retry}>{t("+hivLW")}</Button></div>}
  </Modal>;
}

function LinkedProduct({ skuId, ...props }: DetailsProps & { skuId: string }) {
  const load = useCallback(async (signal: AbortSignal) => (await fetchShopSelections([skuId], signal)).get(skuId), [skuId]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 250);
    return () => clearTimeout(timer);
  }, []);
  const { data, loading, retry } = useShopRequest(ready ? load : null);
  if (!ready) return null;
  if (data) return <ProductDetails selection={data} {...props} />;
  return <Modal title={t("5upuqx")} onClose={props.onClose}>
    {loading ? <Spinner /> : <div role="alert">{t("F8FvUy")} <Button variant="link" onClick={retry}>{t("+hivLW")}</Button></div>}
  </Modal>;
}

function leavesSoon(category: ShopCategory) {
  const days = category.unpublished_at ? daysUntil(Date.parse(category.unpublished_at)) : NaN;
  return days <= 60 ? days : undefined;
}

function CatalogBanner({ category, onOpen }: { category: ShopCategory; onOpen?: () => void }) {
  const src = shopImage(category.catalog_banner_url) ?? shopImage(category.hero_banner_url), days = leavesSoon(category);
  return <div className="shop-banner">
    {src && <img className="shop-background" alt="" src={src} loading="lazy" />}
    <div><h2>{category.name}</h2>
      {category.summary && <p>{category.summary}</p>}
      {onOpen && <button className="shop-banner-link wc-focus-ring" aria-label={`${t("o1ol+T")}: ${category.name}`} onClick={onOpen}>
        <ChevronSmallRightIcon size="md" />
      </button>}
    </div>
    {days != null && <div className="shopBannerDays"><Text variant="body-xs/semibold">{days > 1 ? t("8gsP5M", { days }) : t("Bc13HF")}</Text></div>}
  </div>;
}

function useCollectOffer(categoryId: string, surface: "home" | "collection") {
  const offer = collectOffer(useShopPromotion(), categoryId);
  return offer && surface === "home" && offer.data.subtype === "TAKEOVER" && !promotionActive(offer) ? null : offer;
}

function Hero({ category, surface, action, onOpen }: { category: ShopCategory; surface: "home" | "collection"; action?: string; onOpen?: () => void }) {
  const sale = collectionSale(useShopPromotion(), category.sku_id);
  const offer = useCollectOffer(category.sku_id, surface);
  const changes = offer && collectHero(offer, surface);
  const src = shopImage(changes?.banner) ?? shopImage(category.hero_banner_url) ?? shopImage(category.catalog_banner_url);
  const logo = shopImage(category.hero_logo_url), summary = changes?.summary ?? category.summary;
  const takeover = offer?.data.subtype === "TAKEOVER" && surface === "home";
  const card = offer && <CollectCard offer={offer} condensed={takeover} />;
  const inside = takeover || surface === "collection";
  const banner = <div className="shop-banner shop-hero" data-collect={offer && inside || undefined}>
    {src && <img className="shop-background" alt="" src={src} loading="lazy" />}
    <div><div className="shopHeroCopy">
      {!takeover && leavesSoon(category) != null && <Text tag="span" variant="body-xs/semibold" color="none" className="textBadge shopBadge">{t("h/uBCR")}</Text>}
      <h2>{logo ? <img className="shop-hero-logo" alt={category.name} src={logo} /> : changes?.title ?? category.name}</h2>
      {logo && changes?.title && <Heading variant="heading-xxl/semibold" color="currentColor">{changes.title}</Heading>}
      {summary && <div className="shopHeroSummary">{changes?.summary ? <MarkdownNodes nodes={parseEmbedDescription(summary)} /> : summary}</div>}
      {onOpen && !sale && !takeover && <Button variant="overlay-primary" size="small" onClick={onOpen}>{action ?? t("xYKa1T")}</Button>}
    </div>{inside && card}</div>
    {sale && <CollectionSale collection={category} onShop={onOpen} />}
  </div>;
  return <>{banner}{!inside && card}
    {takeover && <div className="shopEligible"><h2>{t("Pla5Vk")}</h2>
      {onOpen && <Button variant="overlay-primary" size="small" onClick={onOpen}>{t("xYKa1T")}</Button>}</div>}</>;
}

function SaleTiles({ blocks }: { blocks: ShopBlockComponent[] }) {
  const light = useLightTheme(), reduced = useReducedMotion();
  return <section className="shop-related"><header><h2>{t("IXKfvy")}</h2></header>
    <div className="shopTiles">{blocks.map(({ id, surface }) => {
      const image = shopImage(themedAsset(surface.art, !light, reduced)), action = surface.button && marketingAction(surface.button);
      return <button key={id} type="button" className="shopTile wc-focus-ring" disabled={!action} onClick={action}>
        {image && <img src={image} alt="" loading="lazy" />}
        <Text tag="span" variant="heading-lg/semibold" color="currentColor">{surface.title}</Text>
        {surface.button?.copy && <span className="shopTileAction">{surface.button.copy}</span>}
      </button>;
    })}</div>
  </section>;
}

function CollectionEnd({ id }: { id: string }) {
  const promotion = useShopPromotion(), blocks = useShopCollectionBlocks();
  const data = promotion?.tenant_metadata?.collectibles;
  const sale = promotion && data?.type === "COLLECTION_SALE" && data.collection_id === id && data.show_upsell_blocks && promotionActive(promotion);
  return sale && blocks.length ? <SaleTiles blocks={blocks} /> : <RelatedCollections id={id} />;
}

interface ProductGridProps { owned?: Set<string>; open: (s: Selection) => void }

function useRail(content: unknown) {
  const rail = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ previous: false, next: false });
  useEffect(() => {
    const node = rail.current;
    if (!node) return;
    const measure = () => {
      const x = Math.abs(node.scrollLeft);
      const previous = x > 1, next = x + node.clientWidth < node.scrollWidth - 1;
      setPosition((old) => old.previous === previous && old.next === next ? old : { previous, next });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    node.addEventListener("scroll", measure);
    return () => { observer.disconnect(); node.removeEventListener("scroll", measure); };
  }, [content]);
  function scroll(direction: number) {
    const node = rail.current;
    if (!node || !node.firstElementChild) return;
    const style = getComputedStyle(node);
    const step = node.firstElementChild.clientWidth + Number.parseFloat(style.columnGap);
    node.scrollBy({ left: direction * step * (style.direction === "rtl" ? -1 : 1) });
  }
  const arrows = (position.previous || position.next) && <>
    <Button variant="icon-only" icon={ChevronSmallLeftIcon} aria-label={t("vgfxaA")} disabled={!position.previous} onClick={() => scroll(-1)} />
    <Button variant="icon-only" icon={ChevronSmallRightIcon} aria-label={t("XiOHRX")} disabled={!position.next} onClick={() => scroll(1)} />
  </>;
  return { rail, arrows };
}

function RelatedCollections({ id }: { id: string }) {
  const { data } = useShopRequest(useCallback(() => fetchRelatedCollections(id), [id]));
  const { rail, arrows } = useRail(data);
  if (!data?.length) return null;
  return <section className="shop-related">
    <header><h2>{t("EhRZ9o")}</h2>{arrows}</header>
    <div className="shop-drops" ref={rail}>{data.map((drop) => <button key={drop.id} className="wc-focus-ring"
      onClick={() => navigate(`/shop/collection/${drop.id}`)}><img alt={drop.name} src={drop.src} loading="lazy" /></button>)}</div>
  </section>;
}

function Shelf({ block, orbs, owned, open }: ProductGridProps & { block: ShopBlock; orbs: boolean }) {
  const ids = block.ranked_sku_ids?.join() ?? "";
  const { data, failed } = useShopRequest(useCallback((signal: AbortSignal) => fetchShelf(ids.split(","), signal), [ids]));
  const { rail, arrows } = useRail(data);
  if (!ids || failed || data?.length === 0) return null;
  const background = block.desktop_background_image, name = block.name ?? "";
  return <section className={cx("shop-shelf", background && "shop-shelf-art")} aria-busy={!data}>
    {background && <img className="shop-shelf-background" alt="" src={proxied(background)} />}
    <header>
      <h2 style={background ? { color: block.title_color ?? "#fff" } : undefined}>{name}</h2>{arrows}
      {block.show_button !== false && <Button size="small" variant={background ? "overlay-primary" : "secondary"}
        onClick={() => navigate("/shop?tab=catalog")}>{block.button_text ?? t("bc9RBE", { category_name: name })}</Button>}
    </header>
    <div className="shop-rail" ref={rail}>{data ? data.map((entry) => <ShopCard key={entry.product.sku_id} selection={entry} owned={owned} orbs={orbs} open={open} />) :
      ids.split(",").map((id) => <div key={id} className="shop-skeleton" />)}</div>
  </section>;
}

function CollectionPage({ id, owned, open }: ProductGridProps & { id: string }) {
  const state = useShopRequest(useCallback(() => fetchShopCollection(id), [id]));
  const category = state.data;
  const offer = useCollectOffer(id, "collection");
  const missing = !state.loading && !category;
  useEffect(() => {
    if (missing) navigate("/shop", { replace: true });
    else if (category?.is_orbs_exclusive) navigate("/shop?tab=orbs", { replace: true });
  }, [missing, category]);
  if (!category || category.is_orbs_exclusive) return <div className="shop-status"><Spinner /></div>;
  const hero = !!category.hero_banner_url;
  return <Scroller className="shop-scroll" type="auto">
    <div className="shop-collection">
      <div className={hero ? "shop-collection-hero" : "shop-collection-catalog"}>
        <nav className="shop-breadcrumb" aria-label={t("5upuqx")}>
          <button className="wc-focus-ring" onClick={() => navigate("/shop?tab=catalog")}>{t("xFcotU")}</button>
          <ChevronSmallRightIcon size="xs" /><span aria-current="page">{category.name}</span>
        </nav>
        {hero ? <Hero category={category} surface="collection" /> : <CatalogBanner category={category} />}
      </div>
      <div className="shop-collection-products">{offer && promotionActive(offer) && <h2 className="shopEligible">{t("Pla5Vk")}</h2>}<div className="shop-grid">
        {category.products.map((product) => <ShopCard key={product.sku_id} selection={{ product, category }} owned={owned} orbs={false} open={open} />)}
      </div></div>
      <CollectionEnd id={id} />
      <footer><h2>{t("Yr70c4")}</h2><div>{shopKinds.map(({ tab, label }) =>
        <Button key={tab} variant="secondary" onClick={() => navigate(`/shop?tab=${tab}`)}>{t(label)}</Button>)}</div></footer>
    </div>
  </Scroller>;
}

function SingleCollection({ category, orbs, owned, open }: ProductGridProps & { category: ShopCategory; orbs: boolean }) {
  return <Scroller className="shop-scroll" type="auto"><div className="shop-content">
    <Hero category={category} surface="home" />
    {category.products.length ? <div className="shop-grid">{category.products.map((product) => <ShopCard key={product.sku_id} selection={{ product, category }}
      owned={owned} orbs={orbs} open={open} />)}</div> : <EmptyState title={t("FVJt+8")} />}
  </div></Scroller>;
}

interface HomeProps extends ProductGridProps { orbs: boolean; blocks: ShopBlock[]; categories: ShopCategory[] }

function HomeBlock({ block, visible, immersive, watch, known, orbs, categories, owned, open }: HomeProps & {
  block: ShopBlock; visible: number; immersive: boolean; watch: React.RefObject<HTMLDivElement | null>; known: Map<string, Selection>;
}) {
  switch (block.type) {
    case 0: {
      const category = categories.find((entry) => entry.sku_id === block.category_sku_id);
      if (!category) return null;
      const name = block.name ?? category.name;
      const items = (block.ranked_sku_ids ?? []).flatMap((id) => known.get(id) ?? []);
      return <>
        <Hero surface="home" onOpen={() => orbs ? navigate("/quest-home") : openCollection(category)} action={orbs ? t("1CdL8d") : undefined}
          category={{ ...category, name, summary: block.summary ?? category.summary, hero_banner_url: block.hero_banner_url ?? category.hero_banner_url }} />
        {items.length > 0 && <div className="shop-rail" role="group" aria-label={t("HP8LNG")}>{items.map((entry) =>
          <ShopCard key={entry.product.sku_id} selection={entry} owned={owned} orbs={orbs} open={open} />)}</div>}
      </>;
    }
    case 1: return <FeaturedTiles tiles={block.subblocks ?? []} categories={categories} open={openCollection} />;
    case 2: return <ShopFeed block={block} orbs={orbs} visible={visible} owned={owned} known={known} open={open} />;
    case 3: return <WideBanner block={block} orbs={orbs} />;
    case 4: return <Shelf block={block} orbs={orbs} owned={owned} open={open} />;
    case 5: return <CountdownBanner block={block} visible={!immersive} />;
    case 6: return <div ref={watch}><ImmersiveBanner block={block} /></div>;
    case 9: return snowflake(block.application_id) ? <PartnerBlock block={block} applicationId={block.application_id} /> : null;
    case 12: return <HostingBanner block={block} />;
    default: return null;
  }
}

function Home({ blocks, ...props }: HomeProps) {
  const { categories } = props;
  const [visible, setVisible] = useState(12);
  const [immersive, setImmersive] = useState(true);
  const end = useRef<HTMLDivElement>(null), banner = useRef<HTMLDivElement>(null);
  const known = useMemo(() => new Map(categories.flatMap((category) => category.products.map((product) => [product.sku_id, { product, category }] as const))), [categories]);
  useEffect(() => {
    if (!end.current) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setVisible((count) => Math.min(36, count + 12)); }, { rootMargin: "200px" });
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [visible]);
  useEffect(() => {
    if (!banner.current) return;
    const observer = new IntersectionObserver(([entry]) => setImmersive(entry.intersectionRatio >= .33), { threshold: .33 });
    observer.observe(banner.current);
    return () => observer.disconnect();
  }, [blocks]);
  return <Scroller className="shop-scroll" type="auto"><div className="shop-content">
    {blocks.map((block, index) => <HomeBlock key={index} block={block} visible={visible} immersive={immersive} watch={banner} known={known} blocks={blocks} {...props} />)}
    <div ref={end} />
    {visible >= 36 && <footer className="shopFeedEnd"><h2>{t("Yr70c4")}</h2>
      <Button onClick={() => navigate("/shop?tab=catalog")}>{t("AfrvRD")}</Button></footer>}
  </div></Scroller>;
}

function Featured({ tab, collection, owned, open }: ProductGridProps & { tab: "home" | "orbs"; collection?: string }) {
  const { data, failed, retry } = useShopRequest(useCallback(() => fetchShop(tab), [tab]));
  const orbs = tab === "orbs";
  if (failed) return <div className="shop-status" role="alert"><strong>{t("i5SQ74")}</strong><span>{t("LuhKs2")}</span><Button onClick={retry}>{t("+hivLW")}</Button></div>;
  if (!data) return <div className="shop-status"><Spinner /></div>;
  const single = data.categories.find((category) => category.sku_id === collection);
  return single ? <SingleCollection category={single} orbs={orbs} owned={owned} open={open} /> :
    <Home blocks={data.blocks} categories={data.categories} orbs={orbs} owned={owned} open={open} />;
}

export function Shop({ search = "", collectionId, itemSkuId }: { search?: string; collectionId?: string; itemSkuId?: string }) {
  const account = useCurrentUser()?.id;
  const gameShop = !collectionId && gameShopTarget(search);
  if (gameShop) return <GameShop key={`${account}:${gameShop.applicationId ?? gameShop.guildId}`} {...gameShop} />;
  return <ShopSession key={`${account}:${billingSessionId()}`} account={account} search={search} collectionId={collectionId} itemSkuId={itemSkuId} />;
}

function ShopSession({ account, search, collectionId, itemSkuId }: { account?: string; search: string; collectionId?: string; itemSkuId?: string }) {
  const cursor = useShopCursor();
  const params = new URLSearchParams(search);
  const requested = params.get("tab");
  const filter = requested === "collabs" ? "collabs" : shopKinds.find((entry) => entry.tab === requested)?.type;
  const hosting = useHostingEnabled();
  const tab = collectionId || filter || requested === "catalog" ? "catalog" : requested === "orbs" ? "orbs" :
    hosting && requested === "game-servers" ? "game-servers" : "home";
  const category = params.get("category");
  const [query, setQuery] = useState("");
  const owned = useShopRequest(tab === "game-servers" ? null : fetchOwnedCollectibles);
  useEffect(() => {
    if (requested !== "catalog") setQuery("");
    if (!hosting && requested === "game-servers" && !collectionId) navigate("/shop", { replace: true });
  }, [collectionId, hosting, requested]);
  return <div className={cx("shell-shop", cursor?.className)} style={cursor?.style}>
    <header>
      <button className="shop-home wc-focus-ring" aria-label={t("5upuqx")} onClick={() => navigate("/shop")}><ShopIcon size="md" /></button>
      <ShopNavigation tab={tab} hosting={hosting} go={(id) => {
        setQuery(""); navigate(`/shop?tab=${id}`);
      }} />
      <ShopSearch query={query} submit={(value) => {
        setQuery(value);
        if (collectionId || tab !== "catalog") navigate("/shop?tab=catalog");
      }} />
      {account && <Button variant="icon-only" icon={HeartIcon} aria-label={t("7lZ31J")} onClick={() => openUserProfileModal(account, undefined, "wishlist")} />}
      <ShopOrbBalance />
    </header>
    {owned.failed && <div className="shop-warning" role="alert">{t("F8FvUy")}<Button variant="link" onClick={owned.retry}>{t("+hivLW")}</Button></div>}
    {tab === "game-servers" ? <GameServerShop search={search} /> :
      <ShopPage key={collectionId ?? search} owned={owned.data} onOwnershipChange={owned.retry} collectionId={collectionId}
        tab={tab} query={query} clearQuery={() => setQuery("")} initialType={filter} collection={snowflake(category) ? category : undefined} />}
    {itemSkuId && <LinkedProduct key={itemSkuId} skuId={itemSkuId} owned={owned.data} onOwnershipChange={owned.retry}
      onClose={() => navigate(`/shop${search}`, { replace: true })} />}
  </div>;
}

function ShopPage({ collectionId, owned, onOwnershipChange, tab, collection, ...catalog }: {
  collectionId?: string; owned?: Set<string>; onOwnershipChange: () => void; tab: ShopTab; collection?: string;
  query: string; clearQuery: () => void; initialType?: string;
}) {
  const [selection, open] = useState<Selection>();
  const modal = { owned, onOwnershipChange, onClose: () => open(undefined) };
  return <ShopOwnershipChange value={onOwnershipChange}>
    {collectionId ? <CollectionPage id={collectionId} owned={owned} open={open} /> : tab === "catalog" ?
      <ShopCatalog {...catalog} renderHit={(hit) => <ShopCard key={hit.product.sku_id} selection={hit} owned={owned} orbs={false} open={open} />}
        renderCategory={(category) => <section key={category.sku_id} aria-label={t("FNtLb3", { category: category.name })}>
          <CatalogBanner category={category} onOpen={() => openCollection(category)} />
          <div className="shop-grid">{category.products.map((product) => <ShopCard key={product.sku_id}
            selection={{ product, category }} owned={owned} orbs={false} open={open} />)}</div>
        </section>} /> : <Featured tab={tab} collection={collection} owned={owned} open={open} />}
    {selection && ("category" in selection ? <ProductDetails selection={selection} {...modal} /> : <SearchDetails hit={selection} {...modal} />)}
  </ShopOwnershipChange>;
}
