import { useState } from "react";
import { t } from "@/i18n";
import { useCurrentUser } from "@/stores";
import { Kind, itemImage, shopImage, type ShopItem, type ShopProduct } from "@/stores/actions/shop";
import { avatarDecorationURL, displayName, userAvatarURL } from "@/utils";

function Art({ src, fallback, className }: { src?: string; fallback?: string; className?: string }) {
  const [failed, setFailed] = useState<string[]>();
  const url = src && !failed?.includes(src) ? src : fallback;
  if (!url || failed?.includes(url)) return <span className="shop-missing" aria-hidden>Preview unavailable</span>;
  return <img key={url} className={className} src={url} alt="" loading="lazy" onError={() => setFailed((urls) => [...(urls ?? []), url])} />;
}

function ItemPreview({ item, animate }: { item: ShopItem; animate: boolean }) {
  const me = useCurrentUser();
  if (!me) return null;
  const name = displayName(me);
  const avatar = <img className="shop-avatar" src={userAvatarURL(me, false, 128)} alt="" loading="lazy" />;
  switch (item.type) {
    case Kind.decoration:
      return <div className="shop-decoration" aria-hidden>
        {avatar}
        <Art src={itemImage(item, animate)} fallback={item.asset && avatarDecorationURL(item.asset, 144, animate)} />
      </div>;
    case Kind.nameplate:
      return <div className="shop-plate" role="img" aria-label={t("YJig7C", { a11y_text: item.label ?? "" })}>
        <Art src={itemImage(item, animate)} fallback={animate ? itemImage(item, false) : undefined} />
        {avatar}<strong>{name}</strong>
      </div>;
    case Kind.effect:
    case Kind.frame: {
      const thumbnail = shopImage(item.thumbnailPreviewSrc);
      const still = shopImage(item.reducedMotionSrc) ?? shopImage(item.staticFrameSrc);
      const layers = animate && item.effects?.length ? item.effects : null;
      return <div className="shop-profile" {...item.type === Kind.frame ? { role: "img", "aria-label": t("DT/PwH", { a11y_text: item.label ?? "" }) } : { "aria-hidden": true }}>
        <div className="shop-profile-content">{avatar}<strong>{name}</strong><span>{me.username}</span></div>
        {item.type === Kind.effect && (layers ? layers.map((layer, i) => <img key={i} style={{ zIndex: layer.zIndex }}
          src={shopImage(layer.src)} alt="" />) : <Art src={animate ? still : thumbnail} fallback={animate ? thumbnail : still} />)}
        {item.type === Kind.frame && item.layers?.map((layer) => <Art key={layer.id} src={itemImage(item, false, layer.id)}
          className={`shop-frame ${layer.anchor} ${layer.type} ${layer.order}`} />)}
      </div>;
    }
    default: return <span className="shop-missing">Preview unavailable</span>;
  }
}

export function ShopPreview({ product, active = false }: { product: ShopProduct; active?: boolean }) {
  const animate = active && !document.documentElement.classList.contains("reduce-motion") && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const foreground = shopImage(product.preview_assets?.fg_static);
  const background = shopImage(product.preview_assets?.bg_static);
  const items = product.items ?? [];
  return <div className="shop-art">
    {background && <img className="shop-background" src={background} loading="lazy" alt="" />}
    {foreground ? <Art className="shop-foreground" src={animate ? shopImage(product.preview_assets?.fg_animated) : foreground} fallback={foreground} />
      : items.length > 1 ? <div className="shop-set">{items.map((item) => <ItemPreview key={item.sku_id} item={item} animate={animate} />)}</div>
      : items.length ? <ItemPreview item={items[0]} animate={animate} /> : <span className="shop-missing">Preview unavailable</span>}
  </div>;
}
