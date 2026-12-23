import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Button, ContextMenu, MenuItem, Modal, Popout, Text, Tooltip, cx } from "@/components/common";
import { RiveArtwork } from "@/components/common/RiveArtwork";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { User } from "@/discord/types";
import { t, useLocale, type MessageKey } from "@/i18n";
import { dateFormatter } from "@/i18n/format";
import { CheckmarkLargeBoldIcon, ChevronSmallDownIcon, NitroWheelIcon, PlusSmallIcon, ShopIcon, XSmallIcon } from "@/icons";
import { navigate } from "@/router";
import { Kind, itemImage, shopImage } from "@/stores/actions/shop";
import { useExperimentBucket } from "@/stores/experiments";
import { useCurrentUser } from "@/stores/user";
import { applicationIconURL, assetURL, avatarDecorationURL, displayName, userAvatarURL } from "@/utils";
import { WishlistGift } from "@/views/billing/gifting/WishlistGift";
import { openGameProfile } from "@/views/gameProfile/open";
import type { ProfileWishlist } from "./contentTypes";
import { Line, countdown, countdownWindow, gameProductMedia, productPrice, wishlistProducts, type Collectible, type WishlistProduct } from "./wishlistProducts";
import "./profileWishlist.css";

interface WishlistProps { user: User; wishlist: ProfileWishlist; newIds: ReadonlySet<string> }
interface PreviewProps extends WishlistProps { onOpen: () => void; onItemClick?: (skuId: string) => void }

const kinds: Record<number, MessageKey> = {
  [Kind.decoration]: "9o4F45", [Kind.effect]: "wR5wOo", [Kind.nameplate]: "HNnSVZ", [Kind.frame]: "GWrZOd", [Kind.bundle]: "Zr5tjn",
};

export function useWishlist(wishlist: ProfileWishlist, compact: boolean, owner = false) {
  const bucket = useExperimentBucket("2026-11-wishlist-countdown");
  const labels = bucket === 1 || bucket === 2;
  const reduced = useReducedMotion();
  const [now, setNow] = useState(Date.now);
  const items = useMemo(() => wishlistProducts(wishlist, compact, owner), [wishlist, compact, owner]);
  useEffect(() => {
    let next = Infinity;
    for (const { deadline } of items) {
      if (deadline <= now) continue;
      if (!labels) next = Math.min(next, deadline);
      else if (deadline - now > countdownWindow) next = Math.min(next, deadline - countdownWindow);
      else next = Math.min(next, now + 60_000, deadline);
    }
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(next - Date.now(), 0x7fffffff));
    return () => clearTimeout(timer);
  }, [items, labels, now]);
  const products = useMemo(() => {
    if (owner || bucket !== 2) return items;
    const priority = ({ deadline }: WishlistProduct) => deadline > now && deadline - now <= countdownWindow ? deadline : Infinity;
    return items.toSorted((a, b) => priority(a) - priority(b));
  }, [items, bucket, now, owner]);
  return { products, now, labels, reduced };
}

