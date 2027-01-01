import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, ContextMenu, EmptyState, Heading, MenuGroup, MenuItem, MenuRadioItem, Modal, Popout, Scroller, Spinner, Text } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { Guild } from "@/discord/types";
import { ArrowsUpDownIcon, ChevronSmallRightIcon, GiftIcon, LinkIcon, MoreHorizontalIcon, ShopIcon, SubscriptionIcon } from "@/icons";
import { t, tx, type MessageKey } from "@/i18n";
import { proxied } from "@/platform/native";
import { channelPath, navigate, type Route } from "@/router";
import { useShopRequest } from "@/screens/AppShell/useShopRequest";
import { gifAutoPlay, useCan, useCurrentUser, useGuild, useMember, useMemberColor, useUserSetting, useUserStore } from "@/stores";
import { canViewGuildContent, useAccess } from "@/stores/channelAccess";
import { isJoinedGuild } from "@/stores/guild";
import { DiscoveryContent, useDiscoveryContentDismissed } from "@/stores/discovery";
import { useLurkingStore } from "@/stores/lurking";
import { useRolePreview } from "@/stores/rolePreview";
import { displayName, guildIconURL, Permissions } from "@/utils";
import { billingMoney } from "../billing/data";
import { GameCommerceCheckout } from "../gameProfile/commerce/Checkout";
import { copyText } from "../menus/shared";
import { RoleStorefront, RoleSubscriptionsPage, storeAssetURL } from "../roleSubscriptions";
import { loadServerShop, serverShopFeatures, sortedProducts, type GuildProduct, type ProductSort, type ServerShopSettings } from "./data";
import { ProductBanner, ProductContents, ProductDownload } from "./ProductBenefits";
import { shopPreviewAvailable } from "./preview";
import { ShopPreviewContent, ShopPreviewHero, ShopPreviewNotice, ShopPreviewTab } from "./ServerShopPreview";
import { serverPurchase, type ServerPurchase } from "./purchase";
import { invalidateProductPreview } from "./embeds";

export function ShopCover({ settings }: { settings: ServerShopSettings }) {
  const cover = settings.cover_image_asset;
  const reduced = useReducedMotion();
  const animate = useUserSetting(gifAutoPlay);
  const [failed, setFailed] = useState(false);
  if (cover?.application_id) return <img alt="" src={storeAssetURL(cover.application_id, cover, 1024)} />;
  const poster = proxied("https://cdn.discordapp.com/assets/server_products/storefront/default-header.png");
  return !reduced && animate && !failed ? <video muted autoPlay loop playsInline aria-hidden poster={poster}
    src={proxied("https://cdn.discordapp.com/assets/server_products/storefront/default-header.mov")} onError={() => setFailed(true)} /> :
    <img alt="" src={poster} />;
}

function Hero({ guild, account, settings }: { guild: Guild; account: string; settings: ServerShopSettings }) {
  const user = useCurrentUser();
  const member = useMember(guild.id, account);
  const color = useMemberColor(guild.id, account);
  const [expanded, expand] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);
  const description = settings.description?.trim() || t("NY/FIW");
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setOverflow(node.scrollHeight > node.clientHeight));
    observer.observe(node);
    return () => observer.disconnect();
  }, [description]);
  return <section className="serverShopHero">
    <img className="serverShopIcon" alt="" src={guildIconURL(guild, 64) ?? proxied("https://cdn.discordapp.com/assets/server_products/storefront/default-guild-icon.png")} />
    <div><Heading level={2} variant="heading-xl/semibold" lineClamp={2}>{t("NZeik9", { guildName: guild.name })}</Heading>
      <p>{tx("7JwrlH", { username: displayName(user, member), usernameHook: (children, key) => <span key={key} style={{ color: color?.color }}>{children}</span> })}</p>
      <p ref={ref}>{description}</p>
      {overflow && <button className="wc-focus-ring" onClick={() => expand(true)}><Text tag="span" variant="body-sm/medium" color="text-strong">{t("J4cw1q")}</Text><ChevronSmallRightIcon size="xs" /></button>}
    </div>
    <ShopCover settings={settings} />
    {expanded && <Modal title={t("xPum5Q")} aria-label={t("D98gRz")} onClose={() => expand(false)}
      footer={<Button onClick={() => expand(false)}>{t("wdo1oB")}</Button>}>{description}</Modal>}
  </section>;
}

