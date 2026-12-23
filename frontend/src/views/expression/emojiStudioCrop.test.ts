import { expect, test } from "vitest";
import { animatedArea, clampEdit, editArea, initialEdit, untouched } from "./emojiStudioCrop";

const wide = { width: 200, height: 100 };

test("a wide image opens filled and pans only along its long side", () => {
  const edit = initialEdit(wide);
  expect(edit.zoom).toBe(2);
  expect(clampEdit({ ...edit, x: 999, y: 50 }, wide, false)).toMatchObject({ x: 144, y: 0 });
  expect(editArea({ ...edit, x: 144 }, wide)).toMatchObject({ left: 0, top: 0, width: 100, height: 100 });
});

test("a still image may leave empty borders but an animation keeps only its own pixels", () => {
  expect(editArea(untouched, wide)).toMatchObject({ left: 0, top: -50, width: 200, height: 200 });
  expect(animatedArea(untouched, wide)).toMatchObject({ area: { left: 0, top: 0, width: 200, height: 100 }, output: { width: 128, height: 64 } });
});

test("turning swaps the sides", () => {
  expect(editArea({ ...untouched, rotation: 90 }, wide)).toMatchObject({ left: -50, top: 0, rotation: 90 });
});
