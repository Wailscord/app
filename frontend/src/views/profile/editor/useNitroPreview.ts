import { useState } from "react";
import { announce } from "@/components/common/announce";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import type { ProfileChanges } from "@/stores/actions/account";
import { shuffledPreset, type NitroPreset } from "@/views/settings/nitroPresets";
import type { PreviewProfile } from "@/views/settings/ProfilePreview";

type Trial = Pick<ProfileChanges, "avatar" | "banner" | "themeColors" | "displayNameStyles"> & { avatarDescription?: string; bannerDescription?: string };

export function useNitroPreview(profile: PreviewProfile, nitro: boolean) {
  const [preset, setPreset] = useState<NitroPreset>();
  const [trial, setTrial] = useState<Trial>({});
  const reduced = useReducedMotion();
  const active = !!preset && !nitro;
  const theme = trial.themeColors ?? preset?.theme ?? null;
  const look: PreviewProfile = { ...profile, themeColors: theme, accent: theme?.[0] ?? profile.accent, avatar: trial.avatar ?? profile.avatar,
    banner: trial.banner ?? proxied(reduced ? preset?.still : preset?.banner), styles: trial.displayNameStyles ?? preset?.style };
  function shuffle() {
    const next = shuffledPreset(preset);
    setPreset(next);
    setTrial({});
    announce(t("M2Hj9s", { presetName: t(next.name) }));
  }
  return {
    active, look, trial, shuffle,
    change: (changes: Trial) => setTrial((current) => ({ ...current, ...changes })),
    exit() {
      setPreset(undefined);
      setTrial({});
      announce(t("ZcyFYa"));
    },
  };
}
