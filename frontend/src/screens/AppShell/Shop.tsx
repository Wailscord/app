import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, EmptyState, Heading, Modal, Scroller, Spinner, TextButton, cx } from "@/components/common";
import { useShopCursor } from "@/views/settings/shopCursor";
import { useCurrentUser } from "@/stores";
import { navigate } from "@/router";
import { proxied } from "@/platform/native";
import { snowflake } from "@/utils/snowflake";
import { openUserProfileModal } from "@/views/profile/UserProfileModal";
import { ShopOrbBalance } from "@/views/gameProfile/commerce/HeaderActions";
import { promotionActive, useShopPromotion } from "@/stores/shopPromotions";
import { useShopCollectionBlocks, type ShopBlockComponent } from "@/stores/marketing";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { billingSessionId } from "@/views/billing/data";
import { GameShop } from "@/views/gameProfile/commerce";
import { useHostingEnabled } from "@/stores/gameServerAccess";
import { GameServerShop } from "@/views/gameServers/GameServerShop";
import { gameShopTarget } from "@/views/gameProfile/commerce/gameShopTarget";
import { t } from "@/i18n";
import { HeartIcon, ShopIcon } from "@/icons";
import {
  fetchOwnedCollectibles, fetchRelatedCollections, fetchShop, fetchShopCollection, shopImage,
  fetchShelf, fetchShopSelections, shopSelection, type ShopBlock, type ShopCategory, type ShopHit, type ShopTab,
} from "@/stores/actions/shop";
import { CountdownBanner, FeaturedTiles, HostingBanner, ImmersiveBanner, ShopTileCard, WideBanner } from "./ShopBlocks";
import { openCollection, ShopCard, ShopFailure, ShopOwnershipChange, ShopSkeleton, type Selection } from "./ShopCard";
import { ShopCatalog, shopKinds, ShopNavigation } from "./ShopCatalog";
import { Carousel } from "./Carousel";
import { CatalogBanner, ShopHero, useCollectOffer } from "./ShopHero";
import { useLightTheme } from "./NitroPerkCard";
import { marketingAction, themedAsset } from "./nitroPerks";
import { PartnerBlock } from "./ShopPartnerBlock";
import { ShopFeed } from "./ShopFeed";
import { ProductDetails, type DetailsProps } from "./ShopProductDetails";
import { ShopSearch } from "./ShopSearch";
import { useShopRequest } from "./useShopRequest";
import "./Shop.css";

function SearchDetails({ hit, ...props }: DetailsProps & { hit: ShopHit & { variantId?: string } }) {
  const { data: category, loading, retry } = useShopRequest(useCallback(() => fetchShopCollection(hit.collectionId), [hit.collectionId]));
  const selection = category && shopSelection(category, hit.variantId ?? hit.product.sku_id);
  if (selection) return <ProductDetails {...props} selection={selection} />;
  return <Modal title={hit.product.name} onClose={props.onClose}>
    {loading ? <Spinner /> : <div role="alert">{t("F8FvUy")} <TextButton onClick={retry}>{t("+hivLW")}</TextButton></div>}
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
    {loading ? <Spinner /> : <div role="alert">{t("F8FvUy")} <TextButton onClick={retry}>{t("+hivLW")}</TextButton></div>}
  </Modal>;
}

