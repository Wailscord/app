import { Fragment, useEffect, useId, useState, type CSSProperties } from "react";
import { Anchor, Button, Clickable, Heading, Text, cx } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { XSmallIcon } from "@/icons";
import { navigate } from "@/router";
import { shopImage, type ShopBlock, type ShopCategory, type ShopTile } from "@/stores/actions/shop";
import { DiscoveryContent, dismissDiscoveryContent, dismissVersion, SHOP_WIDE_BANNER, useDiscoveryContentDismissed, useVersionDismissed } from "@/stores/discovery";
import { useExperimentBucket } from "@/stores/experiments";
import { useHostingEnabled } from "@/stores/gameServerAccess";
import { daysUntil } from "@/stores/shopOffers";
import { collectionSale, useShopPromotion } from "@/stores/shopPromotions";
import "./shopBlocks.css";

const orbsHelp = "https://support.discord.com/hc/articles/30593690165783";
const hostingArt = "https://cdn.discordapp.com/media/v1/game-server-hosting/662112ac36b41888e634e936922e026acfe45e45ff89ac18337a86639ec30350";
const pad = (value: number) => String(value).padStart(2, "0");
const saveFailed = () => { showToast(t("F8FvUy"), { kind: "error" }); };

function remaining(end: number) {
  const seconds = Math.max(0, Math.floor((end - Date.now()) / 1000));
  return { days: Math.floor(seconds / 86400), hours: Math.floor(seconds / 3600) % 24, minutes: Math.floor(seconds / 60) % 60, seconds: seconds % 60 };
}

export function ShopCountdown({ end, showSeconds = false, tiles = false }: { end: number; showSeconds?: boolean; tiles?: boolean }) {
  const [, tick] = useState(0);
  const { days, hours, minutes, seconds } = remaining(end);
  const over = end <= Date.now();
  useEffect(() => {
    if (over) return;
    const timer = setInterval(() => tick((n) => n + 1), showSeconds ? 1000 : 10_000);
    return () => clearInterval(timer);
  }, [over, showSeconds]);
  const parts = showSeconds ? [...(days ? [days] : []), hours, minutes, seconds] : [days, hours, minutes];
  return <div className={tiles ? "shopCountdown shopCountdown-tiles" : "shopCountdown"} role="timer">
    {parts.map((part, index) => <Fragment key={index}>
      {index > 0 && <i aria-hidden>{tiles ? "" : ":"}</i>}
      <span aria-hidden>{tiles ? [...pad(part)].map((digit, place) => <b key={place}>{digit}</b>) : pad(part)}</span>
    </Fragment>)}
    <span className="hiddenVisually">{t("j6IyVe", { days, hours, minutes })}</span>
  </div>;
}

export function CollectionSale({ collection, onShop }: { collection: Pick<ShopCategory, "sku_id" | "name">; onShop?: () => void }) {
  const sale = collectionSale(useShopPromotion(), collection.sku_id);
  const pricing = useExperimentBucket("2026-10-collectibles-storefront-pricing-integration") > 0;
  useDeadline(sale?.endsAt ?? Infinity);
  if (!sale) return null;
  return <div className="shopSale" data-style={sale.style} data-side={sale.left ? "start" : "end"}>
    <ShopCountdown end={sale.endsAt} showSeconds tiles />
    <Text variant="body-md/semibold" color="currentColor">{t(pricing ? "97Qza2" : "ibsiKg", { percent: sale.percent, collectionName: collection.name })}</Text>
    {sale.cta && onShop && <Button fullWidth variant="overlay-primary" onClick={onShop}>{t("5GoOlx")}</Button>}
  </div>;
}

interface TileProps { image?: string; label?: string; title?: string; color?: string; cta?: string; limited?: boolean; className?: string; onOpen?: () => void }

export function ShopTileCard({ image, label, title, color, cta = t("jVcuVY"), limited, className, onOpen }: TileProps) {
  const id = useId();
  return <Clickable className={cx("shopTile wc-focus-ring", className)} aria-label={label ?? cta} aria-describedby={title ? id : undefined} disabled={!onOpen} onClick={onOpen}
    style={image ? { backgroundImage: `url("${image}")` } : undefined}>
    <div className="shopTile-badge">{limited && <Text tag="span" variant="body-xs/semibold" color="none" className="textBadge shopBadge">{t("h/uBCR")}</Text>}</div>
    <div className="shopTile-title">{title && <Text id={id} variant="heading-sm/medium" color="text-overlay-light" lineClamp={4} style={color ? { color } : undefined}>{title}</Text>}</div>
    {cta && <Button variant="overlay-primary" tabIndex={-1} aria-hidden>{cta}</Button>}
  </Clickable>;
}

export function FeaturedTiles({ tiles, categories, open }: { tiles: ShopTile[]; categories: ShopCategory[]; open(category: Pick<ShopCategory, "sku_id" | "is_orbs_exclusive">): void }) {
  return <div className="shopTiles">{tiles.map((tile) => {
    const category = categories.find((entry) => entry.sku_id === tile.category_sku_id);
    const id = tile.category_sku_id ?? category?.sku_id;
    const name = tile.name ?? category?.name;
    if (!id) return null;
    const expiry = category?.unpublished_at ? Date.parse(category.unpublished_at) : NaN;
    const image = shopImage(tile.asset_url) ?? shopImage(category?.catalog_banner_url);
    return <ShopTileCard key={id} image={image} label={name && t("frSHlf", { destination: name })} title={tile.body_text} color={tile.banner_text_color}
      limited={Number.isFinite(expiry) && daysUntil(expiry) <= 60} onOpen={() => open(category ?? { sku_id: id })} />;
  })}</div>;
}

