import { expect, test } from "vitest";
import { gummyPalette, sameNameStyle, validNameStyle } from "./displayNameOptions";

const solid = { font_id: 11, effect_id: 1, colors: [] };

test("follow text color, explicit black, and removing a style are distinct edits", () => {
  const black = { ...solid, colors: [0] };
  expect(validNameStyle(solid)).toBe(true);
  expect(validNameStyle(black)).toBe(true);
  expect(sameNameStyle(solid, black)).toBe(false);
  expect(sameNameStyle(solid, null)).toBe(false);
  expect(sameNameStyle(undefined, null)).toBe(true);
  expect(sameNameStyle(black, { ...black, colors: [0] })).toBe(true);
  expect(sameNameStyle(black, { ...black, font_id: 12 })).toBe(false);
});

test("palette validation rejects an unoffered font, effect, missing stop or out-of-range channel", () => {
  expect(validNameStyle({ ...solid, font_id: 17 })).toBe(false);
  expect(validNameStyle({ ...solid, effect_id: 6, colors: [1, 2] })).toBe(false);
  expect(validNameStyle({ ...solid, effect_id: 7, colors: [1, 2, 3, 4] })).toBe(false);
  expect(validNameStyle({ ...solid, effect_id: 2, colors: [0, 0xffffff] })).toBe(true);
  for (const colors of [[, 2], [1, -1], [1, 0x1000000], [1, 0.1], [1, "2"], [1], null]) {
    expect(validNameStyle({ ...solid, effect_id: 2, colors })).toBe(false);
  }
});

test("Gummy wraps hue on both sides of red and preserves palette order", () => {
  const red = { font_id: 13, effect_id: 8, colors: gummyPalette(0) };
  expect(red.colors).toEqual(gummyPalette(360));
  expect(validNameStyle(red)).toBe(true);
  expect(red.colors[0] & 255).toBeGreaterThan(red.colors[0] >> 8 & 255);
  expect(red.colors[3] & 255).toBeLessThan(red.colors[3] >> 8 & 255);
  expect(sameNameStyle(red, { ...red, colors: red.colors.toReversed() })).toBe(false);
});