const sorts: Record<ProductSort, MessageKey> = { 1: "uOU7P1", 2: "WWIr54", 3: "WlSInQ", 4: "5tzSRP" };
const order: ProductSort[] = [4, 2, 3, 1];
function Sort({ sort, change, initial }: { sort: ProductSort; change: (sort: ProductSort) => void; initial: ProductSort }) {
  return <Popout position="bottom" align="left" renderPopout={({ closePopout }) =>
    <ContextMenu inline onClose={closePopout} aria-label={t("4jfWTK")}>
      <MenuGroup label={t("mBvLev")}>{order.map((id) => <MenuRadioItem key={id} id={String(id)} label={t(sorts[id])} checked={id === sort} action={() => change(id)} />)}</MenuGroup>
      <MenuGroup><MenuItem id="reset-all" label={t("3b//lO")} action={() => change(initial)} /></MenuGroup>
    </ContextMenu>}>
    <Button className="serverShopSort" variant="secondary" icon={ArrowsUpDownIcon} aria-haspopup="menu">{t(sorts[sort])}</Button>
  </Popout>;
}

function productType(item: GuildProduct) {
  if (item.attachments_count) return t(item.role_id ? "ih4QMU" : "DWYJua");
  return item.role_id ? t("o9xphc") : "";
}
function price(item: GuildProduct) {
  return item.price ? billingMoney(item.price.amount, item.price.currency) : t("4uLhAp");
}
function Action({ item, buy, disabled }: { item: GuildProduct; buy: (item: GuildProduct) => void; disabled: boolean }) {
  if (!disabled && item.has_entitlement) return <ProductDownload product={item} />;
  return <Button disabled={disabled || !item.price} onClick={() => buy(item)}>{t("xUi3BL")}</Button>;
}

interface CardProps {
  product: GuildProduct; guild: Guild; selected?: boolean; disabled: boolean; onPurchased?: () => void;
}
export function ProductCard({ product, guild, selected, disabled, onPurchased }: CardProps) {
  const ref = useRef<HTMLElement>(null);
  const [open, details] = useState(false);
  const [checkout, review] = useState<ServerPurchase>();
  const purchased = useRef(false);
  const buy = (item: GuildProduct) => review(serverPurchase(item));
  const reduced = useReducedMotion();
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ behavior: reduced ? "instant" : "smooth", block: "center" });
  }, [selected, reduced]);
  return <article ref={ref} className="serverProduct" data-selected={selected || undefined}>
    <button className="serverProductPreview wc-focus-ring" aria-label={t("e+TmJa", { productName: product.name })} onClick={() => details(true)}>
      <ProductBanner product={product} />
      <strong>{product.name}</strong><span>{product.description}</span>
    </button>
    {product.published && <Popout position="bottom" align="right" renderPopout={({ closePopout }) =>
      <ContextMenu inline aria-label={t("Z146dM")} onClose={closePopout}>
        <MenuItem id="copy-product-link" label={t("XR26uj")} icon={LinkIcon}
          action={() => copyText(`https://discord.com${channelPath(product.guild_id, "shop")}/${product.id}`)} />
      </ContextMenu>}>
      <button className="serverProductMenu wc-focus-ring" aria-label={t("Z146dM")} aria-haspopup="menu"><MoreHorizontalIcon size="sm" /></button>
    </Popout>}
    <footer><div>{price(product)}<small>{productType(product)}</small></div><Action item={product} buy={buy} disabled={disabled} /></footer>
    {open && !checkout && <Modal title={product.name} subtitle={t("xImSei", { productType: productType(product), personName: guild.name })}
      onClose={() => details(false)} footerInput={<Text variant="heading-xl/semibold" color="text-strong">{price(product)}</Text>} footer={<Action item={product} buy={buy} disabled={disabled} />}>
      <ProductBanner product={product} /><ProductContents product={product} />
      <div className="serverProductDescription"><Heading level={3} variant="heading-lg/medium">{t("TNnDJs")}</Heading><p>{product.description}</p></div>
    </Modal>}
    {checkout && !disabled && <GameCommerceCheckout applicationId={checkout.product.application_id} skuId={checkout.product.id} gift={false} catalog={checkout}
      onCompleted={() => { purchased.current = true; }}
      onClose={() => {
        review(undefined);
        if (purchased.current || checkout.ownedProduct) {
          purchased.current = false;
          details(false);
          invalidateProductPreview(guild.id, product.id);
          onPurchased?.();
        }
      }} />}
  </article>;
}

