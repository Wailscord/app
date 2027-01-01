import { create } from "zustand";
import { on } from "./dispatcher";
import { useExperimentBucket } from "./experiments";

const placements = ["off", "button", "carousel", "quick"] as const;
export type NitroSoundsPlacement = (typeof placements)[number];

export function useNitroSoundsPlacement(): NitroSoundsPlacement {
  return placements[useExperimentBucket("2026-11-nitro-default-sounds")] ?? "off";
}

export const useNitroSoundsSeen = create(() => false);
export const markNitroSoundsSeen = () => useNitroSoundsSeen.setState(true, true);
on("LOGOUT", () => useNitroSoundsSeen.setState(false, true));
