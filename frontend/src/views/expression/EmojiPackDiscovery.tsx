import type { RefObject } from "react";
import { Button, Text, TextBadge, Tooltip } from "@/components/common";
import { DiscoveryCoachmark } from "@/components/common/DiscoveryCoachmark";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { NitroWheelIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { packExperiment } from "@/stores/emojiPacks";
import { useExperimentBucket } from "@/stores/experiments";
import { openEmojiPacks, useHasEmojiPackTarget } from "@/views/chat/emojiPackTarget";
import { useDiscoveryVisibility } from "@/views/discovery";
import { settingError } from "@/views/settings/prefs";
import "./emojiPackDiscovery.css";

const still = "https://cdn.discordapp.com/assets/content/5981958b8cc17387911929588ea3d63ce0b2d5469feb0d0b304482312f877a82.svg";
const animated = "https://cdn.discordapp.com/assets/content/31005fc3700808e96f5863cc2e9396930e592fdffcd85e1ec942d10c8b3fc2c9.webp";
const popover = DiscoveryContent.DEFAULT_EMOJIS_POPOVER;
const banner = DiscoveryContent.DEFAULT_EMOJIS_PACKS_DISCOVERY_DOT;

export function EmojiPackCoachmark({ channelId, target }: { channelId: string; target: RefObject<HTMLButtonElement | null> }) {
  const enabled = useExperimentBucket(packExperiment) === 1;
  const targetReady = useHasEmojiPackTarget(channelId);
  const quiet = useDiscoveryVisibility(enabled && targetReady);
  const visible = useDiscoveryContent(popover, quiet);
  const reduce = useReducedMotion();
  const close = () => { void dismissDiscoveryContent(popover).catch(settingError); };
  if (!visible) return null;
  return <DiscoveryCoachmark shown target={target} align="center" position="top" onClose={close} gradient="nitro-pink"
    graphic={<img src={proxied(reduce ? still : animated)} alt="" className="emojiPackIllustration" />}
    badge={<TextBadge expressive>{t("oW0eUd")}</TextBadge>} title={t("6mcVBm")} body={t("RhpNnh")}
    actions={<Button onClick={() => { close(); openEmojiPacks(channelId); }}>{t("HtUpwy")}</Button>} />;
}

export function usePackDiscovery(enabled: boolean) {
  return useDiscoveryContent(banner, enabled);
}

export function dismissPackDiscovery() {
  void dismissDiscoveryContent(banner).catch(settingError);
}

export const packBannerHeight = 127;

export function PackDiscoveryBanner({ onView, onDismiss }: { onView(): void; onDismiss(): void }) {
  return <section className="emojiPackBanner" style={{ height: packBannerHeight }} aria-label={t("0+5+Oy")}>
    <div className="emojiPackBannerCopy">
      <div><NitroWheelIcon size="xs" /><Text variant="body-sm/semibold">{t("0+5+Oy")}</Text><TextBadge>{t("oW0eUd")}</TextBadge></div>
      <Text variant="body-sm/medium" lineClamp={2}>{t("6mcVBm")}</Text>
      <Button variant="secondary" size="small" onClick={onView}>{t("Nj8Y3C")}</Button>
    </div>
    <img alt="" src={proxied(still)} />
    <Tooltip text={t("WAI6xu")}><Button variant="icon-only" size="small" className="emojiPackDismiss" aria-label={t("WAI6xu")} icon={XSmallIcon} onClick={onDismiss} /></Tooltip>
  </section>;
}
