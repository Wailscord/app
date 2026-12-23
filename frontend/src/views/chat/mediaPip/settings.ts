import { create } from "zustand";
import { readJSON, writeJSON } from "@/stores/core";
import { useExperimentBucket } from "@/stores/experiments";
import { pictureCorners, type Corner } from "@/views/audio/picturePosition";

export function useStickyMediaAvailable() {
  const bucket = useExperimentBucket("2026-11-media-picture-in-picture");
  return bucket === 1 && typeof Element !== "undefined" && "moveBefore" in Element.prototype && typeof Element.prototype.moveBefore === "function";
}

export interface MediaSettings { enabled: boolean; size: number; position: Corner }
const key = "MediaPipSettingsStore";

export function mediaSettings(input: Partial<MediaSettings> | null): MediaSettings {
  const position = input?.position;
  const size = input?.size;
  return { enabled: input?.enabled === true, position: position && pictureCorners.includes(position) ? position : "top-left",
    size: typeof size === "number" && Number.isFinite(size) ? Math.min(1, Math.max(0, size)) : 0.1 };
}

export const useMediaSettings = create<MediaSettings>(() => mediaSettings(readJSON(key, null)));
export function setMediaSettings(change: Partial<MediaSettings>) {
  const next = mediaSettings({ ...useMediaSettings.getState(), ...change });
  writeJSON(key, next);
  useMediaSettings.setState(next);
}
