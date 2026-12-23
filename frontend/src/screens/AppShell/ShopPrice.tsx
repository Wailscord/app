import { Text, Tooltip, cx } from "@/components/common";
import { t, tx, getLocale } from "@/i18n";
import { DiceIcon, NitroWheelIcon, OrbsIcon, TagIcon } from "@/icons";
import { useOrbBalance } from "@/stores/orbs";
import type { Price, ShopProduct } from "@/stores/actions/shop";
import { bundleSaving, daysUntil, isDynamic, isOrbsOnly, offeredPrices, regularPrice, shopDiscountSource, shopOwnership, type Currency, type DiscountSource } from "@/stores/shopOffers";
import { productPromotion, promotionOrbs, promotionPercent, type ShopPromotion } from "@/stores/shopPromotions";
import { useCurrentUser } from "@/stores/user";
import { billingMoney } from "@/views/billing/data";
import "./shopPrice.css";

export function isOrbPrice(price: Price) { return price.currency === "discord_orb"; }

export function useShopPrices(product: ShopProduct, prefer?: Currency) {
  const user = useCurrentUser();
  const source = shopDiscountSource(user);
  const { balance } = useOrbBalance(!!product.prices?.[0]?.country_prices?.prices.some(isOrbPrice));
  const prices = offeredPrices(product, source != null, balance, prefer);
  const orbs = prices.find(isOrbPrice);
  return { user, source, prices, enoughOrbs: !!orbs && balance != null && balance >= orbs.amount };
}

export function ShopAmount({ price, percentage, source, explain, disabled }: {
  price: Price; percentage?: number; source?: DiscountSource | null; explain?: boolean; disabled?: boolean;
}) {
  const orbs = isOrbPrice(price);
  const text = orbs ? price.amount.toLocaleString(getLocale()) : price.amount === 0 ? t("QQsaCc") : billingMoney(price.amount, price.currency);
  const discount = percentage != null && percentage >= 5 ? percentage : undefined;
  const label = orbs
    ? discount ? t("ckguyq", { orbAmount: price.amount, discountPercentage: discount }) : t("a/Y8PK", { orbAmount: price.amount })
    : discount ? t("niC6DK", { price: text, discountPercentage: discount }) : t("6C36MF", { price: text });
  const Icon = orbs ? OrbsIcon : source === "nitro" ? NitroWheelIcon : source ? TagIcon : undefined;
  const icon = Icon && <Icon size={orbs ? "sm" : "xs"} />;
  return <span className={cx("shopAmount", disabled && "shopAmountDisabled")}>
    {icon && (!orbs && explain ? <Tooltip text={source === "nitro" ? t("MPFyJ5") : t("DePOcS")}>
      <span role="img" aria-label={source === "nitro" ? t("X3Ekj8") : t("DePOcS")}>{icon}</span></Tooltip> : icon)}
    <span className="hiddenVisually">{label}</span>
    <span aria-hidden>{text}{discount ? <span className="shopAmountSaving"> (-{discount}%)</span> : null}</span>
  </span>;
}

export function struckPrice(price: Price) {
  const text = billingMoney(price.amount, price.currency);
  return <><span className="hiddenVisually">{t("2CEGln", { price: text })}</span><s className="shopStruck" aria-hidden>{text}</s></>;
}

export function ShopCardPrice({ product, owned, prefer, expired }: { product: ShopProduct; owned?: Set<string>; prefer?: Currency; expired?: boolean }) {
  const { user, source, prices, enoughOrbs } = useShopPrices(product, prefer);
  const muted = (key: "wu4gyV" | "BEjTij" | "6cfuDj") => <Text tag="span" variant="body-md/medium" color="text-muted" lineClamp={1}>{t(key)}</Text>;
  const strong = (key: "nBtvYB" | "rt69oo") => <Text tag="span" variant="body-md/semibold" color="text-strong" lineClamp={1}>{t(key)}</Text>;
  const ownership = shopOwnership(product, owned);
  const premium = !!product.premium_type;
  if (expired) return muted("wu4gyV");
  if (ownership === "partial") return muted("BEjTij");
  if (ownership === "owned" && (!premium || user?.premium_type === 2)) return muted("6cfuDj");
  if (regularPrice(product)?.amount === 0) return strong("nBtvYB");
  if (premium) return strong("rt69oo");
  const [price] = prices;
  if (!price) return null;
  return <Text tag="span" variant="body-md/semibold" color="text-strong" lineClamp={1}>
    <ShopAmount price={price} percentage={bundleSaving(product, price)?.percentage} source={source} disabled={isOrbPrice(price) && !enoughOrbs} />
  </Text>;
}

