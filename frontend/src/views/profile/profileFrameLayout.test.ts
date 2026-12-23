import { expect, test } from "vitest";
import type { ShopItem } from "@/stores/actions/shop";
import { borderCopies, frameInsets, profileFrameLayout } from "./profileFrameLayout";

const layer = { id: "1_staple_top", type: "staple", anchor: "top", order: "front" };
const item: ShopItem = { type: 3, sku_id: "1400000000000000003", inner_width: 1200, overflow_horizontal: 56,
  overflow_top: 304, overflow_bottom: 212, layers: [layer] };

test("modal removes bottom staples on both tiers but keeps bottom rails and the catalog paint order", () => {
  const layers = [layer, { ...layer, id: "base", anchor: "bottom" },
    { ...layer, id: "rail", type: "rail", anchor: "bottom", order: "back", responsive: true },
    { ...layer, id: "edge", type: "border", anchor: "center" },
    { ...layer, id: "base-shadow", anchor: "bottom", order: "back" }];
  expect(profileFrameLayout({ ...item, layers }, true)?.layers.map((l) => l.id)).toEqual([layer.id, "rail", "edge"]);
  expect(profileFrameLayout({ ...item, layers: [layers[1]] }, true)).toBeUndefined();
  expect(profileFrameLayout({ ...item, layers: [layers[1]] }, false)?.layers[0].anchor).toBe("bottom");
});

test("invalid catalog data cannot select paths, add duplicate layers or inject CSS lengths", () => {
  const invalid = ["", ".", "..", "bad/name", "x%2fy", "/assets/a", "a?b", "x\"", "https://example.org", "a\n"];
  const layers = [...invalid.map((id) => ({ ...layer, id })), layer, { ...layer, order: "back" },
    { ...layer, id: "extra", type: "unknown" }, { ...layer, id: "unsafe", anchor: "url(x)" }];
  expect(profileFrameLayout({ ...item, layers }, false)?.layers).toEqual([layer]);
  expect(profileFrameLayout({ ...item, sku_id: "18446744073709551616" }, false)).toBeUndefined();
  for (const inner_width of [0, -1, 0.1, Infinity, NaN, undefined]) {
    expect(profileFrameLayout({ ...item, inner_width }, false)).toBeUndefined();
  }
  for (const overflow_top of [-1, Infinity, NaN, Number.MAX_SAFE_INTEGER, "10px" as unknown as number]) {
    expect(profileFrameLayout({ ...item, overflow_top }, false)).toBeUndefined();
  }
});

test("narrow cards reserve each edge at the inner width scale without rounding fractional margins", () => {
  expect(frameInsets(item, 300)).toEqual({ top: 76, bottom: 53, side: 14 });
  expect(frameInsets(item, 225)).toEqual({ top: 57, bottom: 39.75, side: 10.5 });
  expect(frameInsets({ ...item, overflow_horizontal: -1 }, 300)).toBeUndefined();
  expect(frameInsets({ ...item, inner_width: 0 }, 300)).toBeUndefined();
  for (const width of [0, -1, NaN, Infinity]) expect(frameInsets(item, width)).toBeUndefined();
});

test("borders use the width including side overflow and cover one extra tile across fractional resizes", () => {
  const image = { naturalWidth: 1312, naturalHeight: 640 };
  expect(borderCopies(image, { width: 328, height: 480 })).toBe(4);
  expect(borderCopies(image, { width: 327, height: 480 })).toBe(5);
  expect(borderCopies(image, { width: 328, height: 481 })).toBe(5);
  expect(borderCopies(image, { width: 0, height: 480 })).toBe(5);
  expect(borderCopies({ ...image, naturalWidth: 0 }, { width: 328, height: 480 })).toBe(5);
});
