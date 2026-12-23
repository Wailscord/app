import type { MessageKey } from "@/i18n";
import type { ClientTheme } from "./clientTheme";

export interface ThemePreset {
  id: number;
  key: MessageKey;
  theme: ClientTheme["theme"];
  gradient: string;
  primary: string;
  secondary: string;
}

function preset(id: number, key: MessageKey, theme: ThemePreset["theme"], angle: number, ...stops: [string, number][]): ThemePreset {
  const gradient = `linear-gradient(${angle}deg, ${stops.map(([color, position]) => `${color} ${position}%`).join(", ")})`;
  return { id, key, theme, gradient, primary: stops[0][0], secondary: (stops.at(-1) ?? stops[0])[0] };
}

export const THEME_PRESETS = [
  preset(0, "kCdS4d", "light", 180, ["#56b69f", 6.15], ["#63bc61", 48.7], ["#9eca67", 93.07]),
  preset(1, "S4UnEz", "light", 180, ["#f3b336", 31.1], ["#ee8558", 67.09]),
  preset(2, "48xnKc", "light", 148.71, ["#3a7ca1", 5.64], ["#7f7eb9", 26.38], ["#7f7eb9", 49.92], ["#3a7ca1", 73.12]),
  preset(3, "G4HsBJ", "light", 38.08, ["#efaab3", 3.56], ["#efd696", 35.49], ["#a6daa2", 68.78]),
  preset(4, "NAt885", "light", 154.19, ["#9f4175", 8.62], ["#c49064", 48.07], ["#a6953d", 76.04]),
  preset(5, "godtzA", "light", 180.14, ["#f4abb8", 8.5], ["#b1c2fc", 94.28]),
  preset(6, "hlS2xq", "light", 179.52, ["#a4c0f7", 7.08], ["#a9e4e8", 34.94], ["#b0e2b8", 65.12], ["#cfdfa2", 96.23]),
  preset(7, "abMn9y", "light", 38.99, ["#e7dbd0", 12.92], ["#dfd0b2", 32.92], ["#e0d6a3", 52.11]),
  preset(8, "JKDra4", "darker", 141.68, ["#48288c", 27.57], ["#db7f4b", 71.25]),
  preset(9, "kwc8Us", "darker", 128.92, ["#0eb5bf", 3.94], ["#4c0ce0", 26.1], ["#a308a7", 39.82], ["#9a53ff", 56.89], ["#218be0", 76.45]),
  preset(10, "TeA/j8", "darker", 162.27, ["#142215", 11.2], ["#2d4d39", 29.93], ["#454c32", 48.64], ["#5a7c58", 67.85], ["#a98e4b", 83.54]),
  preset(11, "blIucj", "darker", 64.92, ["#950909", 16.17], ["#000000", 72]),
  preset(12, "O1yOXG", "darker", 48.17, ["#5348ca", 11.21], ["#140730", 61.92]),
  preset(13, "1swi9s", "darker", 170.82, ["#895240", 14.61], ["#8f4343", 74.62]),
  preset(14, "So2Wuh", "darker", 180, ["#665069", 12.84], ["#91a3d1", 85.99]),
  preset(15, "a22o48", "darker", 179.14, ["#647962", 1.91], ["#588575", 48.99], ["#6a8482", 96.35]),
  preset(17, "Bf294R", "darker", 148.71, ["#3a7ca1", 5.64], ["#58579a", 26.38], ["#58579a", 49.92], ["#3a7ca1", 73.12]),
  preset(18, "p+XCta", "darker", 180, ["#01a89e", 0], ["#7d60ba", 50], ["#b43898", 100]),
  preset(20, "d5Ar+j", "darker", 161.03, ["#af1a6c", 18.79], ["#c26b20", 49.76], ["#e7a525", 80.72]),
  preset(21, "Je1FWC", "darker", 239.16, ["#062053", 10.39], ["#191fbb", 26.87], ["#13929a", 48.31], ["#218573", 64.98], ["#051a81", 92.5]),
  preset(19, "Z+Un40", "darker", 69.98, ["#857664", 14.14], ["#5b4421", 60.35]),
  preset(22, "Mfoe3p", "darker", 47.61, ["#2c3fe7", 11.18], ["#261d83", 64.54]),
] as const;

export const MEMORY_LANE = preset(16, "mFinbb", "light", 180, ["#7289da", 4], ["#4e5d94", 96]);

const byId = new Map([...THEME_PRESETS, MEMORY_LANE].map((p) => [p.id, p]));
export function themePreset(id: unknown): ThemePreset | undefined {
  return typeof id === "number" ? byId.get(id) : undefined;
}
