import { intToHex } from "./colors";

export type ProfileTheme = readonly [number, number];

export function perceivedBrightness(color: number): number {
  return (299 * (color >> 16) + 587 * ((color >> 8) & 255) + 114 * (color & 255)) / 1000;
}

export function isProfileColor(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffffff;
}

export function rgbHex(value: number): string {
  return intToHex(value) ?? "#000000";
}

export function profileColorHex(value: unknown): string | null {
  return isProfileColor(value) ? rgbHex(value) : null;
}

export function profileThemeColors(value: unknown): ProfileTheme | null {
  if (!Array.isArray(value) || value.length !== 2 || !isProfileColor(value[0]) || !isProfileColor(value[1])) return null;
  return value as [number, number];
}
