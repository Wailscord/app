import { afterEach, expect, test, vi } from "vitest";
import { t } from "@/i18n";
import { prepareStickerFile } from "./stickerFile";

const limit = 512 * 1024;
const pngHeader = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
  0, 0, 2, 128, 0, 0, 1, 64, 8, 6, 0, 0, 0, 0, 0, 0, 0,
]);

function raster(width: number, height: number) {
  vi.stubGlobal("Image", class {
    naturalWidth = width;
    naturalHeight = height;
    async decode() {}
  });
  const canvas = {
    width: 0, height: 0,
    getContext: () => ({ drawImage: vi.fn() }),
    toBlob: (done: BlobCallback) => done(new Blob(["encoded image"], { type: "image/png" })),
  };
  vi.stubGlobal("document", { createElement: () => canvas });
  return canvas;
}

afterEach(() => { vi.unstubAllGlobals(); });

test("an animation declared inside a PNG is preserved at the limit and rejected above it", async () => {
  const file = new File([pngHeader, "\0\0\0\x08acTL\0\0\0\x02\0\0\0\0\0\0\0\0", "\0\0\0\0IDAT\0\0\0\0"], "wave.png", { type: "image/png" });
  raster(640, 320);
  expect((await prepareStickerFile(file, file.size, false)).file).toBe(file);
  const oversized = new File([file, new Uint8Array(limit + 1 - file.size)], file.name, { type: file.type });
  await expect(prepareStickerFile(oversized, limit, false)).rejects.toThrow(t("3eK7Ru", { maxSize: "512 KiB" }));
});

test("acTL in an ancillary chunk is not an animation; large PNGs fit without stretching", async () => {
  const file = new File([pngHeader, "\0\0\0\x04tEXtacTL\0\0\0\0", "\0\0\0\0IDAT\0\0\0\0"], "banner.png", { type: "image/png" });
  const canvas = raster(640, 320);
  const prepared = await prepareStickerFile(file, file.size - 1, false);
  expect(prepared.file.type).toBe("image/png");
  expect(canvas).toMatchObject({ width: 320, height: 160 });
});

test.each(["image/jpeg", "image/jpg"])("%s converts below the limit, keeping the name and not upscaling", async (type) => {
  const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc0, 0, 11, 8, 0, 48, 0, 32, 1, 1, 17, 0])], "cat.jpg", { type });
  const canvas = raster(32, 48);
  const prepared = await prepareStickerFile(file, limit, false);
  expect(prepared.originalMD5).toBe("376ad3b6841d692b3fa10d37cd542c38");
  expect(prepared.file.name).toBe("cat.jpg");
  expect(prepared.file.type).toBe("image/png");
  expect(canvas).toMatchObject({ width: 32, height: 48 });
});

test.each([
  ["image/gif", limit, "512 KiB"],
  ["image/apng", 3 * limit, "1.5 MiB"],
] as const)("oversized %s is never flattened", async (type, maxBytes, maxSize) => {
  const file = new File([new Uint8Array(maxBytes + 1)], "wave", { type });
  await expect(prepareStickerFile(file, maxBytes, false)).rejects.toThrow(t("3eK7Ru", { maxSize }));
});

test("rejects a tiny compressed file declaring a massive bitmap", async () => {
  const header = pngHeader.slice();
  new DataView(header.buffer).setUint32(16, 1_000_000);
  raster(640, 320);
  const file = new File([header], "huge.png", { type: "image/png" });
  await expect(prepareStickerFile(file, limit, false)).rejects.toThrow(t("/WIYNX"));
});

test("when the file chooser omits the MIME type, the extension selects the decoder", async () => {
  raster(640, 320);
  const png = new File([pngHeader], "wave.PNG");
  const prepared = await prepareStickerFile(png, limit, false);
  expect(prepared.file.type).toBe("image/png");
  expect(prepared.format).toBe(1);
  await expect(prepareStickerFile(new File(["broken"], "wave.PNG"), limit, false)).rejects.toThrow(t("/WIYNX"));
  await expect(prepareStickerFile(new File(["{}"], "wave.json"), limit, false)).rejects.toThrow(t("RNNjy6"));
});

test("a raster header alone isn't proof of a decodable sticker", async () => {
  vi.stubGlobal("Image", class {
    async decode() { throw new DOMException("Decode failed", "EncodingError"); }
  });
  const file = new File([pngHeader], "broken.png", { type: "image/png" });
  await expect(prepareStickerFile(file, limit, false)).rejects.toThrow(t("/WIYNX"));
});

test("distinguishes unsupported MIME, restricted JSON and invalid Lottie data", async () => {
  const webp = new File(["{}"], "sticker.png", { type: "image/webp" });
  const json = new File(["{"], "sticker.json", { type: "application/json;charset=utf-8" });
  await expect(prepareStickerFile(webp, limit, true)).rejects.toThrow(t("B2hGAG"));
  await expect(prepareStickerFile(json, limit, false)).rejects.toThrow(t("RNNjy6"));
  await expect(prepareStickerFile(json, limit, true)).rejects.toThrow(t("/WIYNX"));
});
