import type { CropArea } from "./geometry";

const limit = 10_485_760;

function invalid(): never {
  throw new Error("Invalid GIF");
}

class Output {
  data = new Uint8Array(4096);
  length = 0;

  byte(value: number) {
    if (this.length === this.data.length) {
      if (this.length === limit) throw new RangeError("GIF exceeds 10 MiB");
      const larger = new Uint8Array(Math.min(limit, this.length * 2));
      larger.set(this.data);
      this.data = larger;
    }
    this.data[this.length++] = value;
  }

  word(value: number) {
    this.byte(value);
    this.byte(value >> 8);
  }
}

function decode(bytes: Uint8Array, start: number, pixels: Uint8Array) {
  const size = bytes[start++];
  if (size < 2 || size > 8) invalid();
  const clear = 1 << size;
  const prefix = new Uint16Array(4096);
  const suffix = new Uint8Array(4096);
  const stack = new Uint8Array(4097);
  let width = size + 1, next = clear + 2, previous = -1, first = 0;
  let count = 0, bits = 0, buffer = 0, remaining = 0;
  while (count < pixels.length) {
    while (bits < width) {
      if (!remaining) remaining = bytes[start++];
      if (!remaining || start >= bytes.length) invalid();
      buffer |= bytes[start++] << bits;
      remaining--;
      bits += 8;
    }
    const code = buffer & ((1 << width) - 1);
    buffer >>= width;
    bits -= width;
    if (code === clear) {
      next = clear + 2;
      width = size + 1;
      previous = -1;
      continue;
    }
    if (code === clear + 1 || code > next || (code === next && previous === -1)) invalid();
    let index = code, depth = 0;
    if (index === next) {
      stack[depth++] = first;
      index = previous;
    }
    while (index >= clear) {
      stack[depth++] = suffix[index];
      index = prefix[index];
    }
    pixels[count++] = first = index;
    if (count + depth > pixels.length) invalid();
    while (depth) pixels[count++] = stack[--depth];
    if (previous !== -1 && next < 4096) {
      prefix[next] = previous;
      suffix[next++] = first;
      if (next === 1 << width && width < 12) width++;
    }
    previous = code;
  }
}

function encode(out: Output, size: number, pixels: Uint8Array) {
  const clear = 1 << size;
  const table = new Map<number, number>();
  let width = size + 1, next = clear + 2, bits = 0, buffer = 0;
  out.byte(size);
  let block = out.length;
  out.byte(0);
  function byte(value: number) {
    if (out.data[block] === 255) {
      block = out.length;
      out.byte(0);
    }
    out.byte(value);
    out.data[block]++;
  }
  function write(code: number) {
    buffer |= code << bits;
    bits += width;
    while (bits >= 8) {
      byte(buffer);
      buffer >>= 8;
      bits -= 8;
    }
    if (next === 1 << width && width < 12) width++;
  }
  write(clear);
  let prefix = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const key = prefix << 8 | pixels[i];
    const match = table.get(key);
    if (match !== undefined) {
      prefix = match;
      continue;
    }
    write(prefix);
    if (next < 4096) table.set(key, next++);
    else {
      write(clear);
      table.clear();
      next = clear + 2;
      width = size + 1;
    }
    prefix = pixels[i];
  }
  write(prefix);
  write(clear + 1);
  if (bits) byte(buffer);
  out.byte(0);
}

function rotate(x: number, y: number, width: number, height: number, angle: number) {
  switch (angle) {
    case 90: return [height - y, x];
    case 180: return [width - x, height - y];
    case 270: return [y, width - x];
    default: return [x, y];
  }
}

function frameRows(interlaced: boolean, height: number) {
  const rows = interlaced ? new Uint16Array(height) : null;
  if (rows) {
    let row = 0;
    for (const [first, step] of [[0, 8], [4, 8], [2, 4], [1, 2]]) {
      for (let y = first; y < height; y += step) rows[y] = row++;
    }
  }
  return rows;
}

function cropPixels(bytes: Uint8Array, start: number, width: number, height: number, crop: CropArea, interlaced: boolean,
  dx: number, dy: number, area: CropArea, size: Pick<CropArea, "width" | "height">) {
  const pixels = new Uint8Array(width * height);
  decode(bytes, start, pixels);
  const rows = frameRows(interlaced, height);
  const output = new Uint8Array(crop.width * crop.height);
  let i = 0;
  for (let row = crop.top; row < crop.top + crop.height; row++) {
    const y = Math.floor((row + 0.5) * area.height / size.height) + dy;
    for (let col = crop.left; col < crop.left + crop.width; col++) {
      const x = Math.floor((col + 0.5) * area.width / size.width) + dx;
      const sx = crop.rotation === 90 ? y : crop.rotation === 180 ? width - 1 - x : crop.rotation === 270 ? width - 1 - y : x;
      const sy = crop.rotation === 90 ? height - 1 - x : crop.rotation === 180 ? height - 1 - y : crop.rotation === 270 ? x : y;
      output[i++] = pixels[(rows ? rows[sy] : sy) * width + sx];
    }
  }
  return output;
}

function palette(packed: number) {
  return packed & 128 ? 6 << (packed & 7) : 0;
}

