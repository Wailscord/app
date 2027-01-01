import { expect, test } from "vitest";
import { burstIndex, recolorBurst } from "./burstArt";
import { embeddedJSON } from "./chunkLottie";
import { animationColors, dominantColors } from "./expressionColors";
import { indexAt, previewIndex } from "./reorder";

test("reads the animation out of a Discord script", () => {
  const source = String.raw`"use strict";(self.chunk=self.chunk||[]).push([[1],{2(a){a.exports=JSON.parse('{"nm":"it\'s","x":"a\\"b"}')}}]);`;
  expect(JSON.parse(embeddedJSON(source))).toEqual({ nm: "it's", x: 'a"b' });
  expect(() => embeddedJSON("<html>")).toThrow();
});

test("picks a stable burst and recolors only its two marker colors", () => {
  expect(burstIndex("message1party")).toBe(burstIndex("message1party"));
  const colored = recolorBurst('{"a":[1,0,0,1],"b":[0,0,1,1],"c":[0,1,0,1]}', "#3366cc");
  expect(colored).not.toContain("[1,0,0,1]");
  expect(colored).not.toContain("[0,0,1,1]");
  expect(colored).toContain("[0,1,0,1]");
  expect(() => JSON.parse(colored)).not.toThrow();
});

test("finds the main colors and skips white, dark and clear pixels", () => {
  const pixels = [[255, 0, 0, 255], [255, 0, 0, 255], [0, 0, 255, 255], [255, 255, 255, 255], [10, 10, 10, 255], [0, 255, 0, 0]];
  expect(dominantColors(new Uint8ClampedArray(pixels.flat()))).toEqual(["#ff0000", "#0000ff"]);
  const fill = (c: number[]) => ({ ty: "fl", c: { k: c }, o: { k: 100 } });
  expect(animationColors({ layers: [fill([0, 1, 0, 1]), fill([1, 0, 0, 1]), fill([1, 0, 0, 1]), fill([1, 1, 1, 1])] })).toEqual(["#ff0000", "#00ff00"]);
});

test("moves the other favorites out of the way of a dragged one", () => {
  const order = (from: number, to: number) => [0, 1, 2, 3].map((index) => previewIndex(index, { from, to }));
  expect(order(0, 2)).toEqual([2, 0, 1, 3]);
  expect(order(3, 1)).toEqual([0, 2, 3, 1]);
  expect(order(1, 1)).toEqual([0, 1, 2, 3]);
});

test("finds the favorite under the pointer and ignores points outside the rows", () => {
  const grid = { columns: 3, count: 5, pitch: 50, cell: 48, inset: 12, header: 40 };
  expect(indexAt(36, 60, grid)).toBe(0);
  expect(indexAt(136, 60, grid)).toBe(2);
  expect(indexAt(400, 100, grid)).toBe(4);
  expect(indexAt(36, 20, grid)).toBeUndefined();
  expect(indexAt(36, 200, grid)).toBeUndefined();
});