type Badge = { key: string; text: string; icon?: typeof TagIcon; tooltip?: string; expressive?: boolean };

function limitedText(at: number) {
  const days = daysUntil(at);
  return days > 1 ? t("Io7ozn", { days }) : t("Bc13HF");
}

export function shopBadges({ product, selected, expiry, promotion, collection, dynamic, orbs }: {
  product: ShopProduct; selected: ShopProduct; expiry?: number; promotion: ShopPromotion | null; collection?: { sku_id: string }; dynamic?: boolean; orbs?: boolean;
}): Badge[] {
  if (product.hide_badge || product.badge_override === "") return [];
  const badges: Badge[] = [];
  if (product.badge_override != null) badges.push({ key: "override", text: product.badge_override });
  const offer = productPromotion(promotion, selected, collection);
  const data = offer?.tenant_metadata?.collectibles;
  const percentage = promotionPercent(offer);
  if (offer && data) {
    const orbCount = orbs ? undefined : promotionOrbs(offer, selected.sku_id), discounted = !orbs && percentage != null && data.type !== "TARGETED_OFFER";
    if (discounted) badges.push({ key: "discount", text: t("nH5DSU", { percentage }), icon: TagIcon });
    if (orbCount) badges.push({ key: "orbs-back", text: t("ti90Eh", { orbCount }), icon: OrbsIcon });
    if (!discounted && !orbCount && (data.type === "TARGETED_OFFER" || offer.reward_status === 2)) {
      badges.push({ key: "promotion", text: t("nb5PC/"), icon: TagIcon, tooltip: t("cNtuKF", { offerName: offer.display_name ?? "" }), expressive: true });
    }
  }
  if (expiry != null && Number.isFinite(expiry) && daysUntil(expiry) <= 60) badges.push({ key: "limited", text: limitedText(expiry) });
  if (selected.premium_type) badges.push({ key: "nitro", text: t("X3Ekj8") });
  if (isOrbsOnly(selected)) badges.push({ key: "orbs", text: t("0TmQRG"), icon: OrbsIcon });
  if (dynamic || isDynamic(selected)) badges.push({ key: "dynamic", text: t("+drfVi"), icon: DiceIcon, tooltip: t("dCou7i") });
  return badges;
}

export function ShopBadge({ badge }: { badge: Badge }) {
  const Icon = badge.icon;
  const content = <Text tag="span" variant="body-xs/semibold" color="none" className={cx("textBadge", badge.expressive ? "textBadgeExpressive" : "shopBadge")}>
    {Icon && <Icon size="xxs" />}<span>{badge.text}</span>
  </Text>;
  if (!badge.tooltip) return content;
  return <Tooltip text={badge.tooltip}><span role="img" aria-label={badge.text} tabIndex={0} className="wc-focus-ring">{content}</span></Tooltip>;
}

export function NitroPriceUpsell({ price, subscribe }: { price: Price; subscribe(): void }) {
  return <div className="shopNitroPrice">
    <Tooltip text={t("MPFyJ5")}><span role="img" aria-label={t("X3Ekj8")}><NitroWheelIcon size="xs" /></span></Tooltip>
    <Text variant="body-xs/medium">{tx("Sv8iic", { price: billingMoney(price.amount, price.currency),
      subscribeNowHook: (children, key) => <button key={key} type="button" className="shopTextButton wc-focus-ring" onClick={subscribe}>{children}</button> })}</Text>
  </div>;
}
