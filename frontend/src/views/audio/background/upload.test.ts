import { expect, test } from "vitest";
import { backgroundType, readBackground } from "./upload";

const mp4 = "\0\0\0\x14ftypisom\0\0\0\0mp42\0\0\0\x08mdat";

test.each([
  ["GIF89a", "image/gif", "image/gif"],
  ["\x89PNG\r\n\x1a\n", "", "image/png"],
  ["\xff\xd8\xff", "application/octet-stream", "image/jpeg"],
  [mp4, "video/mp4", "video/mp4"],
  ["GIF87a", "video/mp4", undefined],
  [mp4, "image/jpeg", undefined],
  ["RIFF\x20\0\0\0WEBP", "image/png", undefined],
  ["RIFF\x20\0\0\0WEBP", "", undefined],
  [mp4.replace("isom", "qt  "), "video/mp4", undefined],
  [mp4.replace("isom", "avif"), "video/mp4", undefined],
  [mp4.slice(0, 16), "video/mp4", undefined],
  ["not a movie", "video/mp4", undefined],
])("checks the actual container of %s declared as %s before decoding", async (header, type, expected) => {
  const file = new File([Uint8Array.from(header, (char) => char.charCodeAt(0))], "background.png", { type });
  expect(await backgroundType(file)).toBe(expected);
});

test("accepts exactly 10 MiB but rejects larger backgrounds before decoding", async () => {
  const file = new File(["GIF89a", new Uint8Array(10 * 1024 * 1024 - 6)], "large.gif");
  expect(await backgroundType(file)).toBe("image/gif");
  await expect(backgroundType(new File([file, "x"], file.name))).rejects.toThrow(RangeError);
});

test("cancelled selections never begin decoding or reading a data URL", async () => {
  const file = new File([mp4], "movie.mp4", { type: "video/mp4" });
  await expect(readBackground(file, AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
});