function openBannerRoute(route: string) {
  const game = /\/channels\/(\d+)\/game-shop(?:\/\d+)?/.exec(route);
  if (game) navigate(`/shop?tab=game-shops&guildId=${game[1]}`);
  else if (route.startsWith("/") && !route.startsWith("//")) navigate(route);
}

export function WideBanner({ block, orbs }: { block: ShopBlock; orbs: boolean }) {
  const version = block.dismissible_content_version ?? 0;
  const dismissed = useVersionDismissed(SHOP_WIDE_BANNER, version);
  const [hidden, hide] = useState(false);
  const description = useId();
  const image = shopImage(block.wide_banner_url), logo = shopImage(block.logo_url), route = block.cta_route;
  if (!image || hidden || (block.is_dismissible && dismissed)) return null;
  const action = block.disable_cta !== true && !!(block.cta_text || route);
  const label = block.cta_text ?? t("jVcuVY");
  const color = block.banner_text_color;
  return <div className="shopWideBanner" data-orbs={orbs || undefined}>
    <img className="shopWideArt" src={image} alt={block.title ?? ""} loading="lazy" />
    {route && <button type="button" className="shopWideHit wc-focus-ring" aria-label={block.title || t("pWG4ze")} aria-describedby={description} onClick={() => openBannerRoute(route)} />}
    <div className="shopWideText">
      <Heading level={2} variant="heading-xl/semibold" color="currentColor" style={{ color: color ?? "var(--text-strong)" }}>{block.title}</Heading>
      <Text id={description} variant={orbs ? "body-md/medium" : "body-sm/medium"} lineClamp={2} color="currentColor"
        style={{ color: block.banner_body_text_color ?? color ?? "var(--text-muted)" }}>
        {orbs ? tx("SFFP7K", { helpdeskArticle: orbsHelp, $link: (text, key, href) => <Anchor key={key} href={href}>{text}</Anchor> }) : block.body}
      </Text>
      {action && <div className="shopWideAction">
        <Button variant="overlay-primary" aria-label={!block.cta_text && block.title ? t("frSHlf", { destination: block.title }) : undefined}
          onClick={() => { if (route) openBannerRoute(route); }}>{label}</Button>
        {logo && <img src={logo} alt="" />}
      </div>}
    </div>
    {block.is_dismissible && <Button className="shopBannerClose" variant="overlay-secondary" size="small" icon={XSmallIcon} aria-label={t("WAI6xu")}
      onClick={() => { hide(true); void dismissVersion(SHOP_WIDE_BANNER, version).catch(saveFailed); }} />}
  </div>;
}

export function HostingBanner({ block }: { block: ShopBlock }) {
  const content = DiscoveryContent.COLLECTIBLES_SHOP_GAME_SERVER_HOSTING_BANNER;
  const enabled = useHostingEnabled();
  const dismissed = useDiscoveryContentDismissed(content);
  const [hidden, hide] = useState(false);
  if (!enabled || hidden || (block.is_dismissible && dismissed)) return null;
  const open = () => navigate("/shop?tab=game-servers");
  return <div className="shopHosting theme-dark">
    <img className="shopHostingArt" src={shopImage(hostingArt)} alt="" />
    <button type="button" className="shopWideHit wc-focus-ring" aria-label={t("34GMP9")} onClick={open} />
    <div className="shopHostingText">
      <div>
        <Heading level={2} variant="heading-xl/semibold">{t("34GMP9")}</Heading>
        <Text variant="body-md/medium" color="currentColor" lineClamp={2}>{t("xMpGuO")}</Text>
      </div>
      <Button variant="overlay-primary" onClick={open}>{t("jVcuVY")}</Button>
    </div>
    {block.is_dismissible && <Button className="shopBannerClose" variant="overlay-secondary" size="small" icon={XSmallIcon} aria-label={t("WAI6xu")}
      onClick={() => { hide(true); void dismissDiscoveryContent(content).catch(saveFailed); }} />}
  </div>;
}

export function ImmersiveBanner({ block }: { block: ShopBlock }) {
  const image = shopImage(block.banner_url), end = block.end_time ? Date.parse(block.end_time) : NaN;
  const style: CSSProperties | undefined = block.text_color ? { color: block.text_color } : undefined;
  return <div className="shopImmersive">
    {image && <div className="shopImmersiveArt" style={{ backgroundImage: `url("${image}")` }} />}
    <div className="shopImmersiveText">
      {Number.isFinite(end) && <ShopCountdown end={end} />}
      <Heading level={2} variant="heading-xxl/semibold" color="text-strong" style={style}>{block.title}</Heading>
      {(block.body || block.help_center_url) && <Text variant="body-md/medium" style={style}>
        {block.body} {block.help_center_url && <Anchor href={block.help_center_url} style={style}>{t("O7ADgv")}</Anchor>}
      </Text>}
    </div>
  </div>;
}

export function CountdownBanner({ block, visible }: { block: ShopBlock; visible: boolean }) {
  const image = shopImage(block.banner_url), end = Date.parse(block.end_time ?? "");
  if (!Number.isFinite(end)) return null;
  return <div role="status" className="shopTimerBar" data-visible={visible} style={image ? { backgroundImage: `url("${image}")` } : undefined}>
    <div style={block.text_color ? { color: block.text_color } : undefined}>
      <Text variant="body-md/medium" color="currentColor">{block.title}</Text>
      {block.body && <Text variant="body-sm/medium" color="currentColor">{block.body}</Text>}
    </div>
    <ShopCountdown end={end} />
  </div>;
}
