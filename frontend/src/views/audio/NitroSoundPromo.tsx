import type { RefObject } from "react";
import { Button, DiscoveryCoachmark, TextBadge } from "@/components/common";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent, useDiscoveryContentDismissed } from "@/stores/discovery";
import { useNitroSoundsPlacement, useNitroSoundsSeen } from "@/stores/nitroSounds";
import { settingError } from "@/views/settings/prefs";
import { useNitroSounds } from "./soundLibrary";

const { DEFAULT_NITRO_SOUNDS_COACHMARK: coachmark, DEFAULT_NITRO_SOUNDS_SUGGESTED_POPOVER: takeover, DEFAULT_NITRO_SOUNDS_CAROUSEL_PREVIEW: carousel } = DiscoveryContent;
const CDN = "https://cdn.discordapp.com/assets/content";

function dismiss(...contents: (typeof coachmark | typeof takeover | typeof carousel)[]) {
  for (const content of contents) void dismissDiscoveryContent(content).catch(settingError);
}

interface PromoOptions {
  allowed: boolean;
  open: boolean;
  full: boolean;
  openNitro(): void;
}

export function useNitroSoundPromo({ allowed, open, full, openNitro }: PromoOptions) {
  const placement = useNitroSoundsPlacement();
  const count = useNitroSounds(allowed && placement !== "off").length;
  const ready = allowed && count > 0;
  const tip = useDiscoveryContent(coachmark, ready && placement === "button" && !open);
  const quick = useDiscoveryContent(takeover, ready && placement === "quick" && !full);
  const tipDone = useDiscoveryContentDismissed(coachmark);
  const banner = useDiscoveryContent(carousel, ready && full && (placement !== "button" || tipDone));
  const bannerDone = useDiscoveryContentDismissed(carousel);
  const seen = useNitroSoundsSeen();
  return {
    count, tip, active: tip || quick, glow: tip || quick || (ready && placement === "carousel" && !bannerDone && !seen),
    quick: quick ? { dismiss: () => dismiss(carousel), view: () => { dismiss(carousel, takeover); openNitro(); } } : undefined,
    banner: banner ? { dismiss: () => dismiss(coachmark, takeover, carousel), view: openNitro } : undefined,
    closeTip: () => dismiss(coachmark),
    tryIt: () => { dismiss(coachmark, carousel); openNitro(); },
    leave: () => { if (open && !full && quick) dismiss(takeover); },
  };
}

function Clip() {
  return <video autoPlay muted playsInline aria-hidden onEnded={({ currentTarget }) => {
    currentTarget.currentTime = 5;
    void currentTarget.play().catch(() => undefined);
  }}>
    <source src={proxied(`${CDN}/c23ef35b05707f9b0183b9f65d246337619cd7a5e27af5cb0a5a895915cfcfdc.mov`)} type='video/quicktime; codecs="hvc1"' />
    <source src={proxied(`${CDN}/1817f476e92da9ec4b59da365313dca77246e4f07a24c7c64a78b06eea62211a.webm`)} type="video/webm" />
  </video>;
}

export function NitroSoundsCoachmark({ promo, target }: { promo: ReturnType<typeof useNitroSoundPromo>; target: RefObject<HTMLButtonElement | null> }) {
  return <DiscoveryCoachmark shown={promo.tip} target={target} position="top" align="center" gradient="nitro-pink" graphicSize="lg" badge={<TextBadge>{t("oW0eUd")}</TextBadge>}
    title={t("DNhduu", { count: promo.count })} body={t("LC5GUk")} graphic={<Clip />} onClose={promo.closeTip}
    actions={<Button size="small" onClick={promo.tryIt}>{t("sMaBDv")}</Button>} />;
}