interface ShopProps {
  guild: Guild; account: string; productId?: string; subscriptions: boolean; products: boolean; startOnRoles: boolean; teaser: boolean; onTeaser: (shown: boolean) => void;
}
function Catalog({ guild, account, productId, subscriptions, products, startOnRoles, teaser, onTeaser }: ShopProps) {
  const auth = useUserStore((state) => state.authSession);
  const preview = useRolePreview(guild.id)?.shop;
  const load = useCallback(async (signal: AbortSignal) => {
    if (!auth) return null;
    if (preview) return preview;
    try { return await loadServerShop(guild.id, account, signal); }
    catch (error) {
      if (error instanceof DOMException && error.name === "NotAllowedError") return null;
      throw error;
    }
  }, [account, guild.id, auth, preview]);
  const { data, loading, retry, failed } = useShopRequest(load);
  const [tab, select] = useState<"products" | "subscriptions" | "teaser">();
  const [sort, change] = useState<ProductSort>();
  const [dismissed, dismiss] = useState(false);
  const member = useMember(guild.id, account);
  const disabled = useCan(Permissions.ADMINISTRATOR, guild) || !!member?.pending || !!preview;
  const option = data?.settings.store_page_guild_products_default_sort;
  const initial = order.find((value) => value === option) ?? 1;
  const sorted = useMemo(() => data && sortedProducts(data.products, sort ?? initial), [data, sort, initial]);
  const teasing = teaser && tab === "teaser";
  useEffect(() => { onTeaser(teasing); return () => onTeaser(false); }, [onTeaser, teasing]);
  useEffect(() => { if (data === null) navigate(channelPath(guild.id), { replace: true }); }, [data, guild.id]);
  if (failed) return <EmptyState title={t("R0RpRX")}><Button variant="secondary" onClick={retry}>{t("w3ND8L")}</Button></EmptyState>;
  if (loading || !data) return <Spinner aria-label={t("pfChQr")} />;
  const tabs = [];
  if (subscriptions) tabs.push({ id: "subscriptions" as const, label: t("KzCF/6"), caption: t("jqz+ly"), Icon: SubscriptionIcon });
  if (products) tabs.push({ id: "products" as const, label: t("odvTUp"), caption: t("0JFpRW"), Icon: GiftIcon });
  if (data.settings.server_shop_tab_order === 2) tabs.reverse();
  const elsewhere = products && !subscriptions && guild.features.includes("ROLE_SUBSCRIPTIONS_AVAILABLE_FOR_PURCHASE");
  const chosen = tab === "teaser" && !teaser ? undefined : tab;
  const active = chosen ?? (productId ? "products" : startOnRoles ? "subscriptions" : preview?.section ?? tabs[0]?.id);
  return <>
    {active === "teaser" ? <ShopPreviewHero guild={guild} account={account} kind="tab" /> : <Hero guild={guild} account={account} settings={data.settings} />}
    <section className="serverShopCategories"><Heading level={3} variant="heading-xs/semibold">{t("GF433I")}</Heading>
      <div><div>{tabs.map(({ id, label, caption, Icon }) => <button key={id} className="wc-focus-ring" aria-pressed={id === active} onClick={() => select(id)}>
        <span><Icon width={20} height={20} /></span><div><strong>{label}</strong><small>{caption}</small></div>
      </button>)}
        {elsewhere && <div className="serverShopElsewhere"><span><SubscriptionIcon width={20} height={20} /></span><div><strong>{t("KzCF/6")}</strong>
          <small>{tx("ycs4oO", { openRoleSubPage: "roles", $link: (children, key) => <button key={key} className="wc-focus-ring" onClick={() => navigate(channelPath(guild.id, "role-subscriptions"))}>{children}</button> })}</small></div></div>}
        {teaser && <ShopPreviewTab selected={active === "teaser"} onSelect={() => select("teaser")} onRemove={() => select(undefined)} />}</div>
      {active === "products" && <Sort sort={sort ?? initial} initial={initial} change={change} />}</div>
    </section>
    {active === "teaser" ? <ShopPreviewContent guild={guild} /> : active === "subscriptions" ? <RoleStorefront guild={guild} account={account} embedded /> :
      <ul className="serverProductGrid" aria-label={t("qe4kTa")}>{sorted?.map((row) =>
        <li key={row.id}><ProductCard product={row} guild={guild} selected={row.id === productId} disabled={disabled} onPurchased={retry} /></li>)}</ul>}
    {productId && !dismissed && !data.products.some((entry) => entry.id === productId) &&
      <Modal title={t("wLrh03")} size="small" onClose={() => dismiss(true)} footer={<Button onClick={() => dismiss(true)}>{t("BddRzS")}</Button>}>{t("DW9yJj")}</Modal>}
  </>;
}

