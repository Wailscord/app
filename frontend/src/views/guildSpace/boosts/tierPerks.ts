import type { ComponentType } from "react";
import { GifIcon, HeadphonesIcon, ImagesIcon, ReactionIcon, ScreenArrowIcon, ShieldUserIcon, SoundboardIcon, StarIcon, UploadIcon, type IconProps } from "@/icons";
import { t } from "@/i18n";
import { boostTierLimits } from "./BoostTierTable";

export interface TierPerk { icon: ComponentType<IconProps>; text: string }

export function tierPerks(tier: 1 | 2 | 3): TierPerk[] {
  const { emoji, sounds } = boostTierLimits[tier];
  switch (tier) {
    case 1: return [
      { icon: ReactionIcon, text: t("Tlz0x1", { numEmojiSlots: emoji }) }, { icon: SoundboardIcon, text: t("v+MIfo", { numSoundboardSlots: sounds }) },
      { icon: GifIcon, text: t("PbAyub") }, { icon: HeadphonesIcon, text: t("WH+OeI") }];
    case 2: return [
      { icon: ScreenArrowIcon, text: t("y4ft4D") }, { icon: UploadIcon, text: t("aFRl53", { uploadSizeLimit: t("M6qV8j") }) },
      { icon: ShieldUserIcon, text: t("6PV6Qc") }, { icon: ImagesIcon, text: t("1a5rjl") }];
    case 3: return [
      { icon: StarIcon, text: t("adNGjW") }, { icon: UploadIcon, text: t("aFRl53", { uploadSizeLimit: t("yMOW8D") }) },
      { icon: HeadphonesIcon, text: t("Tsljqo") }, { icon: GifIcon, text: t("nRKlmC") }];
  }
}
