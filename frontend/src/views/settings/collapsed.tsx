import type { ReactNode } from "react";
import { tx, type MessageKey } from "@/i18n";

const all = ["3H9tCW", "MWryo6", "a00b5G"] as const;
const some = ["O8vNbS", "acXG/W", "5+ldWc"] as const;

export function collapsedSubtitle(titles: string[], limit: 1 | 2 | 3 = 2): ReactNode {
  if (!titles.length) return null;
  const shown = Math.min(limit, titles.length);
  const key: MessageKey = titles.length <= limit ? all[shown - 1] : some[shown - 1];
  return tx(key, { settingOneHook: () => titles[0], settingTwoHook: () => titles[1], settingThreeHook: () => titles[2] });
}
