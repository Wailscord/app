import { useEffect, useRef, useState } from "react";
import { Button, Spinner, Text } from "@/components/common";
import { ChannelType, type Channel, type Message } from "@/discord/types";
import { t, useLocale } from "@/i18n";
import type { ShopItemLink } from "@/markdown/shopItems";
import { ShopShare, ShopWishlist } from "@/screens/AppShell/ShopCard";
import { ShopCardPrice } from "@/screens/AppShell/ShopPrice";
import { ProductDetails } from "@/screens/AppShell/ShopProductDetails";
import { ShopPreview } from "@/screens/AppShell/ShopPreview";
import { ShopPurchaseActions } from "@/screens/AppShell/shopCheckout";
import { renderEmbeds, useUserSetting } from "@/stores";
import type { ShopSelection } from "@/stores/actions/shop";
import { loadCardOwnership, useCollectibleCards, watchCollectible } from "@/stores/collectibleCards";
import { getCurrentUserId } from "@/stores/user";
import { ObscuredMedia } from "./attachments";
import { useShopSource } from "./useShopSource";
import "./collectibleEmbeds.css";

interface Props { links: ShopItemLink[]; channel: Channel; message: Message; spoiler: boolean; edited: string | null }
interface CardProps { link: ShopItemLink; current: () => boolean; recipient?: string }

export function CollectibleEmbeds({ links, channel, message, spoiler, edited }: Props) {
  const current = useShopSource(message, channel);
  const enabled = useUserSetting(renderEmbeds);
  if (!enabled || !current || channel.type !== ChannelType.DM && channel.type !== ChannelType.GROUP_DM) return null;
  const self = getCurrentUserId();
  const recipient = channel.type === ChannelType.DM ? channel.recipient_ids?.find((id) => id !== self) ?? channel.recipients?.find((u) => u.id !== self)?.id : undefined;
  return links.map((link) => {
    const key = `${link.tab ?? ""}:${link.skuId}`;
    const card = <Collectible key={key} link={link} current={current} recipient={recipient} />;
    return spoiler ? <ObscuredMedia key={`${key}:${edited}`} spoiler>{card}</ObscuredMedia> : card;
  });
}

function Collectible(props: CardProps) {
  const { current, link: { skuId } } = props;
  const locale = useLocale();
  const entry = useCollectibleCards((s) => s.locale === locale ? s.entries.get(skuId) : undefined);
  const placeholder = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [expired, expire] = useState(0);
  const fresh = entry && entry.expires > Date.now();
  useEffect(() => {
    if (!fresh) return;
    const timer = setTimeout(() => expire(entry.expires), Math.max(0, entry.expires - Date.now()));
    return () => clearTimeout(timer);
  }, [entry, fresh]);
  useEffect(() => {
    if (seen || !placeholder.current) return;
    const observer = new IntersectionObserver(([row]) => {
      if (row.isIntersecting) { setSeen(true); observer.disconnect(); }
    }, { rootMargin: "200px" });
    observer.observe(placeholder.current);
    return () => observer.disconnect();
  }, [seen, fresh]);
  useEffect(() => {
    if (!seen || fresh) return;
    const stop = watchCollectible(skuId, current);
    setUnavailable(!stop);
    return stop;
  }, [seen, fresh, expired, locale, skuId, current]);
  if (!fresh) return unavailable ? null : <div ref={placeholder} className="collectibleEmbed collectibleLoading"><Spinner /></div>;
  return entry.selection ? <CollectibleCard {...props} selection={entry.selection} /> : null;
}

function CollectibleCard({ link, current, recipient, selection }: CardProps & { selection: ShopSelection }) {
  const { product, category } = selection;
  const owned = useCollectibleCards((s) => s.owned);
  const [selected, select] = useState(link.skuId);
  const [preview, previewVariant] = useState<string>();
  const [active, activate] = useState(false);
  const [details, open] = useState(false);
  useEffect(() => { void loadCardOwnership(); }, []);
  const item = product.variants?.find((v) => v.sku_id === selected) ?? product;
  const art = preview ? product.variants?.find((v) => v.sku_id === preview) : undefined;
  const label = item.variant_label;
  const name = product.variants && label ? t("BZN5k2", { baseVariantName: product.name, variantLabel: label }) : item.name;
  const show = () => { if (current()) open(true); };
  const refresh = () => { void loadCardOwnership(true); };
  const variants = product.variants;
  return <div className="collectibleEmbed" onClick={(event) => event.stopPropagation()} onMouseEnter={() => activate(true)} onMouseLeave={() => activate(false)}>
    <div className="collectibleArtwork">
      <button className="collectiblePreview wc-focus-ring" onClick={show} aria-label={name} aria-haspopup="dialog">
        <ShopPreview product={art ?? item} active={active} />
      </button>
      <div className="collectibleUtilities">
        <ShopShare product={item} name={name} tab={link.tab} current={current} />
        <ShopWishlist product={item} owned={owned} baseVariantName={variants && product.name} card />
      </div>
    </div>
    <div className="collectibleInfo">
      <Text tag="span" variant="heading-sm/medium" color="text-strong" lineClamp={1}>{name}</Text>
      <div className="collectiblePrice">
        <ShopCardPrice product={item} owned={owned} />
        {variants && <div className="collectibleVariants">
          {variants.slice(0, 4).map((variant) => <Button key={variant.sku_id} size="small" variant={variant === item ? "brand" : "secondary"}
            aria-pressed={variant === item} onMouseEnter={() => previewVariant(variant.sku_id)} onMouseLeave={() => previewVariant(undefined)}
            onClick={() => select(variant.sku_id)}>{variant.variant_label || variant.name}</Button>)}
          {variants.length > 4 && <Button size="small" variant="secondary" onClick={show}>+{variants.length - 4}</Button>}
        </div>}
      </div>
      <ShopPurchaseActions product={item} owned={owned} card={{ details: show, giftRecipientId: recipient }} onOwnershipChange={refresh} />
    </div>
    {details && <ProductDetails selection={{ category, product, variantId: item.sku_id }} owned={owned} onClose={() => open(false)} onOwnershipChange={refresh} />}
  </div>;
}
