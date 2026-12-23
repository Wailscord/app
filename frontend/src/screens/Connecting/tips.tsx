import type { ReactNode } from "react";
import { KeyCombo } from "@/components/common";
import { getLocale, t, tx, type MessageKey } from "@/i18n";

const tips: (MessageKey | [MessageKey, Record<string, string>])[] = [
  "Ex79K6", "+v5zsT", "RLx6+Y", "Q1PZkN", "x7sfVg", ["PHuQsQ", { tabHook: "tab" }], "il/GZt", ["FVVp79", { F6Hook: "f6", tabHook: "tab" }],
  "5qAKlq", "XpshBc", "7Y1hFH", "UcCW71", "E5Ghfc", "bANqo8", "yOEVDr", "u0Ra/G", "un4cQ7", "2cyYx1", "KCmze1", "I98MEE", "c0YCIx", "z8AvIN",
  "IjX3P1", "lg3Ckc", "4GaLhY", "qHKbUw", "mJxKDw", "iiQBXF", "YPD46Q", "O8Bpga", "xzFwfi", "4G3fsX", "/jPyKC", "8x7D5c", "G6Q8H3", "9Cx+xL",
  "WsZ8dW", "btoe7M", "E6Y0j7", "7KZ81/", "hm7OKu", "H535i+", "08WJUR", "hhtfyi", "on980U", "AL6c01", "iLTeF6", "b3vSu7", "f8ao58", "1v1h8o",
  ["MUlAVW", { quickSwitcherHook: "mod+k" }], ["aes5VI", { markUnreadHook: "alt+click" }], ["md9Svv", { markServerUnreadHook: "shift+esc" }],
  ["X0Tu+u", { navigateUnreadHook: "shift+alt+up", downHook: "down" }], ["AkoeIY", { keyboardShortcutsHook: "mod+/" }],
  ["P9sfAH", { messageNewlineHook: "shift+return" }], ["3Ox33f", { shiftHook: "shift" }], ["enCV6b", { upHook: "up" }],
  "dQ9Wqk",
];

export function randomTip(): ReactNode {
  const count = getLocale().startsWith("en-") ? tips.length : tips.length - 1;
  const tip = tips[Math.floor(Math.random() * count)];
  if (typeof tip === "string") return tip === "1v1h8o" || tip === "c0YCIx" ? tx(tip, { asterisks: "**" }) : t(tip);
  const [key, shortcuts] = tip;
  return tx(key, Object.fromEntries(Object.entries(shortcuts).map(([hook, shortcut]) =>
    [hook, () => <KeyCombo key={hook} shortcut={shortcut} className="connectingKeybind" />])));
}