type Destination = Extract<Route, { name: "server-shop" | "role-subscriptions" }>;
export function ServerShopPage({ route }: { route: Destination }) {
  const guild = useGuild(route.guildId);
  const account = useCurrentUser()?.id;
  const [teaserOpen, setTeaserOpen] = useState(false);
  const connected = useLurkingStore((state) => state.connected);
  const generation = useLurkingStore((state) => state.generation);
  const accessible = useAccess(() => isJoinedGuild(route.guildId) && canViewGuildContent(route.guildId));
  const preview = useRolePreview(route.guildId)?.shop;
  const subscriptions = useAccess(() => guild && serverShopFeatures(guild).subscriptions) || !!preview;
  const teaser = useAccess(() => !!guild && !preview && shopPreviewAvailable(guild));
  useDiscoveryContentDismissed(DiscoveryContent.SERVER_SHOP_PHANTOM_PREVIEW);
  if (!guild || !account || !accessible || !connected) return <Spinner aria-label={t("pfChQr")} />;
  const products = !!preview || serverShopFeatures(guild).products;
  if (route.name === "role-subscriptions" && !subscriptions) return <RoleSubscriptionsPage guildId={guild.id} />;
  const productId = route.name === "server-shop" ? route.productId : undefined;
  const restricted = guild.features.includes("CREATOR_MONETIZABLE_RESTRICTED");
  const alone = teaser && !products && !subscriptions;
  return <main className="roleSubscriptionsPage serverShop">
    <header className="roleStoreHeader"><ShopIcon size="md" /><h1>{t("al5EXL")}</h1>
      {(alone || teaserOpen) && <ShopPreviewNotice kind={alone ? "page" : "tab"} onRemove={() => { if (alone) navigate(channelPath(guild.id)); }} />}</header>
    <Scroller className="serverShopScroll"><div className="serverShopPage">
      {alone ? <><ShopPreviewHero guild={guild} account={account} kind="page" /><ShopPreviewContent guild={guild} /></> : <Catalog key={`${account}:${generation}:${guild.id}:${products}:${subscriptions}:${restricted}:${productId ?? route.name}:${preview?.section}`}
        guild={guild} account={account} productId={productId} products={products} subscriptions={!!subscriptions} startOnRoles={route.name === "role-subscriptions"}
        teaser={teaser && !!subscriptions} onTeaser={setTeaserOpen} />}
    </div></Scroller>
  </main>;
}
