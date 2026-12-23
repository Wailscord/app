import { expect, test } from "vitest";
import { cropGif, gifPlayback } from "./gif";

const header = [71, 73, 70, 56, 57, 97, 2, 0, 1, 0, 128, 0, 0, 0, 0, 0, 255, 255, 255];
const first = [33, 249, 4, 4, 12, 0, 0, 0, 44, 0, 0, 0, 0, 2, 0, 1, 0, 0, 2, 2, 68, 10, 0];
const last = [33, 249, 4, 8, 24, 0, 0, 0, 44, 1, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 68, 1, 0];
const image = new Uint8Array([...header, ...first, ...last, 59]);
const area = { left: 0, top: 0, width: 1, height: 1, rotation: 0 };

test("live backgrounds apply timed partial frames, restore the previous image and loop", () => {
  const restore = [...last], left = [...last];
  restore[3] = 12;
  left[9] = 0;
  const playback = gifPlayback(Uint8Array.from([...header, ...first, ...restore, ...left, 59]));
  expect(playback.next()).toBe(120);
  expect([...playback.rgba]).toEqual([0, 0, 0, 255, 255, 255, 255, 255]);
  expect(playback.next()).toBe(240);
  expect([...playback.rgba]).toEqual([0, 0, 0, 255, 0, 0, 0, 255]);
  playback.next();
  expect(playback.rgba[4]).toBe(255);
  expect(playback.next()).toBe(120);
  expect(() => gifPlayback(image.subarray(0, -1))).toThrow("Invalid GIF");
});
test("rotating and cropping moves the partial frame while preserving delay and disposal", () => {
  const result = cropGif(image, { ...area, top: 1, rotation: 90 });
  expect([...result.slice(6, 10)]).toEqual([1, 0, 1, 0]);
  expect([...result.slice(header.length)]).toEqual([
    33, 249, 4, 4, 12, 0, 0, 0, 44, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 76, 1, 0,
    33, 249, 4, 8, 24, 0, 0, 0, 44, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 68, 1, 0, 59,
  ]);
});

test("the interlaced rows stay in order after the compressed code width increases", () => {
  const rows = [0, 0, 0, 0, 1, 1, 1, 1];
  const bytes = rows.flatMap((pixel) => pixel ? [12, 195, 48, 12, 195, 48] : [4, 65, 16, 4, 65, 16]);
  const stripes = new Uint8Array([...header.slice(0, 6), 8, 0, 8, 0, ...header.slice(10),
    44, 0, 0, 0, 0, 8, 0, 8, 0, 64, 2, bytes.length + 1, ...bytes, 5, 0, 59]);
  const rotated = cropGif(stripes, { ...area, width: 8, height: 8, rotation: 90 });
  const white = cropGif(rotated, { ...area, top: 7 });
  const black = cropGif(rotated, { ...area, top: 7, left: 1 });
  expect([...white.slice(-4)]).toEqual([76, 1, 0, 59]);
  expect([...black.slice(-4)]).toEqual([68, 1, 0, 59]);
});

test("a frame outside the crop keeps its delay without clearing the previous frame", () => {
  expect([...cropGif(image, area).slice(-24)]).toEqual([
    33, 249, 4, 1, 24, 0, 0, 0, 44, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 68, 1, 0, 59,
  ]);
  expect(() => cropGif(image.subarray(0, -4), area)).toThrow("Invalid GIF");
});

test("downscaling a partial update samples the same source column as the full frame", () => {
  const output = cropGif(image, { ...area, width: 2 }, { width: 1, height: 1 });
  expect([...output.slice(6, 10)]).toEqual([1, 0, 1, 0]);
  expect([...output.slice(header.length + first.length - 3, header.length + first.length)]).toEqual([76, 1, 0]);
  expect([...output.slice(-24)]).toEqual([
    33, 249, 4, 8, 24, 0, 0, 0, 44, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 68, 1, 0, 59,
  ]);
});
