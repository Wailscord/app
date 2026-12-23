import { expect, test } from "vitest";
import { animatedImage, detectImageType } from "./imageType";

function bytes(value: string) { return Uint8Array.from(value, (character) => character.charCodeAt(0)); }

test("animated WebP is restricted but a still VP8X file with alpha is not", () => {
  const webp = (flag: number) => "data:image/webp;base64," + btoa("RIFF\x20\0\0\0WEBPVP8X\x0a\0\0\0" + String.fromCharCode(flag));
  expect(animatedImage(webp(2))).toBe(true);
  expect(animatedImage(webp(18))).toBe(true);
  expect(animatedImage(webp(16))).toBe(false);
  expect(animatedImage("data:image/webp;base64,invalid!")).toBe(false);
});

test.each([
  ["\x89PNG\r\n\x1a\nrest", "image/png"],
  ["\xff\xd8\xffrest", "image/jpeg"],
  ["RIFF\x20\0\0\0WEBPVP8 rest", "image/webp"],
  ["GIF87arest", "image/gif"],
  ["GIF89arest", "image/gif"],
  ["\0\0\0\x20ftypavif\0\0\0\0mif1", "image/avif"],
  ["\0\0\0\x20ftypmif1\0\0\0\0avif", "image/avif"],
  ["\0\0\0\x20ftypavis\0\0\0\0mif1", "image/avif"],
])("recovers %s from bytes when browser MIME metadata is unknown", async (header, expected) => {
  expect(await detectImageType(new Blob([bytes(header)], { type: "application/octet-stream" }))).toBe(expected);
});

test.each(["", "<svg xmlns='http://www.w3.org/2000/svg'/>", "RIFF\x20\0\0\0WAVEdata", "\0\0\0\x20ftypheic\0\0\0\0mif1", "\0\0\0\x20ftypmif1avifheic"]) (
  "does not accept an unrelated format as an image despite declared PNG MIME: %s", async (header) => {
    expect(await detectImageType(new Blob([bytes(header)], { type: "image/png" }))).toBeUndefined();
  },
);
