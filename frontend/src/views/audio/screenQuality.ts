import type { ScreenQuality } from "@/platform/types";
import { readJSON, writeJSON } from "@/stores/core";

export const ScreenPerk = { FPS60: 1, HD: 2, Source: 4 };
export const resolutions = [720, 1080, 1440, 0] as const;
export const frameRates = [15, 30, 60] as const;
export type CustomQuality = { resolution: ScreenQuality["resolution"]; fps: typeof frameRates[number] };
export type ScreenPreset = "gaming" | "documents";
export type ScreenChoice = ScreenPreset | CustomQuality;
export const standardQuality: CustomQuality = { resolution: 720, fps: 30 };

export function allowedQuality({ resolution, fps }: ScreenQuality, perks = 0): boolean {
  if (fps === 5) return resolution === 0;
  if (!frameRates.includes(fps)) return false;
  switch (resolution) {
    case 0: return !!(perks & ScreenPerk.Source);
    case 720: return fps !== 60 || !!(perks & ScreenPerk.FPS60);
    case 1080:
    case 1440: return !!(perks & ScreenPerk.HD);
    default: return false;
  }
}

export function screenQuality(preset: ScreenPreset, perks = 0): ScreenQuality {
  if (preset === "documents") return { resolution: 0, fps: perks & ScreenPerk.Source ? 15 : 5 };
  if (perks & ScreenPerk.HD) return { resolution: 1440, fps: 60 };
  return { resolution: 720, fps: perks & ScreenPerk.FPS60 ? 60 : 30 };
}

export function lastScreenChoice(account: string): ScreenChoice {
  try {
    const saved = readJSON<ScreenChoice | null>(`ApplicationStreamingSettingStore:${account}`, null);
    if (saved === "documents") return saved;
    if (saved && typeof saved === "object" && resolutions.includes(saved.resolution) && frameRates.includes(saved.fps)) {
      return { resolution: saved.resolution, fps: saved.fps };
    }
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== "SecurityError") throw error;
  }
  return "gaming";
}

export function saveScreenChoice(account: string, choice: ScreenChoice) {
  try {
    writeJSON(`ApplicationStreamingSettingStore:${account}`, choice);
  } catch (error) {
    if (!(error instanceof DOMException) || (error.name !== "QuotaExceededError" && error.name !== "SecurityError")) throw error;
    console.warn("Could not save stream quality", error);
  }
}