export interface WishlistShop { id: string; name: string; icon?: string }
export function BrowseShop({ products, onClose, owner, onAddNitro, shops, gamesOnly }: {
  products: WishlistProduct[]; onClose?: () => void; owner?: boolean; onAddNitro?: () => void; shops?: WishlistShop[]; gamesOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const games = new Map<string, { name: string; icon?: string }>();
  for (const shop of shops ?? []) games.set(shop.id, shop);
  for (const { application: app, row } of products) {
    if (!app || row.sku_product_line !== Line.game) continue;
    const gameId = app.linked_games?.find((game) => game.type === 2)?.id ?? app.linked_games?.[0]?.id;
    if (gameId && /^\d{1,20}$/.test(gameId)) games.set(gameId, { name: app.name, icon: app.icon ? applicationIconURL(app.id, app.icon, 20) : undefined });
  }
  function browse() {
    onClose?.();
    navigate("/shop");
  }
  const label = t(gamesOnly ? "FkjcWY" : owner ? "SDUwM0" : "i/yzHs");
  if (!games.size && !onAddNitro) return <Button variant="secondary" size="small" icon={owner ? PlusSmallIcon : ShopIcon} onClick={browse}>{label}</Button>;
  return <Popout position="bottom" shouldShow={open} onRequestOpen={() => setOpen(true)} onRequestClose={() => setOpen(false)}
    renderPopout={({ closePopout }) => <ContextMenu inline onClose={closePopout} aria-label={t("GdNkvG")}>
      {!gamesOnly && <MenuItem id="browse-collectibles-shop" label={t("5upuqx")} icon={ShopIcon} action={browse} />}
      {onAddNitro && <MenuItem id="add-nitro-to-wishlist" label={t("lG6a5x")} icon={NitroWheelIcon} action={onAddNitro} />}
      {Array.from(games, ([id, game]) => <MenuItem key={id} id={`browse-game-${id}`} label={t("HDT/rg", { applicationName: game.name })}
        icon={game.icon ? () => <img width={20} height={20} src={game.icon} alt="" /> : ShopIcon}
        action={() => openGameProfile(id, { initialTab: "commerce" })} />)}
    </ContextMenu>}>
    <Button size="small" variant={gamesOnly ? "brand" : "secondary"} aria-haspopup="menu" icon={open ? XSmallIcon : ChevronSmallDownIcon} iconPosition="end">{label}</Button>
  </Popout>;
}

function ArtImage({ src, fallback, name, className }: { src?: string; fallback?: string; name?: string; className?: string }) {
  const [failed, setFailed] = useState<string[]>();
  const url = src && !failed?.includes(src) ? src : fallback;
  if (!url || failed?.includes(url)) return name ? <Text tag="span" className="up-wishName" variant="body-xs/semibold" lineClamp={3}>{name}</Text> : null;
  return <img key={url} className={className} src={url} loading="lazy" alt="" draggable={false}
    onError={() => setFailed((urls) => [...(urls ?? []), url])} />;
}

interface ArtProps { user: User; active: boolean; reduced: boolean }
function CollectibleArt({ item, user, active, reduced }: ArtProps & { item: Collectible }) {
  const animate = active && !reduced;
  const still = item.still ?? (item.layers?.length ? undefined : itemImage(item, false));
  const image = animate && (item.type === Kind.decoration || item.type === Kind.nameplate) ? item.animated ?? itemImage(item, true) : still;
  switch (item.type) {
    case Kind.decoration:
      return <span className="up-wishDecoration">
        <ArtImage className="up-wishAvatar" src={active ? userAvatarURL(user, animate) : assetURL("cca00bfc0de85649.png")} fallback={userAvatarURL(user)} />
        <ArtImage src={image} fallback={item.asset ? avatarDecorationURL(item.asset, 128, animate) : still} />
      </span>;
    case Kind.effect:
      return <span className="up-wishEffect">
        <ArtImage src={shopImage("https://cdn.discordapp.com/assets/content/3e995a411944311d4d318143819ce2d6623bb74c0fc162d6726e0377c3c31a4f.png")} />
        {animate && item.effects?.length ? item.effects.map((layer, i) => <img key={i} style={{ zIndex: layer.zIndex }} alt="" src={layer.src} />)
          : <ArtImage src={still} />}
      </span>;
    case Kind.nameplate:
      return <span className="up-wishPlate">
        <span className="up-wishPlateRow"><ArtImage src={image} fallback={still} />
          {active ? <><img className="up-wishAvatar" src={userAvatarURL(user, animate, 48)} alt="" /><b>{displayName(user)}</b></> : <span className="up-wishPlateSample" />}
        </span>
      </span>;
    case Kind.frame:
      return <span className="up-wishFrame">{item.layers?.length ? item.layers.map((layer) => <span key={layer.id} data-anchor={layer.anchor}
        data-layer={layer.type} data-order={layer.order} style={{ backgroundImage: `url("${itemImage(item, false, layer.id)}")` }} />) : <ArtImage src={still} />}</span>;
  }
}

const nitroBinding = { logoColor: { color: "var(--text-default)" } };
export function ProductArt({ product, target, ...art }: ArtProps & { product: WishlistProduct; target?: RefObject<HTMLButtonElement | null> }) {
  const { row, items, foreground, background, animated, name } = product;
  if (row.sku_product_line === Line.nitro) return <>
    <RiveArtwork decorative className="up-wishNitro" artboard="Nitro Wishlist" stateMachine="State Machine 1" eventTarget={target}
      src="https://cdn.discordapp.com/assets/content/53eb00aa300595b54d999e60d501f621ad4399918c568561f74b536b6f37c0ab.riv"
      reducedMotion={art.reduced} dataBinding={nitroBinding} />
    <NitroWheelIcon size="custom" width="64%" height="64%" color="currentColor" />
  </>;
  if (row.sku_product_line === Line.game) return <>
    {background && <ArtImage className="up-wishBackground" src={background} />}
    <ArtImage className="up-wishGame" src={foreground} name={name} />
  </>;
  if (foreground) return <ArtImage className="up-wishBundleImage" src={art.active && !art.reduced ? animated : foreground} fallback={foreground} name={name} />;
  if (!items?.length) return <Text className="up-wishName" variant="body-sm/medium" lineClamp={3}>{name}</Text>;
  if (items.length === 1) return <CollectibleArt item={items[0]} {...art} />;
  return <span className="up-wishBundle">{items.map((item) => <CollectibleArt key={item.sku_id} item={item} {...art} />)}</span>;
}

function ProductDetails({ product, user, reduced, pricing, unavailable, onClose, giftAction }: {
  product: WishlistProduct; user: User; reduced: boolean; pricing: unknown; unavailable: boolean; onClose: () => void; giftAction?: ReactNode;
}) {
  const locale = useLocale();
  const [index, select] = useState(0);
  const { items, application, deadline } = product;
  const selection = items?.[index - 1];
  const slides = useMemo(() => gameProductMedia(product), [product]);
  const slide = slides?.[index];
  const summary = slide?.description ?? product.summary;
  const bundle = items && items.length > 1;
  const kind = bundle ? Kind.bundle : items?.[0]?.type;
  const art = { user, reduced, active: true };
  return <Modal title={product.name} subtitle={kind != null ? t(kinds[kind]) : application?.name} onClose={onClose}
    footer={!unavailable && !product.owned ? giftAction : undefined}>
    <div className="up-wishDetails">
      <div className="up-wishArt" aria-hidden>
        {slide ? <ArtImage className="up-wishGame" src={slide.image} fallback={product.foreground} name={slide.label ?? product.name} />
          : selection ? <CollectibleArt item={selection} {...art} /> : <ProductArt product={product} {...art} />}
      </div>
      {slides && slides.length > 1 && <div className="up-wishChoices">
        {slides.map((entry, i) => <Button key={i} size="small" variant={i === index ? "brand" : "secondary"}
          aria-pressed={i === index} onClick={() => select(i)}>{entry.label ?? i + 1}</Button>)}
      </div>}
      {bundle && <div className="up-wishChoices">
        <Button size="small" variant={!selection ? "brand" : "secondary"} aria-pressed={!selection} onClick={() => select(0)}>{t("Zr5tjn")}</Button>
        {items.map((item, i) => <Button key={item.sku_id} size="small" variant={selection === item ? "brand" : "secondary"}
          aria-pressed={selection === item} onClick={() => select(i + 1)}>{item.name ?? t(kinds[item.type])}</Button>)}
      </div>}
      {summary && <Text variant="body-sm/normal" selectable>{summary}</Text>}
      {product.owned && <Text variant="body-sm/semibold">{t("L5Pt9L")}</Text>}
      {unavailable ? <Text color="text-subtle" variant="body-sm/semibold">{t("RWouSQ")}</Text> : <>
        {!giftAction && productPrice(product, pricing).map((price) => <Text key={price} variant="body-sm/semibold">{price}</Text>)}
        {Number.isFinite(deadline) && <Text color="text-subtle" variant="body-sm/normal">{t("pX+fmn", {
          expirationDate: dateFormatter(locale, "wishlist-deadline", { dateStyle: "medium", timeStyle: "short" }).format(deadline),
        })}</Text>}
      </>}
    </div>
  </Modal>;
}

interface CardProps {
  product: WishlistProduct; user: User; pricing: unknown; reduced: boolean; compact?: boolean;
  now: number; labels: boolean; isNew: boolean; onItemClick?: (skuId: string) => void; giftAction?: ReactNode; overlay?: ReactNode;
}
export function WishlistCard({ product, user, pricing, reduced, now, labels, compact = false, isNew, onItemClick, giftAction, overlay }: CardProps) {
  const target = useRef<HTMLButtonElement>(null);
  const statusId = useId();
  const [active, setActive] = useState(false);
  const [details, setDetails] = useState(false);
  const [seen, setSeen] = useState(false);
  const { name, application, deadline, owned, row, items } = product;
  const unavailable = product.unavailable || deadline <= now;
  const status = unavailable ? t("RWouSQ") : labels ? countdown(deadline, now, compact) : undefined;
  const type = items?.length === 1 ? items[0].type : undefined;
  const label = type === Kind.decoration ? t("lvBzLi", { product: name }) : type === Kind.effect ? t("eR7moP", { product: name })
    : type === Kind.nameplate ? t("YFOwHj", { product: name }) : name;
  const own = useCurrentUser()?.id === user.id;
  const action = t("ZBB4Ty", { productName: label });
  const fresh = isNew && !seen;
  const icon = application?.icon && applicationIconURL(application.id, application.icon, 32);
  return <div className="up-wishCardWrap">
    <Tooltip text={label} labelChild={false}>
      <button ref={target} type="button" className={cx("up-wishCard wc-focus-ring", owned && "is-owned")} data-sku-id={row.sku_id}
        aria-label={fresh ? t("s9RZ1r", { label: action }) : action} aria-describedby={status || owned ? statusId : undefined} aria-haspopup="dialog"
        onMouseEnter={() => setActive(true)} onMouseLeave={() => setActive(false)} onFocus={() => setActive(true)} onBlur={() => setActive(false)}
        onClick={() => { setSeen(true); onItemClick?.(row.sku_id); setDetails(true); }}>
        <span className="up-wishArt" aria-hidden><ProductArt product={product} user={user} active={active && !compact} reduced={reduced || compact} target={compact ? undefined : target} /></span>
        {status || owned ? <span id={statusId}>
          {status && <Text tag="span" variant={compact ? "footnote/semibold" : "body-xs/semibold"} color="none" className="up-wishChip up-wishDeadline">{status}</Text>}
          {owned && <CheckmarkLargeBoldIcon className="up-wishOwned" size="custom" width={38} height={38} color="var(--white)" role="img" aria-label={t("L5Pt9L")} />}
        </span> : null}
        {!status && icon && <Tooltip text={t("4yiU7x")} delay={350}><span className="up-wishApp"><img src={icon} alt={application?.name} /></span></Tooltip>}
        {fresh && <span className="up-wishDot" aria-hidden />}
        {(owned || own) && <span aria-hidden className="up-wishView body-sm/medium">{t(compact ? "99GFiS" : "FdGl5A")}</span>}
      </button>
    </Tooltip>
    {!owned && !unavailable && overlay}
    {details && <ProductDetails product={product} user={user} pricing={pricing} reduced={reduced} unavailable={unavailable} giftAction={giftAction} onClose={() => setDetails(false)} />}
  </div>;
}

export function WishlistPanel({ user, wishlist, newIds, onClose }: WishlistProps & { onClose?: () => void }) {
  const { products, ...state } = useWishlist(wishlist, false);
  return <section className="up-wishlist" aria-label={t("7lZ31J")}>
    <div className="up-wishHeader">
      <Text variant="body-xs/semibold" color="text-subtle">{t("r6Y1Lg", { count: wishlist.wishlist_items.length })}</Text>
      <BrowseShop products={products} onClose={onClose} />
    </div>
    <ul className="up-wishGrid">{products.map((product) => <li key={product.row.sku_id}>
      <WishlistCard product={product} user={user} pricing={wishlist.storefront_pricing} isNew={newIds.has(product.row.sku_id)} {...state}
        overlay={<WishlistGift product={product} wishlist={wishlist} recipient={user} />} />
    </li>)}</ul>
  </section>;
}

function WishlistBreadcrumb({ user, wishlist, newIds, onOpen, onItemClick }: PreviewProps) {
  const title = useId();
  const { products, ...state } = useWishlist(wishlist, true);
  const [initialNewIds] = useState(newIds);
  if (!products.length || user.bot) return null;
  return <section aria-labelledby={title} className="up-overlay up-wishPreview">
    <div className="up-wishHeader">
      <div className="up-wishTitle">
        <button type="button" id={title} className="body-sm/medium wc-focus-ring" aria-label={t("8uYD+I", { username: user.username })} onClick={onOpen}>{t("7lZ31J")}</button>
        {newIds.size > 0 && <Text variant="body-xs/semibold" color="none" className="up-wishChip">{t("akCCqu", { count: newIds.size })}</Text>}
      </div>
      {(products.length > 3 || newIds.size > 0) && <button type="button" className="up-wishAll body-xs/normal wc-focus-ring" onClick={onOpen}>{t("y6PSA3")}</button>}
    </div>
    <div className="up-wishRow">{products.slice(0, 3).map((product) => <WishlistCard key={product.row.sku_id} compact product={product}
      user={user} pricing={wishlist.storefront_pricing} isNew={initialNewIds.has(product.row.sku_id)} onItemClick={onItemClick} {...state}
      overlay={<WishlistGift product={product} wishlist={wishlist} recipient={user} short />} />)}</div>
  </section>;
}

export function WishlistPreview(props: PreviewProps) {
  return <WishlistBreadcrumb key={props.wishlist.id} {...props} />;
}
