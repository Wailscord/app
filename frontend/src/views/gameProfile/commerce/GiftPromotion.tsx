import { useEffect, useState } from "react";
import { Text, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { NitroWheelIcon, OrbsIcon, TagIcon } from "@/icons";
import { loadApplication, useApplications, getApplication } from "@/stores/applications";
import { useExperimentBucket } from "@/stores/experiments";
import { promotionActive, type Storefront } from "./data";

const icons = new Map([["ORBS", OrbsIcon], ["TAG", TagIcon], ["NITRO", NitroWheelIcon]]);
const splitPromotion = "1560319795629527231", splitApplication = "614380482620293151";
const splitDiscounts = [undefined, 10, 15, 20];

const firstPromotion = (storefront?: Storefront) => Object.values(storefront?.promotions ?? {}).at(0);

function timeLeft(end: string) {
  const minutes = Math.floor((Date.parse(end) - Date.now()) / 60_000);
  if (minutes < 0) return;
  if (minutes >= 1440) return t("BXpdIg", { days: Math.floor(minutes / 1440) });
  return minutes >= 60 ? t("PPaJSw", { hours: Math.floor(minutes / 60) }) : t("7Z+aIf", { minutes: Math.max(minutes, 1) });
}

function useTimeLeft(end?: string | null) {
  const [, update] = useState(0);
  useEffect(() => {
    if (!end) return;
    const timer = setInterval(() => update((count) => count + 1), 1000);
    return () => clearInterval(timer);
  }, [end]);
  return end ? timeLeft(end) : undefined;
}

export function GiftPromotion({ storefront }: { storefront?: Storefront }) {
  const promotion = firstPromotion(storefront), stream = promotion?.vc_stream;
  const left = useTimeLeft(promotion?.ends_at);
  if (!stream?.label || promotion?.ends_at && !left) return null;
  const Icon = icons.get(stream.icon ?? "") ?? TagIcon;
  return <div className="callGiftPromotion">
    <Icon size="xs" color="currentColor" />
    <Text variant="body-xs/semibold" color="currentColor">{stream.label}</Text>
    {left && <Text variant="body-xs/medium" color="currentColor">{left}</Text>}
  </div>;
}

function useDealTooltip(storefront?: Storefront) {
  const promotion = firstPromotion(storefront);
  const split = promotion?.id === splitPromotion;
  const discountPercent = splitDiscounts[useExperimentBucket("2026-10-sfp-bloons-orb-split-tender")];
  const name = useApplications(() => getApplication(splitApplication)?.name);
  useEffect(() => { if (split && discountPercent) void loadApplication(splitApplication).catch(() => undefined); }, [split, discountPercent]);
  return split && discountPercent && name ? t("uBLTPw", { discountPercent, applicationName: name }) : promotion?.vc_stream?.tooltip;
}

export function DealBadge({ storefront }: { storefront?: Storefront }) {
  const tooltip = useDealTooltip(storefront), promotion = firstPromotion(storefront);
  if (!promotion || !promotionActive(promotion)) return null;
  return <Tooltip text={tooltip} shouldShow={tooltip ? undefined : false}><div className="callGiftDeal">
    <TagIcon size="xxs" color="currentColor" /><Text variant="body-sm/semibold" color="currentColor">{t("hriMCc")}</Text>
  </div></Tooltip>;
}