function* frames(bytes: Uint8Array, out?: Output) {
  let pos = 6, control = -1, count = 0, budget = 256_000_000;
  function word() {
    if (pos + 2 > bytes.length) invalid();
    return bytes[pos++] | bytes[pos++] << 8;
  }
  function blocks() {
    while (bytes[pos]) pos += bytes[pos] + 1;
    if (pos >= bytes.length) invalid();
    pos++;
  }
  const w = word(), h = word();
  pos += 3 + palette(bytes[pos]);
  while (pos < bytes.length) {
    const marker = bytes[pos++];
    if (marker === 0x3b && count) return;
    if (marker === 0x21) {
      const label = bytes[pos++];
      const start = pos;
      blocks();
      if (label === 0xff || label === 0xf9 && pos - start === 6) {
        if (label === 0xf9) control = out ? out.length + 3 : start + 1;
        if (out) for (let i = start - 2; i < pos; i++) out.byte(bytes[i]);
      }
      continue;
    }
    if (marker !== 0x2c) invalid();
    const x = word(), y = word(), fw = word(), fh = word(), packed = bytes[pos++];
    budget -= fw * fh;
    if (++count > 4096 || !fw || !fh || fw * fh > 32_000_000 || budget < 0 || x + fw > w || y + fh > h) invalid();
    const local = pos;
    pos += palette(packed);
    const start = pos++;
    blocks();
    yield { w, h, x, y, fw, fh, packed, control, local, start };
    control = -1;
  }
  invalid();
}

export function gifPlayback(bytes: Uint8Array) {
  if (bytes[0] !== 71 || bytes[1] !== 73 || bytes[2] !== 70) invalid();
  const records = [...frames(bytes)];
  const { w, h } = records[0];
  if (w * h > 4_194_304) invalid();
  const rgba = new Uint8ClampedArray(w * h * 4);
  const indices = new Uint8Array(w * h);
  let restore: Uint8ClampedArray | undefined;
  let index = 0, dispose = 0;
  function next() {
    if (index === 0) rgba.fill(0);
    else if (dispose === 3 && restore) rgba.set(restore);
    else if (dispose === 2) {
      const { x, y, fw, fh } = records[index - 1];
      for (let row = y; row < y + fh; row++) rgba.fill(0, 4 * (row * w + x), 4 * (row * w + x + fw));
    }
    const { x, y, fw, fh, packed, local, control, start } = records[index];
    const flags = control < 0 ? 0 : bytes[control];
    const transparent = flags & 1 ? bytes[control + 3] : -1;
    const delay = control < 0 ? 0 : bytes[control + 1] + bytes[control + 2] * 256;
    dispose = (flags >> 2) & 7;
    if (dispose === 3) (restore ??= new Uint8ClampedArray(rgba.length)).set(rgba);
    const colors = packed & 128 ? local : 13;
    const length = palette(packed & 128 ? packed : bytes[10]);
    decode(bytes, start, indices.subarray(0, fw * fh));
    const rows = frameRows(!!(packed & 64), fh);
    for (let row = 0; row < fh; row++) {
      let src = (rows ? rows[row] : row) * fw;
      let dest = ((y + row) * w + x) * 4;
      for (let col = 0; col < fw; col++, dest += 4) {
        const color = indices[src++];
        if (color === transparent) continue;
        if (color * 3 >= length) invalid();
        const offset = colors + color * 3;
        rgba[dest] = bytes[offset];
        rgba[dest + 1] = bytes[offset + 1];
        rgba[dest + 2] = bytes[offset + 2];
        rgba[dest + 3] = 255;
      }
    }
    index = (index + 1) % records.length;
    return records.length === 1 ? Infinity : delay < 2 ? 100 : delay * 10;
  }
  return { width: w, height: h, rgba, next };
}

export function cropGif(bytes: Uint8Array, area: CropArea, size: Pick<CropArea, "width" | "height"> = area) {
  const out = new Output();
  const { flip, width, height, top } = area;
  const rotation = flip ? (360 - area.rotation) % 360 : area.rotation;
  const edge = (offset: number, length: number, max: number) => Math.min(max, Math.max(0, Math.ceil(offset * max / length - 0.5)));
  for (let i = 0; i < 6; i++) out.byte(bytes[i]);
  out.word(size.width);
  out.word(size.height);
  for (let i = 10; i < 13 + palette(bytes[10]); i++) out.byte(bytes[i]);
  for (const { w, h, x, y, fw, fh, packed, local, control, start } of frames(bytes, out)) {
    const left = flip ? (rotation % 180 ? h : w) - area.left - width : area.left;
    const [x0, y0] = rotate(x, y, w, h, rotation), [x1, y1] = rotate(x + fw, y + fh, w, h, rotation);
    const fx = Math.min(x0, x1), fy = Math.min(y0, y1);
    const cx = edge(fx - left, width, size.width), cy = edge(fy - top, height, size.height);
    const cw = edge(Math.max(x0, x1) - left, width, size.width) - cx;
    const ch = edge(Math.max(y0, y1) - top, height, size.height) - cy;
    if (cw <= 0 || ch <= 0) {
      if (control < 0) for (const value of [0x21, 0xf9, 4, 1, 0, 0, 0, 0]) out.byte(value);
      else { out.data[control] = 1; out.data[control + 3] = 0; }
      for (const value of [0x2c, 0, 0, 0, 0, 1, 0, 1, 0]) out.byte(value);
    } else {
      out.byte(0x2c);
      for (const value of [flip ? size.width - cx - cw : cx, cy, cw, ch]) out.word(value);
    }
    out.byte(packed & ~64);
    for (let i = local; i < start; i++) out.byte(bytes[i]);
    if (cw <= 0 || ch <= 0) encode(out, 2, new Uint8Array(1));
    else {
      const pixels = cropPixels(bytes, start, fw, fh, { left: cx, top: cy, width: cw, height: ch, rotation }, !!(packed & 64), left - fx, top - fy, area, size);
      if (flip) for (let row = 0; row < pixels.length; row += cw) pixels.subarray(row, row + cw).reverse();
      encode(out, bytes[start], pixels);
    }
  }
  out.byte(0x3b);
  return out.data.subarray(0, out.length);
}
