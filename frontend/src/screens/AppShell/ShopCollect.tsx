import { Browser } from "@wailsio/runtime";
import { useCallback, useContext, useState, type ReactNode } from "react";
import { Button, Heading, Text, Tooltip } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { CircleInformationIcon, ClockIcon } from "@/icons";
import { MarkdownNodes, parseEmbedDescription } from "@/markdown";
import { canApplyShopProduct, fetchShopProduct, shopImage, type ShopProduct } from "@/stores/actions/shop";
import { claimShopReward, collectCard, type CollectCardData, type CollectOffer } from "@/stores/shopPromotions";
import { ShopOwnershipChange } from "./ShopCard";
import { usePurchase } from "./shopCheckout/usePurchase";
import { useShopRequest } from "./useShopRequest";
import "./shopCollect.css";

const filled = "var(--status-positive)";
const RADIUS = 57;
const point = (angle: number) => `${60 + RADIUS * Math.cos(angle)} ${60 + RADIUS * Math.sin(angle)}`;

function ProgressRing({ current, target, color = filled, label, children }: { current: number; target: number; color?: string; label?: string; children: ReactNode }) {
  const count = Math.round(target), gap = 4 / 60, full = 2 * Math.PI * RADIUS;
  const ratio = target > 0 ? Math.min(1, Math.max(.025, current / target)) : .025;
  return <div className="shopCollect-ring" role="progressbar" aria-valuemin={0} aria-valuemax={target} aria-valuenow={current} aria-valuetext={label}>
    {children}
    <svg viewBox="0 0 120 120" aria-hidden>
      {count > 1 && count <= 12 ? Array.from({ length: count }, (_, index) => {
        const start = -Math.PI / 2 + index * 2 * Math.PI / count + gap / 2, end = start + 2 * Math.PI / count - gap;
        return <path key={index} d={`M ${point(start)} A ${RADIUS} ${RADIUS} 0 0 1 ${point(end)}`} stroke={index < Math.floor(current) ? color : "var(--background-mod-strong)"} />;
      }) : <><circle cx={60} cy={60} r={RADIUS} stroke="var(--background-mod-strong)" />
        <circle cx={60} cy={60} r={RADIUS} stroke={color} strokeDasharray={full} strokeDashoffset={full * (1 - ratio)} /></>}
    </svg>
  </div>;
}

function UseReward({ product, variant }: { product: ShopProduct; variant: "overlay-primary" | "overlay-secondary" }) {
  const { busy, act, ui } = usePurchase(product, useContext(ShopOwnershipChange));
  if (!canApplyShopProduct(product)) return null;
  return <><Button variant={variant} submitting={busy} onClick={() => void act("apply")}>{t("MAS7uK")}</Button>{ui}</>;
}

function RewardAction({ offer, card }: { offer: CollectOffer; card: CollectCardData }) {
  const [claiming, setClaiming] = useState(false);
  const refreshOwned = useContext(ShopOwnershipChange);
  const { data: product } = useShopRequest(useCallback(() => card.reward ? fetchShopProduct(card.reward) : Promise.resolve(undefined), [card.reward]));
  const variant = card.theme === "light" ? "overlay-secondary" : "overlay-primary";
  async function claim() {
    setClaiming(true);
    try {
      await claimShopReward(offer.id);
      refreshOwned();
    } catch { showToast(t("F8FvUy"), { kind: "error" }); }
    finally { setClaiming(false); }
  }
  if (card.state === "earned") return <Button variant={variant} submitting={claiming} onClick={() => void claim()}>{t("pVBlCH")}</Button>;
  return card.state === "consumed" && product ? <UseReward product={product} variant={variant} /> : null;
}

export function CollectCard({ offer, condensed }: { offer: CollectOffer; condensed?: boolean }) {
  const card = collectCard(offer);
  if (!card) return null;
  const { ring, color, progressText, timeLeft, article } = card;
  const src = shopImage(card.art), background = condensed ? undefined : shopImage(card.background);
  const art = <img className="shopCollect-art" src={src} alt="" />;
  const heading = condensed && ring ? progressText : card.title;
  const time = timeLeft && <span className="shopCollect-pill"><ClockIcon size="xxs" /><Text tag="span" variant="body-xs/medium" color="none">{timeLeft}</Text></span>;
  return <div className={condensed ? "shopCollect is-condensed" : `shopCollect theme-${card.theme}`} style={background ? { backgroundImage: `url("${background}")` } : undefined}>
    {src && (ring ? <ProgressRing {...ring} color={color} label={progressText}>{art}</ProgressRing> : art)}
    <div className="shopCollect-text">
      {heading && <Heading variant={condensed ? "heading-md/semibold" : "heading-lg/semibold"}><MarkdownNodes nodes={parseEmbedDescription(heading)} /></Heading>}
      {!condensed && card.description && <Text tag="div" variant="body-sm/medium" color="text-subtle"><MarkdownNodes nodes={parseEmbedDescription(card.description)} /></Text>}
      {condensed ? <>{time}<RewardAction offer={offer} card={card} /></> : <div className="shopCollect-pills">
        {progressText && <span className="shopCollect-pill"><i style={{ background: color ?? filled }} /><Text tag="span" variant="body-xs/medium" color="none">{progressText}</Text></span>}
        {time}</div>}
    </div>
    {!condensed && <div className="shopCollect-actions">
      <RewardAction offer={offer} card={card} />
      {card.state !== "earned" && article && <Tooltip text={t("FdGl5A")}><Button variant="overlay-secondary" icon={CircleInformationIcon} aria-label={t("FdGl5A")}
        onClick={() => void Browser.OpenURL(`https://support.discord.com/hc/articles/${encodeURIComponent(article)}`)} /></Tooltip>}
    </div>}
  </div>;
}
