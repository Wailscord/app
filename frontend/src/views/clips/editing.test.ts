import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { decodeEdits, loadTrackImages, outputSize, renderClip, type ClipEdits, type ClipTrack } from "./editing";
import { clipFrames } from "./editingTimeline";

const text = {
  id: "caption", startMs: 210, endMs: 770, x: 0.3, y: 1, rotation: -45, type: "text", text: "Goal!",
  fontSize: 0.1, color: "#FF3300", strokeColor: "#123456", strokeWidth: "small",
} satisfies ClipTrack;
const png = readFileSync(new URL("../../platform/mock/fixtures/qrLogo.png", import.meta.url));
const image = {
  id: "logo", startMs: 400, endMs: 900, x: 0, y: 0.4, rotation: 90, type: "image", src: `data:image/png;base64,${png.toString("base64")}`,
  fileName: "logo.png", width: 0.15, shadow: "large", shadowColor: "#ffcc00",
} satisfies ClipTrack;
const cut: ClipEdits = { startMs: 110, endMs: 850, crop: "9:16", tracks: [text, image] };

test("portrait and landscape crops stay inside the recording on even AVC boundaries", () => {
  expect(outputSize(1280, 720, "9:16")).toEqual({ width: 404, height: 720 });
  expect(outputSize(720, 1280, "16:9")).toEqual({ width: 720, height: 404 });
  expect(outputSize(1920, 1080, "original")).toEqual({ width: 1920, height: 1080 });
  expect(outputSize(360, 640, "9:16")).toEqual({ width: 360, height: 640 });
  expect(outputSize(498, 302, "original")).toEqual({ width: 498, height: 302 });
  expect(() => outputSize(0, 0, "original")).toThrow();
});

test("trim drops pre-roll and the exact end, reorders PTS and splits held pictures at layer boundaries", () => {
  const frames = clipFrames([0, 0.109999, 0.4, 0.15, 0.82, 0.85, 0.98], cut);
  expect(frames).toEqual([
    { source: 0.15, atUs: 110_000 }, { source: 0.15, atUs: 210_000 },
    { source: 0.4, atUs: 400_000 }, { source: 0.4, atUs: 770_000 },
    { source: 0.82, atUs: 820_000 },
  ]);
  expect(clipFrames([0, 0.11, 0.1102, 0.85], { ...cut, tracks: [] })).toEqual([
    { source: 0.11, atUs: 110_000 }, { source: 0.1102, atUs: 110_200 },
  ]);
  expect(() => clipFrames([0.1, 0.85], cut)).toThrow(/No recorded frames/);
});

test("only an absent recipe selects the full original and layers retain absolute times across trims", () => {
  expect(decodeEdits("", 30_000)).toEqual({ startMs: 0, endMs: 30_000, crop: "original", tracks: [] });
  expect(decodeEdits(JSON.stringify(cut), 1000)).toEqual(cut);
  for (const duration of [0, -1, 0.5, 120001, Infinity, NaN]) expect(() => decodeEdits("", duration)).toThrow();
  for (const value of [" ", "null", "{}", "[]", '{"startMs":110,"endMs":850']) {
    expect(() => decodeEdits(value, 1000)).toThrow(/Invalid clip edits/);
  }
});

test("invalid restored data never widens the trim, substitutes a crop or drops a privacy layer", () => {
  for (const change of [
    { startMs: -1 }, { startMs: 850 }, { startMs: 0.1 }, { endMs: 1001 }, { crop: "4:3" }, { tracks: null },
    { tracks: [text, text] }, { tracks: Array.from({ length: 21 }, (_, i) => ({ ...text, id: String(i) })) },
    { tracks: [{ ...image, fileName: "../../private.png" }] }, { tracks: [{ ...image, width: 2 }] },
    { tracks: [{ ...image, shadowColor: "url(https://example.invalid)" }] }, { original: "file:///private.mp4" },
  ]) expect(() => decodeEdits(JSON.stringify({ ...cut, ...change }), 1000)).toThrow();
  for (const change of [
    { x: null }, { y: "0" }, { x: -0.01 }, { rotation: 361 }, { endMs: 1001 }, { endMs: 209 }, { fontSize: 0 },
    { strokeWidth: "toString" }, { color: "red" }, { type: "audio" }, { text: "a".repeat(501) }, { src: image.src },
  ]) expect(() => decodeEdits(JSON.stringify({ ...cut, tracks: [{ ...text, ...change }] }), 1000)).toThrow();
});

test("no URL, mislabeled file, partial raster or oversize bitmap reaches an image element", async () => {
  const bomb = Buffer.from(png);
  bomb.writeUInt32BE(65535, 16);
  for (const src of [
    "https://example.invalid/file.png", "file:///private.png", "blob:secret", "data:image/svg+xml;base64,PHN2Zy8+",
    image.src.replace("png", "jpeg"), image.src.slice(0, -4), `${image.src}#extra`,
    `data:image/png;base64,${bomb.toString("base64")}`,
  ]) {
    const tracks = [{ ...image, src }];
    expect(() => decodeEdits(JSON.stringify({ ...cut, tracks }), 1000)).toThrow();
    await expect(loadTrackImages(tracks, new AbortController().signal)).rejects.toThrow(/Invalid clip image/);
  }
  await expect(loadTrackImages([image], AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
});

test("a partial MP4, out-of-bounds cut or canceled render cannot produce an export", async () => {
  const source = new Blob([readFileSync(new URL("../../platform/mock/fixtures/rally.mp4", import.meta.url))]);
  const { signal } = new AbortController();
  await expect(renderClip(source.slice(0, 12), cut, signal)).rejects.toThrow();
  await expect(renderClip(source, { ...cut, endMs: 7000 }, signal)).rejects.toThrow(/Invalid clip edits/);
  await expect(renderClip(source, cut, AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
});
