import { create } from "zustand";
import { readJSON, writeJSON } from "@/stores/core";
import { useExperimentBucket } from "@/stores/experiments";
import type { LocalClip } from "./library";

export const clipLengths = [30_000, 60_000, 120_000] as const;
export const clipFrameRates = [30, 60] as const;
export const clipResolutions = [480, 720, 1080, 1440, 0] as const;
export const autoDeleteDays = [1, 3, 7, 14, 30] as const;
export type AutoDeleteScope = "all" | "auto" | "manual";

export interface ClipSettings {
  clipsQuality: { resolution: number; frameRate: number; bitratePercent: number };
  clipsLength: number;
  remindersEnabled: boolean;
  autoDeleteEnabled: boolean;
  autoDeleteScope: AutoDeleteScope;
  autoDeleteAfterDays: number;
}

export const defaultClipSettings: ClipSettings = {
  clipsQuality: { resolution: 1080, frameRate: 60, bitratePercent: 75 }, clipsLength: 30_000, remindersEnabled: true,
  autoDeleteEnabled: false, autoDeleteScope: "auto", autoDeleteAfterDays: 7,
};

const key = "ClipsStore";
function load(): ClipSettings {
  const saved = readJSON<Partial<ClipSettings> | null>(key, null);
  return { ...defaultClipSettings, ...saved, clipsQuality: { ...defaultClipSettings.clipsQuality, ...saved?.clipsQuality } };
}

export function useAutoClips() {
  return useExperimentBucket("2026-09-autoclips") >= 1;
}

export const useClipSettings = create(load);

export function updateClipSettings(change: Partial<ClipSettings>) {
  useClipSettings.setState(change);
  writeJSON(key, useClipSettings.getState());
}

export function expiredClips<C extends LocalClip>(clips: readonly C[], posted: ReadonlySet<string>,
  { autoDeleteScope, autoDeleteAfterDays }: Pick<ClipSettings, "autoDeleteScope" | "autoDeleteAfterDays">, now = Date.now()) {
  if (autoDeleteScope === "auto") return [];
  const oldest = now - autoDeleteAfterDays * 86_400_000;
  return clips.filter((clip) => clip.createdAt < oldest && !clip.isFavorite && !posted.has(clip.id));
}
