import { expect, test } from "vitest";
import { center, cropArea, outputSize, rasterArea, ratios } from "./geometry";

test("profile and guild headers use different ratios, including on an oversized portrait source", () => {
  const kind = (k: keyof typeof ratios) => {
    const area = cropArea(3400, 5000, center, ratios[k]);
    return outputSize(rasterArea(area, 3400, 5000), k);
  };
  expect(kind("banner")).toEqual({ width: 2400, height: 847 });
  expect(kind("guild-banner")).toEqual({ width: 2400, height: 1350 });
  expect(kind("background")).toEqual({ width: 1280, height: 720 });
  expect(kind("guide")).toEqual({ width: 2400, height: 600 });
  expect(kind("avatar")).toEqual({ width: 1024, height: 1024 });
});

test("the last pixel stays inside the source when both extent and origin round up", () => {
  const area = cropArea(21, 17, { ...center, zoom: 2, x: 100, y: 100 }, 1);
  expect(rasterArea(area, 21, 17)).toEqual({ left: 12, top: 8, width: 9, height: 9, rotation: 0 });
  const narrow = cropArea(1, 21, { ...center, zoom: 2, x: 100, y: 100 }, ratios.banner);
  expect(rasterArea(narrow, 1, 21)).toEqual({ left: 0, top: 20, width: 1, height: 1, rotation: 0 });
});
