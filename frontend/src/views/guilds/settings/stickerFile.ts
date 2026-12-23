import { bytesToHex } from "@noble/hashes/utils.js";
import { t } from "@/i18n";
import { StickerFormat, stickerFormatFor } from "@/utils/stickers";
import { parseStickerAnimation } from "@/views/expression/stickerAnimation";

const MAX_INPUT_BYTES = 25 * 1024 * 1024;
const MAX_PIXELS = 32 * 1024 * 1024;
const EDGE = 320;

function tooLarge(maxBytes: number) {
  const kib = maxBytes / 1024;
  const maxSize = kib < 1024 ? `${kib} KiB` : `${kib / 1024} MiB`;
  return new Error(t("3eK7Ru", { maxSize }));
}

function invalid(cause?: unknown) {
  return new Error(t("/WIYNX"), { cause });
}

function checkDimensions(width: number, height: number) {
  if (!width || !height || width * height > MAX_PIXELS || Math.max(width, height) > 16384) throw invalid();
}

function checkJpeg(data: DataView) {
  if (data.getUint16(0) !== 0xffd8) throw invalid();
  let offset = 2;
  while (offset + 8 < data.byteLength && data.getUint8(offset) === 0xff) {
    while (offset < data.byteLength && data.getUint8(offset) === 0xff) offset++;
    if (offset + 7 >= data.byteLength) break;
    const marker = data.getUint8(offset++);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return checkDimensions(data.getUint16(offset + 5), data.getUint16(offset + 3));
    }
    const length = data.getUint16(offset);
    if (length < 2 || marker === 0xda || marker === 0xd9) break;
    offset += length;
  }
  throw invalid();
}

function animatedPng(data: DataView) {
  const acTL = 0x6163544c;
  const IDAT = 0x49444154;
  for (let offset = 8; offset + 12 <= data.byteLength; offset += 12 + data.getUint32(offset)) {
    const chunk = data.getUint32(offset + 4);
    if (chunk === acTL) return true;
    if (chunk === IDAT) return false;
  }
  throw invalid();
}

async function resize(image: HTMLImageElement, name: string) {
  const { naturalWidth: width, naturalHeight: height } = image;
  const longest = Math.max(EDGE, width, height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(EDGE * width / longest));
  canvas.height = Math.max(1, Math.floor(EDGE * height / longest));
  const context = canvas.getContext("2d");
  if (!context) throw invalid();
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!png?.size) throw invalid();
  return new File([png], name, { type: "image/png" });
}

async function prepareRaster(file: File, convert: boolean, jpeg: boolean) {
  const source = convert ? file : file.slice(0, 24);
  const data = new DataView(await source.arrayBuffer());
  if (data.byteLength < 10) throw invalid();
  if (jpeg) {
    checkJpeg(data);
  } else if (file.type === "image/gif") {
    const signature = String.fromCharCode(...new Uint8Array(data.buffer, 0, 6));
    if (signature !== "GIF87a" && signature !== "GIF89a") throw invalid();
    checkDimensions(data.getUint16(6, true), data.getUint16(8, true));
  } else {
    if (data.byteLength < 24 || data.getUint32(0) !== 0x89504e47 || data.getUint32(4) !== 0x0d0a1a0a) throw invalid();
    checkDimensions(data.getUint32(16), data.getUint32(20));
    if (convert && animatedPng(data)) return { file };
  }

  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    image.src = url;
    await image.decode().catch((cause: unknown) => { throw invalid(cause); });
    checkDimensions(image.naturalWidth, image.naturalHeight);
    if (!convert) return { file };
    const { md5 } = await import("@noble/hashes/legacy.js");
    const originalMD5 = bytesToHex(md5(new Uint8Array(data.buffer)));
    return { file: await resize(image, file.name), originalMD5 };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function prepareStickerFile(file: File, maxBytes: number, allowLottie: boolean): Promise<{ file: File; format: number; originalMD5?: string }> {
  let type = file.type.split(";", 1)[0].trim();
  if (!type) {
    const extension = file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase();
    type = extension === "json" ? "application/json" : `image/${extension}`;
  }
  const jpeg = type === "image/jpeg" || type === "image/jpg";
  const format = jpeg ? StickerFormat.PNG : stickerFormatFor(type);
  if (!format) throw new Error(t("B2hGAG"));
  const convert = jpeg || (type === "image/png" && file.size > maxBytes);
  if (file.size > MAX_INPUT_BYTES || (!convert && file.size > maxBytes)) throw tooLarge(maxBytes);
  if (type !== file.type) file = new File([file], file.name, { type });
  if (format === StickerFormat.LOTTIE) {
    if (!allowLottie) throw new Error(t("RNNjy6"));
    const text = await file.text();
    try {
      parseStickerAnimation(text);
    } catch (cause) {
      throw invalid(cause);
    }
    return { file, format };
  }

  const prepared = await prepareRaster(file, convert, jpeg);
  if (prepared.file.size > maxBytes) throw tooLarge(maxBytes);
  return { ...prepared, format };
}
