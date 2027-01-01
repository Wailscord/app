import { useEffect, useState } from "react";
import { Text, cx } from "@/components/common";
import { t } from "@/i18n";
import { ClockIcon, NitroWheelIcon, TagIcon } from "@/icons";
import { promotionActive, type Storefront, type StorefrontPromotion } from "./data";

const DAY = 86_400;

function Countdown({ end }: { end: string }) {
  const left = () => Math.max(0, Math.floor((Date.parse(end) - Date.now()) / 1000));
  const [seconds, setSeconds] = useState(left);
  useEffect(() => {
    const timer = setInterval(() => setSeconds(left()), 1000);
    return () => clearInterval(timer);
  }, [end]);
  if (!seconds) return null;
  if (seconds >= DAY) return <span className="gameCommerceCountdown"><ClockIcon size="sm" color="currentColor" />
    <Text tag="span" variant="body-sm/medium" color="currentColor">{t("BXpdIg", { days: Math.floor(seconds / DAY) })}</Text></span>;
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map((part) => String(part).padStart(2, "0"));
  return <span className="gameCommerceCountdown" role="timer">{parts.map((part, index) => <span key={index}>
    {[...part].map((digit, place) => <Text key={place} tag="span" variant="body-sm/semibold" color="currentColor">{digit}</Text>)}
  </span>)}</span>;
}

export function PromotionText({ promotion, className }: { promotion: StorefrontPromotion; className?: string }) {
  const nitro = promotion.flavor === "nitro";
  const Icon = nitro ? NitroWheelIcon : TagIcon;
  return <div className={cx("gameCommercePromotion", !nitro && "theme-dark", className)} data-nitro={nitro || undefined}>
    <Icon size="xs" color="currentColor" />
    <Text variant="body-sm/normal" color="currentColor">{promotion.storefront?.header_text}</Text>
    {!className && promotion.ends_at && <Countdown end={promotion.ends_at} />}
  </div>;
}

export function StorefrontBanner({ storefront }: { storefront: Storefront }) {
  const promotion = Object.values(storefront.promotions ?? {}).find((entry) => promotionActive(entry) && entry.storefront?.header_text);
  return promotion ? <PromotionText promotion={promotion} /> : null;
}
