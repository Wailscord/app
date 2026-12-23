import { t } from "@/i18n";
import { boostTierLimits } from "./BoostTierTable";

export function tierPerks(tier: 1 | 2 | 3): string[] {
  const { emoji, sounds } = boostTierLimits[tier];
  switch (tier) {
    case 1: return [t("Tlz0x1", { numEmojiSlots: emoji }), t("v+MIfo", { numSoundboardSlots: sounds }), t("PbAyub"), t("WH+OeI")];
    case 2: return [t("y4ft4D"), t("aFRl53", { uploadSizeLimit: t("M6qV8j") }), t("6PV6Qc"), t("1a5rjl")];
    case 3: return [t("adNGjW"), t("aFRl53", { uploadSizeLimit: t("yMOW8D") }), t("Tsljqo"), t("nRKlmC")];
  }
}
