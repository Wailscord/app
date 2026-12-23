import { unbase64 } from "@/utils/mediaBytes";

const maxBytes = 4 << 20;
const maxSide = 4096;

function invalid(): never {
  throw new TypeError("Invalid clip image.");
}

function area(width: number, height: number) {
  if (!width || !height || width > maxSide || height > maxSide) invalid();
  return width * height;
}

function png(view: DataView) {
  if (view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a ||
    view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) invalid();
  const pixels = area(view.getUint32(16), view.getUint32(20));
  let data = false;
  for (let i = 33; i + 12 <= view.byteLength;) {
    const size = view.getUint32(i), type = view.getUint32(i + 4);
    i += size + 12;
    if (type === 0x6163544c || type === 0x6663544c || type === 0x66644154 || type === 0x49484452) invalid();
    if (type === 0x49444154 && size) data = true;
    if (type === 0x49454e44) return data && !size && i === view.byteLength ? pixels : invalid();
  }
  return invalid();
}

function jpeg(view: DataView) {
  if (view.getUint16(0) !== 0xffd8 || view.getUint16(view.byteLength - 2) !== 0xffd9) invalid();
  for (let i = 2; i + 4 <= view.byteLength;) {
    if (view.getUint8(i++) !== 0xff) invalid();
    while (view.getUint8(i) === 0xff) i++;
    const marker = view.getUint8(i++), size = view.getUint16(i);
    if (marker === 0xda || size < 2 || i + size > view.byteLength - 2) invalid();
    if (marker >= 0xc0 && marker <= 0xc2) {
      if (size < 8) invalid();
      return area(view.getUint16(i + 5), view.getUint16(i + 3));
    }
    i += size;
  }
  return invalid();
}

function webp(view: DataView) {
  if (view.getUint32(0) !== 0x52494646 || view.getUint32(4, true) !== view.byteLength - 8 ||
    view.getUint32(8) !== 0x57454250) invalid();
  let width = 0, height = 0, pixels = 0;
  let i = 12;
  while (i + 8 <= view.byteLength) {
    const type = view.getUint32(i), size = view.getUint32(i + 4, true), p = i + 8;
    i = p + size + size % 2;
    if (i > view.byteLength || type === 0x414e494d || type === 0x414e4d46) invalid();
    if (type === 0x56503858) {
      if (p !== 20 || size !== 10 || view.getUint8(p) & 2) invalid();
      width = 1 + (view.getUint32(p + 4, true) & 0xffffff);
      height = 1 + (view.getUint32(p + 6, true) >>> 8);
      area(width, height);
    } else if (type === 0x56503820 || type === 0x5650384c) {
      if (pixels) invalid();
      let w, h;
      if (type === 0x56503820) {
        if (size < 10 || view.getUint16(p + 3) !== 0x9d01 || view.getUint8(p + 5) !== 0x2a) invalid();
        w = view.getUint16(p + 6, true) & 0x3fff;
        h = view.getUint16(p + 8, true) & 0x3fff;
      } else {
        if (size < 5 || view.getUint8(p) !== 0x2f) invalid();
        const bits = view.getUint32(p + 1, true);
        w = 1 + (bits & 0x3fff);
        h = 1 + ((bits >>> 14) & 0x3fff);
      }
      if (width && (width !== w || height !== h)) invalid();
      pixels = area(w, h);
    }
  }
  return i === view.byteLength && pixels ? pixels : invalid();
}

export function imagePixels(src: string) {
  if (typeof src !== "string" || src.length > 24 + 4 * Math.ceil(maxBytes / 3)) invalid();
  const prefix = /^data:image\/(png|jpeg|webp);base64,/.exec(src);
  if (!prefix) invalid();
  const payload = src.slice(prefix[0].length);
  if (payload.length % 4 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(payload)) invalid();
  const bytes = unbase64(payload);
  if (bytes.length < 24 || bytes.length > maxBytes) invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  switch (prefix[1]) {
    case "png": return png(view);
    case "jpeg": return jpeg(view);
    case "webp": return webp(view);
    default: return invalid();
  }
}
