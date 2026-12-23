import type { DisplayNameStyles } from "@/discord/types";
import { hslToRgb } from "./colorSpace";
import { isProfileColor } from "./profileColors";

export const nameFonts = [11, 12, 3, 4, 6, 7, 8, 10, 13, 14, 15, 16] as const;
export const nameEffects = [1, 2, 3, 4, 5, 8, 7] as const;
export type NameFont = typeof nameFonts[number];
export type NameEffect = typeof nameEffects[number];
export interface NameStyle extends DisplayNameStyles {
  font_id: NameFont;
  effect_id: NameEffect;
}

const single = [[2417517], [1874155], [0xc32aff], [0xda0149], [0xf93722], [0xc6a615]];
export const namePresets: Record<NameEffect, number[][]> = {
  1: single,
  2: [[2797222, 16762000], [0xe45eff, 2522592], [8277963, 6802328], [0xefb4aa, 0xe46ce2], [0xf5983c, 0xe55ae7]],
  3: single, 4: single, 5: single,
  8: [
    [0xe9a9d5, 0xa9ddf0, 0xb9a7ee, 0xb9eacb], [0xff6fc2, 0xf54fa8, 0xff9bd6, 0xd96ab7],
    [0xffb57a, 0xff936f, 0xff7c78, 0xf06b8a], [0xc4ed65, 0x98de60, 7130467, 4570214],
    [8173823, 9363664, 0x9d94f5, 6737904], [0xd77bff, 0xb56bff, 0xe45ce5, 9137407],
    [0xd83a5f, 0xc94bcb, 9133311, 0xb06cff],
  ],
  7: [
    [0xfe9242, 3534206, 0xffe047, 0xff4cd2, 5793266], [8316888, 8178687, 8359167, 0xb56dff, 0xf38ad8],
    [7997702, 0xc81e12, 0xf45a18, 0xff9500, 0xffd447],
  ],
};

export const nameDefaults: Record<NameEffect, number[]> = {
  1: [], 2: namePresets[2][0], 3: [6888941], 4: [0xf42098], 5: [1036166], 7: namePresets[7][0], 8: namePresets[8][0],
};

export function validNameStyle(value: unknown): value is NameStyle {
  if (!value || typeof value !== "object") return false;
  const { font_id, effect_id, colors } = value as NameStyle;
  if (!nameFonts.includes(font_id) || !nameEffects.includes(effect_id) || !Array.isArray(colors)) return false;
  if (effect_id === 1 && !colors.length) return true;
  if (colors.length !== namePresets[effect_id][0].length) return false;
  for (const color of colors) if (!isProfileColor(color)) return false;
  return true;
}

export function samePalette(a: number[], b: number[]): boolean {
  return a === b || a.length === b.length && a.every((color, i) => color === b[i]);
}

export function sameNameStyle(a: DisplayNameStyles | null | undefined, b: DisplayNameStyles | null | undefined): boolean {
  if (!a || !b) return a == null && b == null;
  return a.font_id === b.font_id && a.effect_id === b.effect_id && samePalette(a.colors, b.colors);
}

export function gummyPalette(hue: number): number[] {
  return [
    hslToRgb((hue + 342) % 360, 0.54, 0.72), hslToRgb((hue + 355) % 360, 0.66, 0.6),
    hslToRgb((hue + 9) % 360, 0.56, 0.68), hslToRgb((hue + 22) % 360, 0.6, 0.63),
  ];
}

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

export function randomNameStyle(): NameStyle {
  const effect_id = pick(nameEffects);
  return { font_id: pick(nameFonts), effect_id, colors: pick(namePresets[effect_id]) };
}
