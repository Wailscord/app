import { hsv, rgb } from "./colorSpace";
import { hexToInt } from "./colors";
import { rgbHex } from "./profileColors";
import type { ThemePreset } from "./themePresets";

export interface CustomColors {
  colors: string[];
  gradientAngle: number;
  baseMix: number;
}
export interface ClientTheme extends CustomColors {
  theme: "light" | "darker";
}

export const MAX_THEME_COLORS = 5;
export const DEFAULT_COLORS: CustomColors = { colors: ["#5865F2"], gradientAngle: 0, baseMix: 74 };

function within(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max;
}

export function readColors(raw: unknown, shared = false): CustomColors | undefined {
  if (!raw || typeof raw !== "object") return;
  const data = raw as Record<string, unknown>;
  const { colors } = data;
  const gradientAngle = (shared ? data.gradient_angle : data.gradientAngle) ?? 0;
  const baseMix = shared ? data.base_mix : data.baseMix ?? 0;
  if (!Array.isArray(colors) || colors.length < 1 || colors.length > MAX_THEME_COLORS ||
      !within(gradientAngle, 360) || !within(baseMix, 100)) return;
  const hex = shared ? /^[\da-f]{6}$/i : /^#[\da-f]{6}$/i;
  for (const color of colors) if (typeof color !== "string" || !hex.test(color)) return;
  return { colors: shared ? colors.map((color) => `#${color}`) : colors, gradientAngle, baseMix };
}

export function sharedTheme(raw: unknown): ClientTheme | undefined {
  if (!raw || typeof raw !== "object" || !("base_theme" in raw) || !within(raw.base_theme, 4)) return;
  const colors = readColors(raw, true);
  if (colors) return { ...colors, theme: raw.base_theme === 2 ? "light" : "darker" };
}

export function themeGradient({ colors, gradientAngle }: CustomColors): string {
  const stops = colors.length === 1 ? `${colors[0]}, ${colors[0]}` : colors.join(", ");
  return `linear-gradient(${gradientAngle}deg, ${stops})`;
}

function linear(byte: number): number {
  const c = byte / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function luminance(color: number): number {
  return 0.2126 * linear(color >> 16) + 0.7152 * linear((color >> 8) & 255) + 0.0722 * linear(color & 255);
}

export function presetVariables(preset: ThemePreset): Record<string, string> {
  return {
    "--custom-theme-background": preset.gradient,
    "--custom-theme-primary-color": preset.primary,
    "--custom-theme-secondary-color": preset.secondary,
    ...paletteTints(hexToInt(preset.primary), hexToInt(preset.secondary), 38),
  };
}

export function paletteTints(first: number, last: number, textMix: number): Record<string, string> {
  const reverse = luminance(first) > luminance(last);
  const light = hsv(reverse ? first : last).hue;
  const dark = hsv(reverse ? last : first).hue || light;
  const blue = (hue: number) => hue >= 200 && hue <= 300;
  return {
    "--custom-theme-base-color-amount": "50%",
    "--custom-theme-text-color-amount": `${textMix}%`,
    "--custom-theme-base-color-light-hsl": `${light} 100% 90%`,
    "--custom-theme-base-color-light": `hsl(${light} 100% 90%)`,
    "--custom-theme-text-color-light": `hsl(${dark} 100% ${blue(dark) ? 25 : 15}%)`,
    "--custom-theme-base-color-dark-hsl": `${dark} 100% 5%`,
    "--custom-theme-base-color-dark": `hsl(${dark} 100% 5%)`,
    "--custom-theme-text-color-dark": `hsl(${light} 100% ${blue(light) ? 80 : 95}%)`,
  };
}

function tint(color: number, light: boolean, mix: number) {
  const { hue, saturation, value } = hsv(color);
  const l = value * (1 - saturation / 2);
  const s = l === 0 || l === 1 ? 0 : (value - l) / Math.min(l, 1 - l);
  const base = `${hue} 100% ${light ? 90 : 5}%`;
  const text = Math.round(light ? 0.05 * mix : 100 - 0.1 * mix);
  const mode = light ? "light" : "dark";
  return {
    [`--custom-theme-base-color-${mode}-hsl`]: base,
    [`--custom-theme-base-color-${mode}`]: `hsl(${base})`,
    [`--custom-theme-text-color-${mode}`]: `hsl(${hue} ${s * 100}% ${text}%)`,
  };
}

export function themeVariables(theme: CustomColors, light: boolean): Record<string, string> {
  let min = Infinity, max = -Infinity, dark = 0, bright = 0;
  for (const hex of theme.colors) {
    const color = hexToInt(hex);
    const value = luminance(color);
    if (value < min) { min = value; dark = color; }
    if (value > max) { max = value; bright = color; }
  }
  const mix = 100 - theme.baseMix;
  return {
    "--custom-theme-background": themeGradient(theme),
    "--custom-background-gradient-opacity-mix-amount": ((30 + 0.7 * mix) / 100).toFixed(2),
    "--custom-theme-base-color-amount": `${light ? 30 - 0.2 * theme.baseMix : 60 + 0.4 * mix}%`,
    "--custom-theme-text-color-amount": light ? "40%" : "30%",
    ...tint(dark, false, mix), ...tint(bright, true, mix),
  };
}

export function rotateHue(hex: string, degrees: number): string {
  const color = hsv(hexToInt(hex));
  color.hue = (color.hue + degrees + 360) % 360;
  return rgbHex(rgb(color));
}

const PALETTE = ["#94E0CF", "#9AF0B1", "#9A90FF", "#9A53FF", "#FDA6E4", "#FFE6C0", "#EFB4AA",
  "#56B69F", "#29C566", "#5348CA", "#6D24D4", "#CA48C8", "#F0AE29", "#DF4232"];

function complementaryBlend(a: string, b: string): string {
  const x = hexToInt(a), y = hexToInt(b);
  let blend = 0;
  for (const shift of [16, 8, 0]) {
    const left = (x >> shift) & 255, right = (y >> shift) & 255;
    blend |= Math.round(Math.sqrt((left ** 2 + right ** 2) / 2)) << shift;
  }
  return rgbHex(blend);
}

function randomStops(): string[] {
  const index = Math.floor(Math.random() * PALETTE.length);
  const first = PALETTE[index];
  switch (Math.floor(Math.random() * 5)) {
    case 0: return [first, PALETTE[(index + 1 + Math.floor(Math.random() * (PALETTE.length - 1))) % PALETTE.length]];
    case 1: return [rotateHue(first, -30), first, rotateHue(first, 30)];
    case 2: {
      const last = rotateHue(first, 180);
      return [first, complementaryBlend(first, last), last];
    }
    case 3: return [first, rotateHue(first, 150), rotateHue(first, 210)];
    default: return [first, rotateHue(first, 120), rotateHue(first, 240)];
  }
}

export function randomColors(): CustomColors {
  return { colors: randomStops(), gradientAngle: 45 * Math.floor(Math.random() * 8), baseMix: 20 * (1 + Math.floor(Math.random() * 4)) };
}