function SaleTiles({ blocks }: { blocks: ShopBlockComponent[] }) {
  const light = useLightTheme(), reduced = useReducedMotion();
  return <section className="shop-related"><Heading level={2} variant="heading-lg/semibold">{t("IXKfvy")}</Heading>
    <div className="shopTiles">{blocks.map(({ id, surface }) => {
      const image = shopImage(themedAsset(surface.art, !light, reduced)), action = surface.button && marketingAction(surface.button);
      return <ShopTileCard key={id} image={image} title={surface.title} cta={surface.button?.copy} onOpen={action} />;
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

function RelatedCollections({ id }: { id: string }) {
  const { data } = useShopRequest(useCallback(() => fetchRelatedCollections(id), [id]));
  if (!data?.length) return null;
  return <section className="shop-related">
    <Heading level={2} variant="heading-lg/semibold">{t("EhRZ9o")}</Heading>
    <Carousel step="item">{data.map((drop) => <ShopTileCard key={drop.id} className="shopTile-carousel" image={drop.src} label={t("frSHlf", { destination: drop.name })}
      onOpen={() => navigate(`/shop/collection/${drop.id}`)} />)}</Carousel>
  </section>;
}

function Shelf({ block, orbs, owned, open }: ProductGridProps & { block: ShopBlock; orbs: boolean }) {
  const ids = block.ranked_sku_ids?.join() ?? "";
  const { data, failed } = useShopRequest(useCallback((signal: AbortSignal) => fetchShelf(ids.split(","), signal), [ids]));
  if (!ids || failed || data?.length === 0) return null;
  const background = block.desktop_background_image, name = block.name ?? "";
  return <section className={cx("shop-shelf", background && "shop-shelf-art")} aria-busy={!data}>
    {background && <img className="shop-shelf-background" alt="" src={proxied(background)} />}
    <header>
      <Heading level={2} variant="heading-lg/semibold" style={background ? { color: block.title_color ?? "#fff" } : undefined}>{name}</Heading>
      {block.show_button !== false && <Button variant={background ? "overlay-primary" : "secondary"}
        onClick={() => navigate("/shop?tab=catalog")}>{block.button_text ?? t("bc9RBE", { category_name: name })}</Button>}
    </header>
    <Carousel>{data ? data.map((entry) => <ShopCard key={entry.product.sku_id} selection={entry} owned={owned} orbs={orbs} open={open} />) :
      ids.split(",").map((id) => <ShopSkeleton key={id} />)}</Carousel>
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
          <span aria-hidden>/</span><span aria-current="page">{category.name}</span>
        </nav>
        {hero ? <ShopHero category={category} surface="collection" /> : <CatalogBanner category={category} />}
      </div>
      <div className="shop-collection-products">{offer && promotionActive(offer) && <Heading level={2} variant="heading-lg/semibold" className="shopEligible">{t("Pla5Vk")}</Heading>}<div className="shop-grid">
        {category.products.map((product) => <ShopCard key={product.sku_id} selection={{ product, category }} owned={owned} orbs={false} open={open} />)}
      </div></div>
      <CollectionEnd id={id} />
      <footer><Heading level={2} variant="heading-sm/semibold">{t("Yr70c4")}</Heading><div>{shopKinds.map(({ tab, label }) =>
        <Button key={tab} variant="secondary" onClick={() => navigate(`/shop?tab=${tab}`)}>{t(label)}</Button>)}</div></footer>
    </div>
  </Scroller>;
}

function SingleCollection({ category, orbs, owned, open }: ProductGridProps & { category: ShopCategory; orbs: boolean }) {
  return <Scroller className="shop-scroll" type="auto"><div className="shop-content">
    <div className="shopBlock"><ShopHero category={category} surface="home" /></div>
    <div className="shopBlock">{category.products.length ? <div className="shop-grid">{category.products.map((product) => <ShopCard key={product.sku_id} selection={{ product, category }}
      owned={owned} orbs={orbs} open={open} />)}</div> : <EmptyState title={t("FVJt+8")} />}</div>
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
      return <ShopHero surface="home" orbs={orbs} title={block.title} onOpen={() => orbs ? navigate("/quest-home") : openCollection(category)} action={orbs ? t("1CdL8d") : undefined}
        category={{ ...category, name, summary: block.summary ?? category.summary, hero_banner_url: block.hero_banner_url ?? category.hero_banner_url }}>
        {items.length > 0 && <Carousel label={t("HP8LNG")}>{items.map((entry) =>
          <ShopCard key={entry.product.sku_id} selection={entry} owned={owned} orbs={orbs} open={open} />)}</Carousel>}
      </ShopHero>;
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
    {blocks.map((block, index) => <div key={index} className="shopBlock"><HomeBlock block={block} visible={visible} immersive={immersive} watch={banner} known={known} blocks={blocks} {...props} /></div>)}
    <div ref={end} />
    {visible >= 36 && <footer className="shopFeedEnd"><Heading level={2} variant="heading-sm/semibold">{t("Yr70c4")}</Heading>
      <Button fullWidth onClick={() => navigate("/shop?tab=catalog")}>{t("AfrvRD")}</Button></footer>}
  </div></Scroller>;
}

function Featured({ tab, collection, owned, open }: ProductGridProps & { tab: "home" | "orbs"; collection?: string }) {
  const { data, failed, retry } = useShopRequest(useCallback(() => fetchShop(tab), [tab]));
  const orbs = tab === "orbs";
  if (failed) return <ShopFailure retry={retry} />;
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
    {owned.failed && <div className="shop-warning" role="alert">{t("F8FvUy")}<TextButton textVariant="body-sm/medium" onClick={owned.retry}>{t("+hivLW")}</TextButton></div>}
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
