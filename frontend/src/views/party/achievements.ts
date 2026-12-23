import { Browser } from "@wailsio/runtime";
import type { ReactNode } from "react";
import { showToast } from "@/extensions/registry";
import { t, tx, type MessageKey } from "@/i18n";
import type { AchievementId } from "@/stores/partyRules";

export const RARITY_COLORS = ["#1ABC9C", "#3498DB", "#9B59B6", "#E91E63", "#E67E22"] as const;
export const LEGENDARY = 4;

export interface Achievement {
  id: AchievementId;
  name: MessageKey;
  description: MessageKey;
  rarity: 0 | 1 | 2 | 3 | 4;
  hidden?: boolean;
  onAction?(): void;
}

const openVideo = () => void Browser.OpenURL("https://www.youtube.com/watch?v=dQw4w9WgXcQ").catch((error: unknown) => showToast(String(error), { kind: "error" }));

export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: 0, name: "CRLcO+", description: "9+4/CD", rarity: 0 },
  { id: 1, name: "PlhJTk", description: "+QxFMr", rarity: 1 },
  { id: 2, name: "7q1avI", description: "XwAgCF", rarity: 0 },
  { id: 3, name: "NgKcOi", description: "jmzQrA", rarity: 1 },
  { id: 4, name: "q3ekQx", description: "KDk6IG", rarity: 0 },
  { id: 5, name: "k6NlxZ", description: "A4Bi5z", rarity: 1 },
  { id: 6, name: "EPQN54", description: "NS/QvW", rarity: 2 },
  { id: 7, name: "H/xC9h", description: "NECb4t", rarity: 2 },
  { id: 8, name: "24aD8g", description: "YtKoSd", rarity: 3, hidden: true },
  { id: 9, name: "vZm483", description: "QKxjeQ", rarity: 3, hidden: true },
  { id: 10, name: "SxLn1y", description: "7tuql7", rarity: 3, hidden: true },
  { id: 11, name: "hK1RPg", description: "okzLOT", rarity: 4, hidden: true },
  { id: 12, name: "Pa8olZ", description: "KSzHjj", rarity: 4, hidden: true },
  { id: 13, name: "+91bDx", description: "6Zakdf", rarity: 4, hidden: true, onAction: openVideo },
  { id: 14, name: "OdenKS", description: "06/08A", rarity: 0 },
  { id: 15, name: "C88+vm", description: "w4SYNC", rarity: 1 },
  { id: 16, name: "lXhhWS", description: "OxvobM", rarity: 2, hidden: true },
  { id: 17, name: "M4ErfE", description: "sjzx+z", rarity: 3, hidden: true },
  { id: 18, name: "RawXaF", description: "iOsWL1", rarity: 3, hidden: true },
  { id: 19, name: "irv64I", description: "shGZwx", rarity: 4, hidden: true },
];

export const achievementName = ({ name }: Achievement): ReactNode => name === "NgKcOi" ? tx(name) : t(name);
