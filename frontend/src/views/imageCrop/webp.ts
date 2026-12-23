import { drawCrop, type CropArea } from "./geometry";

function invalid(): never {
  throw new Error("Invalid animated WebP");
}

function u24(bytes: Uint8Array, offset: number) {
  return bytes[offset] | bytes[offset + 1] << 8 | bytes[offset + 2] << 16;
}

function chunk(name: string, size: number, header = 0) {
  const bytes = new Uint8Array(8 + header);
  for (let i = 0; i < 4; i++) bytes[i] = name.charCodeAt(i);
  new DataView(bytes.buffer).setUint32(4, size, true);
  return bytes;
}

function riff(payload: number) {
  const header = chunk("RIFF", payload + 4, 4);
  header.set([87, 69, 66, 80], 8);
  return header;
}

function dimensions(bytes: Uint8Array, offset: number, w: number, h: number) {
  bytes.set([w - 1, (w - 1) >> 8, (w - 1) >> 16, h - 1, (h - 1) >> 8, (h - 1) >> 16], offset);
}

function extended(w: number, h: number, flags: number) {
  const header = chunk("VP8X", 10, 10);
  header[8] = flags;
  dimensions(header, 12, w, h);
  return header;
}

function name(data: Uint8Array, offset: number) {
  return String.fromCharCode(data[offset], data[offset + 1], data[offset + 2], data[offset + 3]);
}

function* frames(bytes: Uint8Array<ArrayBuffer>) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (name(bytes, 0) !== "RIFF" || name(bytes, 8) !== "WEBP" || name(bytes, 12) !== "VP8X" || !(bytes[20] & 2) ||
    view.getUint32(16, true) !== 10 || view.getUint32(4, true) + 8 !== bytes.length) invalid();
  const w = u24(bytes, 24) + 1, h = u24(bytes, 27) + 1;
  let animation: Uint8Array<ArrayBuffer> | undefined;
  let count = 0, budget = 256_000_000;
  if (w * h > 32_000_000 || w > 16384 || h > 16384) invalid();
  for (let pos = 30; pos < bytes.length;) {
    const type = name(bytes, pos), length = view.getUint32(pos + 4, true);
    pos += 8;
    if (pos + length > bytes.length) invalid();
    if (type === "ANIM") {
      if (animation || length !== 6) invalid();
      animation = bytes.subarray(pos - 8, pos + length);
    } else if (type === "ANMF") {
      budget -= w * h;
      if (!animation || length < 24 || ++count > 4096 || budget < 0) invalid();
      const x = 2 * u24(bytes, pos), y = 2 * u24(bytes, pos + 3);
      const width = u24(bytes, pos + 6) + 1, height = u24(bytes, pos + 9) + 1;
      if (x + width > w || y + height > h) invalid();
      const data = bytes.subarray(pos + 16, pos + length);
      const format = name(data, 0);
      if (format !== "VP8 " && format !== "VP8L" && format !== "ALPH") invalid();
      const alpha = format === "ALPH" ? extended(width, height, 16) : undefined;
      const bitmap = new Blob([riff(data.length + (alpha?.length ?? 0)), ...(alpha ? [alpha] : []), data], { type: "image/webp" });
      yield { w, h, x, y, width, height, animation, bitmap, delay: bytes.subarray(pos + 12, pos + 15), flags: bytes[pos + 15] };
    }
    pos += length + (length & 1);
  }
  if (!count) invalid();
}

export async function cropWebP(bytes: Uint8Array<ArrayBuffer>, area: CropArea, size: { width: number; height: number }) {
  const { width, height } = size;
  let source: OffscreenCanvasRenderingContext2D | null = null;
  const target = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
  if (!target) invalid();
  const parts: BlobPart[] = [];
  let length = 0;
  const { default: encode } = await import("@jsquash/webp/encode.js");
  for (const frame of frames(bytes)) {
    const { w, h, x, y } = frame;
    if (!source) {
      source = new OffscreenCanvas(w, h).getContext("2d");
      if (!source) invalid();
      parts.push(extended(width, height, 18), frame.animation);
      length = 18 + frame.animation.length;
    }
    const image = await createImageBitmap(frame.bitmap);
    try {
      if (image.width !== frame.width || image.height !== frame.height) invalid();
      if (frame.flags & 2) source.clearRect(x, y, frame.width, frame.height);
      source.drawImage(image, x, y);
    } finally { image.close(); }
    target.resetTransform();
    target.clearRect(0, 0, width, height);
    drawCrop(target, source.canvas, w, h, area);
    if (frame.flags & 1) source.clearRect(x, y, frame.width, frame.height);
    const encoded = new Uint8Array(await encode(target.getImageData(0, 0, width, height), { quality: 90, method: 3 }));
    const payload = encoded.subarray(name(encoded, 12) === "VP8X" ? 30 : 12);
    const header = chunk("ANMF", payload.length + 16, 16);
    dimensions(header, 14, width, height);
    header.set(frame.delay, 20);
    header[23] = 2;
    length += header.length + payload.length;
    if (length + 12 > 10_485_760) throw new RangeError("WebP exceeds 10 MiB");
    parts.push(header, payload);
  }
  return new Blob([riff(length), ...parts], { type: "image/webp" });
}
