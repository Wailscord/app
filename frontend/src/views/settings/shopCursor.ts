import type { CSSProperties } from "react";
import { useExperimentBucket } from "@/stores/experiments";
import { proxied } from "@/platform/native";
import { useLocalPrefs } from "./prefs";
import "./shopCursor.css";

export const cursorExperiment = "2025-10-collectibles-custom-cursors";
const content = "https://cdn.discordapp.com/assets/content/";

export function useShopCursor() {
  const eligible = useExperimentBucket(cursorExperiment) === 1;
  const enabled = useLocalPrefs((s) => s.enableCustomCursor);
  if (!eligible || !enabled) return;
  return { className: "custom-cursors", style: {
    "--custom-cursor": `url("${proxied(`${content}7cf4e05a49bc0c1e6f89a5d84cf69ede62a9f0ad5371791a0d5c31128c04dbaa.png`)}") 0 0, auto`,
    "--custom-cursor-pointer": `url("${proxied(`${content}5d7c00d4176531e29ddf9d0be9682693461543bf23cb8f5e206b5f5db6e282d3.png`)}") 4 0, pointer`,
  } as CSSProperties };
}
