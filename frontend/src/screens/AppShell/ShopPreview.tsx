import { useState, type CSSProperties, type ReactNode } from "react";
import { Avatar, cx } from "@/components/common";
import type { CurrentUser } from "@/discord/types";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { useCurrentUser } from "@/stores";
import { Kind, itemImage, shopImage, type ShopItem, type ShopProduct } from "@/stores/actions/shop";
import { assetURL, avatarDecorationURL, displayName, userAvatarURL } from "@/utils";
import { DMNameplate } from "@/views/guilds/DMIdentity";
import { ProfileEffect } from "@/views/profile/ProfileEffect";
import { ProfileFrame } from "@/views/profile/ProfileFrame";
import { StyledName } from "@/views/profile/StyledName";

const sampleProfile = "https://cdn.discordapp.com/assets/content/3e995a411944311d4d318143819ce2d6623bb74c0fc162d6726e0377c3c31a4f.png";

function Art({ src, fallback, className }: { src?: string; fallback?: string; className?: string }) {
  const [failed, setFailed] = useState<string[]>();
  const url = src && !failed?.includes(src) ? src : fallback;
  if (!url || failed?.includes(url)) return <span className="shop-missing" aria-hidden>Preview unavailable</span>;
  return <img key={url} className={className} src={url} alt="" loading="lazy" onError={() => setFailed((urls) => [...(urls ?? []), url])} />;
}

function Decoration({ item, user, animate, sample }: { item: ShopItem; user: CurrentUser; animate: boolean; sample: boolean }) {
  return <div className="shop-decoration" role="img" aria-label={t("Do2lxE", { a11y_text: item.label ?? "" })}>
    {sample ? <><img className="shop-avatar shop-sampleDark" src={assetURL("e61a24797d0ae691.png")} alt="" /><img className="shop-avatar shop-sampleLight" src={assetURL("53728a8572402a56.png")} alt="" /></>
      : <img className="shop-avatar" src={userAvatarURL(user, animate, 160)} alt="" loading="lazy" />}
    <Art src={itemImage(item, animate)} fallback={item.asset && avatarDecorationURL(item.asset, 144, animate)} />
  </div>;
}

function Nameplate({ item, user, active, animate }: { item: ShopItem; user: CurrentUser; active: boolean; animate: boolean }) {
  const wearer = { ...user, collectibles: { ...user.collectibles, nameplate: { sku_id: item.sku_id, asset: item.asset ?? "", label: item.label ?? "", palette: item.palette ?? "" } } };
  return <div className="shop-plate dm_interactiveSelected" role="img" aria-label={t("YJig7C", { a11y_text: item.label ?? "" })} data-active={active || undefined}>
    <DMNameplate user={wearer} active animate={animate} />
    <div className="shop-plateUser dmtext_layout" aria-hidden>
      <Avatar src={userAvatarURL(user, animate, 80)} size={32} status="online" />
      <StyledName name={displayName(user)} styles={user.display_name_styles} preview animated={animate} />
    </div>
    <div className="shop-platePlaceholder" aria-hidden><span /><span /></div>
  </div>;
}

function MemberRows({ children }: { children: ReactNode }) {
  const outer = <div className="shop-neighbor" aria-hidden><span /><span /></div>;
  const inner = <div className="shop-neighbor shop-neighborNear" aria-hidden><span /><span /></div>;
  return <div className="shop-members">{outer}{inner}{children}{inner}{outer}</div>;
}

function Effect({ item, animate }: { item: ShopItem; animate: boolean }) {
  const thumbnail = shopImage(item.thumbnailPreviewSrc);
  return <div className="shop-profile" role="img" aria-label={item.accessibilityLabel}>
    <img className="shop-sampleProfile" src={proxied(sampleProfile)} alt="" draggable={false} />
    {animate ? <ProfileEffect item={item} hovering dimOnHover={false} />
      : <div className="shop-effectStill"><Art src={thumbnail} fallback={shopImage(item.reducedMotionSrc) ?? shopImage(item.staticFrameSrc)} /></div>}
  </div>;
}

function Frame({ item }: { item: ShopItem }) {
  const width = item.inner_width || 1, share = (value = 0) => `${value / width * 100}%`;
  const style: CSSProperties = { padding: `${share(item.overflow_top)} ${share(item.overflow_horizontal)} ${share(item.overflow_bottom)}` };
  return <div className="shop-profile shop-profileFramed" style={style} role="img" aria-label={t("DT/PwH", { a11y_text: item.label ?? "" })}>
    <div>
      <img className="shop-sampleProfile" src={proxied(sampleProfile)} alt="" draggable={false} />
      <ProfileFrame item={item} />
    </div>
  </div>;
}

function ItemPreview({ item, active, animate }: { item: ShopItem; active: boolean; animate: boolean }) {
  const me = useCurrentUser();
  if (!me) return null;
  switch (item.type) {
    case Kind.decoration: return <Decoration item={item} user={me} animate={animate} sample={false} />;
    case Kind.nameplate: return <MemberRows><Nameplate item={item} user={me} active={active} animate={animate} /></MemberRows>;
    case Kind.effect: return <Effect item={item} animate={animate} />;
    case Kind.frame: return <Frame item={item} />;
    default: return <span className="shop-missing">Preview unavailable</span>;
  }
}

function BundlePreview({ items, active, animate }: { items: ShopItem[]; active: boolean; animate: boolean }) {
  const me = useCurrentUser();
  const first = (kind: number) => items.find((item) => item.type === kind);
  const effect = first(Kind.effect), frame = first(Kind.frame), decoration = first(Kind.decoration), plate = first(Kind.nameplate);
  if (!me) return null;
  const full = plate && decoration && (effect || frame);
  return <div className={cx("shop-set", full && "shop-setFull")}>
    {effect ? <Effect item={effect} animate={animate} /> : frame && <Frame item={frame} />}
    {plate && <Nameplate item={plate} user={me} active={active} animate={animate} />}
    {decoration && <Decoration item={decoration} user={me} animate={animate} sample={!active} />}
  </div>;
}

export function ShopPreview({ product, active = false }: { product: ShopProduct; active?: boolean }) {
  const animate = active && !document.documentElement.classList.contains("reduce-motion") && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const foreground = shopImage(product.preview_assets?.fg_static);
  const background = shopImage(product.preview_assets?.bg_static);
  const items = product.items ?? [];
  return <div className="shop-art" data-active={active || undefined}>
    {background && <img className="shop-background" src={background} loading="lazy" alt="" />}
    {foreground ? <Art className="shop-foreground" src={animate ? shopImage(product.preview_assets?.fg_animated) : foreground} fallback={foreground} />
      : items.length > 1 ? <BundlePreview items={items} active={active} animate={animate} />
      : items.length ? <ItemPreview item={items[0]} active={active} animate={animate} /> : <span className="shop-missing">Preview unavailable</span>}
  </div>;
}
