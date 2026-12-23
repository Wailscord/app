import { Text } from "@/components/common";
import { NitroWheelIcon, OrbsIcon, TagIcon } from "@/icons";
import type { PromotionLabel } from "@/stores/shopPromotions";
import "./promotionTag.css";

export function PromotionTag({ tag }: { tag: PromotionLabel | null }) {
  if (!tag) return null;
  const Icon = tag.icon === "ORBS" ? OrbsIcon : tag.icon === "NITRO" ? NitroWheelIcon : TagIcon;
  return <div className="shopPromotionTag" data-blue={tag.blue || undefined}>
    <Icon size="xs" /><Text variant="body-xs/semibold" color="currentColor">{tag.label}</Text>
    {tag.countdown && <Text variant="footnote/medium" color="currentColor">{tag.countdown}</Text>}
  </div>;
}
