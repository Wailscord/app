export type ECLevel = "L" | "M" | "Q" | "H";

const EC_BITS: Record<ECLevel, number> = { L: 1, M: 0, Q: 3, H: 2 };
const EC_INDEX: Record<ECLevel, number> = { L: 0, M: 1, Q: 2, H: 3 };

const RS_BLOCKS: number[][][] = [
  [[1, 26, 19], [1, 26, 16], [1, 26, 13], [1, 26, 9]],
  [[1, 44, 34], [1, 44, 28], [1, 44, 22], [1, 44, 16]],
  [[1, 70, 55], [1, 70, 44], [2, 35, 17], [2, 35, 13]],
  [[1, 100, 80], [2, 50, 32], [2, 50, 24], [4, 25, 9]],
  [[1, 134, 108], [2, 67, 43], [2, 33, 15, 2, 34, 16], [2, 33, 11, 2, 34, 12]],
  [[2, 86, 68], [4, 43, 27], [4, 43, 19], [4, 43, 15]],
  [[2, 98, 78], [4, 49, 31], [2, 32, 14, 4, 33, 15], [4, 39, 13, 1, 40, 14]],
  [[2, 121, 97], [2, 60, 38, 2, 61, 39], [4, 40, 18, 2, 41, 19], [4, 40, 14, 2, 41, 15]],
  [[2, 146, 116], [3, 58, 36, 2, 59, 37], [4, 36, 16, 4, 37, 17], [4, 36, 12, 4, 37, 13]],
  [[2, 86, 68, 2, 87, 69], [4, 69, 43, 1, 70, 44], [6, 43, 19, 2, 44, 20], [6, 43, 15, 2, 44, 16]],
  [[4, 101, 81], [1, 80, 50, 4, 81, 51], [4, 50, 22, 4, 51, 23], [3, 36, 12, 8, 37, 13]],
  [[2, 116, 92, 2, 117, 93], [6, 58, 36, 2, 59, 37], [4, 46, 20, 6, 47, 21], [7, 42, 14, 4, 43, 15]],
  [[4, 133, 107], [8, 59, 37, 1, 60, 38], [8, 44, 20, 4, 45, 21], [12, 33, 11, 4, 34, 12]],
  [[3, 145, 115, 1, 146, 116], [4, 64, 40, 5, 65, 41], [11, 36, 16, 5, 37, 17], [11, 36, 12, 5, 37, 13]],
  [[5, 109, 87, 1, 110, 88], [5, 65, 41, 5, 66, 42], [5, 54, 24, 7, 55, 25], [11, 36, 12]],
  [[5, 122, 98, 1, 123, 99], [7, 73, 45, 3, 74, 46], [15, 43, 19, 2, 44, 20], [3, 45, 15, 13, 46, 16]],
  [[1, 135, 107, 5, 136, 108], [10, 74, 46, 1, 75, 47], [1, 50, 22, 15, 51, 23], [2, 42, 14, 17, 43, 15]],
  [[5, 150, 120, 1, 151, 121], [9, 69, 43, 4, 70, 44], [17, 50, 22, 1, 51, 23], [2, 42, 14, 19, 43, 15]],
  [[3, 141, 113, 4, 142, 114], [3, 70, 44, 11, 71, 45], [17, 47, 21, 4, 48, 22], [9, 39, 13, 16, 40, 14]],
  [[3, 135, 107, 5, 136, 108], [3, 67, 41, 13, 68, 42], [15, 54, 24, 5, 55, 25], [15, 43, 15, 10, 44, 16]],
  [[4, 144, 116, 4, 145, 117], [17, 68, 42], [17, 50, 22, 6, 51, 23], [19, 46, 16, 6, 47, 17]],
  [[2, 139, 111, 7, 140, 112], [17, 74, 46], [7, 54, 24, 16, 55, 25], [34, 37, 13]],
  [[4, 151, 121, 5, 152, 122], [4, 75, 47, 14, 76, 48], [11, 54, 24, 14, 55, 25], [16, 45, 15, 14, 46, 16]],
  [[6, 147, 117, 4, 148, 118], [6, 73, 45, 14, 74, 46], [11, 54, 24, 16, 55, 25], [30, 46, 16, 2, 47, 17]],
  [[8, 132, 106, 4, 133, 107], [8, 75, 47, 13, 76, 48], [7, 54, 24, 22, 55, 25], [22, 45, 15, 13, 46, 16]],
  [[10, 142, 114, 2, 143, 115], [19, 74, 46, 4, 75, 47], [28, 50, 22, 6, 51, 23], [33, 46, 16, 4, 47, 17]],
  [[8, 152, 122, 4, 153, 123], [22, 73, 45, 3, 74, 46], [8, 53, 23, 26, 54, 24], [12, 45, 15, 28, 46, 16]],
  [[3, 147, 117, 10, 148, 118], [3, 73, 45, 23, 74, 46], [4, 54, 24, 31, 55, 25], [11, 45, 15, 31, 46, 16]],
  [[7, 146, 116, 7, 147, 117], [21, 73, 45, 7, 74, 46], [1, 53, 23, 37, 54, 24], [19, 45, 15, 26, 46, 16]],
  [[5, 145, 115, 10, 146, 116], [19, 75, 47, 10, 76, 48], [15, 54, 24, 25, 55, 25], [23, 45, 15, 25, 46, 16]],
  [[13, 145, 115, 3, 146, 116], [2, 74, 46, 29, 75, 47], [42, 54, 24, 1, 55, 25], [23, 45, 15, 28, 46, 16]],
  [[17, 145, 115], [10, 74, 46, 23, 75, 47], [10, 54, 24, 35, 55, 25], [19, 45, 15, 35, 46, 16]],
  [[17, 145, 115, 1, 146, 116], [14, 74, 46, 21, 75, 47], [29, 54, 24, 19, 55, 25], [11, 45, 15, 46, 46, 16]],
  [[13, 145, 115, 6, 146, 116], [14, 74, 46, 23, 75, 47], [44, 54, 24, 7, 55, 25], [59, 46, 16, 1, 47, 17]],
  [[12, 151, 121, 7, 152, 122], [12, 75, 47, 26, 76, 48], [39, 54, 24, 14, 55, 25], [22, 45, 15, 41, 46, 16]],
  [[6, 151, 121, 14, 152, 122], [6, 75, 47, 34, 76, 48], [46, 54, 24, 10, 55, 25], [2, 45, 15, 64, 46, 16]],
  [[17, 152, 122, 4, 153, 123], [29, 74, 46, 14, 75, 47], [49, 54, 24, 10, 55, 25], [24, 45, 15, 46, 46, 16]],
  [[4, 152, 122, 18, 153, 123], [13, 74, 46, 32, 75, 47], [48, 54, 24, 14, 55, 25], [42, 45, 15, 32, 46, 16]],
  [[20, 147, 117, 4, 148, 118], [40, 75, 47, 7, 76, 48], [43, 54, 24, 22, 55, 25], [10, 45, 15, 67, 46, 16]],
  [[19, 148, 118, 6, 149, 119], [18, 75, 47, 31, 76, 48], [34, 54, 24, 34, 55, 25], [20, 45, 15, 61, 46, 16]],
];

const ALIGNMENT: number[][] = [
  [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
  [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70], [6, 26, 50, 74], [6, 30, 54, 78],
  [6, 30, 56, 82], [6, 30, 58, 86], [6, 34, 62, 90], [6, 28, 50, 72, 94], [6, 26, 50, 74, 98], [6, 30, 54, 78, 102],
  [6, 28, 54, 80, 106], [6, 32, 58, 84, 110], [6, 30, 58, 86, 114], [6, 34, 62, 90, 118], [6, 26, 50, 74, 98, 122],
  [6, 30, 54, 78, 102, 126], [6, 26, 52, 78, 104, 130], [6, 30, 56, 82, 108, 134], [6, 34, 60, 86, 112, 138],
  [6, 30, 58, 86, 114, 142], [6, 34, 62, 90, 118, 146], [6, 30, 54, 78, 102, 126, 150], [6, 24, 50, 76, 102, 128, 154],
  [6, 28, 54, 80, 106, 132, 158], [6, 32, 58, 84, 110, 136, 162], [6, 26, 54, 82, 110, 138, 166], [6, 30, 58, 86, 114, 142, 170],
];

const EXP = new Uint8Array(256);
const LOG = new Uint8Array(256);
for (let i = 0; i < 8; i++) EXP[i] = 1 << i;
for (let i = 8; i < 256; i++) EXP[i] = EXP[i - 4] ^ EXP[i - 5] ^ EXP[i - 6] ^ EXP[i - 8];
for (let i = 0; i < 255; i++) LOG[EXP[i]] = i;
const gexp = (n: number) => EXP[((n % 255) + 255) % 255];

interface Block {
  total: number;
  data: number;
}

function blocksFor(version: number, level: ECLevel): Block[] {
  const runs = RS_BLOCKS[version - 1][EC_INDEX[level]];
  const out: Block[] = [];
  for (let i = 0; i < runs.length; i += 3) {
    for (let n = 0; n < runs[i]; n++) out.push({ total: runs[i + 1], data: runs[i + 2] });
  }
  return out;
}

class BitBuffer {
  bytes: number[] = [];
  length = 0;
  put(value: number, bits: number) {
    for (let i = bits - 1; i >= 0; i--) this.putBit(((value >>> i) & 1) === 1);
  }
  putBit(bit: boolean) {
    const index = this.length >> 3;
    if (this.bytes.length <= index) this.bytes.push(0);
    if (bit) this.bytes[index] |= 0x80 >>> (this.length & 7);
    this.length++;
  }
}

function writeSegment(bytes: Uint8Array, version: number): BitBuffer {
  const buf = new BitBuffer();
  buf.put(4, 4);
  buf.put(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) buf.put(b, 8);
  return buf;
}

function pickVersion(bytes: Uint8Array, level: ECLevel): number {
  for (let v = 1; v < 40; v++) {
    const capacity = blocksFor(v, level).reduce((n, b) => n + b.data, 0) * 8;
    if (writeSegment(bytes, v).length <= capacity) return v;
  }
  return 40;
}

function eccBytes(data: number[], n: number): number[] {
  let gen = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array<number>(gen.length + 1).fill(0);
    for (let j = 0; j < gen.length; j++) {
      next[j] ^= gen[j];
      next[j + 1] ^= gen[j] === 0 ? 0 : gexp(LOG[gen[j]] + i);
    }
    gen = next;
  }
  const rem = [...data, ...new Array<number>(n).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const coef = rem[i];
    if (coef === 0) continue;
    const shift = LOG[coef];
    for (let j = 0; j < gen.length; j++) if (gen[j] !== 0) rem[i + j] ^= gexp(LOG[gen[j]] + shift);
  }
  return rem.slice(data.length);
}

function codewords(bytes: Uint8Array, version: number, level: ECLevel): number[] {
  const blocks = blocksFor(version, level);
  const capacity = blocks.reduce((n, b) => n + b.data, 0);
  const buf = writeSegment(bytes, version);
  if (buf.length > capacity * 8) throw new Error(`code length overflow (${buf.length} > ${capacity * 8})`);
  if (buf.length + 4 <= capacity * 8) buf.put(0, 4);
  while (buf.length % 8 !== 0) buf.putBit(false);
  for (let pad = 0; buf.length < capacity * 8; pad++) buf.put(pad % 2 === 0 ? 0xec : 0x11, 8);
  let offset = 0;
  const data: number[][] = [];
  const ecc: number[][] = [];
  for (const b of blocks) {
    const chunk = buf.bytes.slice(offset, offset + b.data);
    offset += b.data;
    data.push(chunk);
    ecc.push(eccBytes(chunk, b.total - b.data));
  }
  const out: number[] = [];
  const maxData = Math.max(...blocks.map((b) => b.data));
  const maxEcc = Math.max(...blocks.map((b) => b.total - b.data));
  for (let i = 0; i < maxData; i++) for (const d of data) if (i < d.length) out.push(d[i]);
  for (let i = 0; i < maxEcc; i++) for (const e of ecc) if (i < e.length) out.push(e[i]);
  return out;
}

type Matrix = (boolean | null)[][];

function bch(data: number, poly: number, shift: number): number {
  const degree = (n: number) => 31 - Math.clz32(n);
  let d = data << shift;
  while (degree(d) - degree(poly) >= 0 && d !== 0) d ^= poly << (degree(d) - degree(poly));
  return (data << shift) | d;
}

function placeFinder(m: Matrix, row: number, col: number) {
  const n = m.length;
  for (let r = -1; r <= 7; r++) {
    for (let c = -1; c <= 7; c++) {
      if (row + r < 0 || row + r >= n || col + c < 0 || col + c >= n) continue;
      const ring = (r >= 0 && r <= 6 && (c === 0 || c === 6)) || (c >= 0 && c <= 6 && (r === 0 || r === 6));
      m[row + r][col + c] = ring || (r >= 2 && r <= 4 && c >= 2 && c <= 4);
    }
  }
}

function placeFunctionPatterns(m: Matrix, version: number) {
  const n = m.length;
  placeFinder(m, 0, 0);
  placeFinder(m, n - 7, 0);
  placeFinder(m, 0, n - 7);
  const pos = ALIGNMENT[version - 1];
  for (const r of pos) {
    for (const c of pos) {
      if (m[r][c] != null) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) m[r + dr][c + dc] = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
      }
    }
  }
  for (let i = 8; i < n - 8; i++) {
    if (m[i][6] == null) m[i][6] = i % 2 === 0;
    if (m[6][i] == null) m[6][i] = i % 2 === 0;
  }
}

function placeInfo(m: Matrix, version: number, level: ECLevel, mask: number, test: boolean) {
  const n = m.length;
  const info = bch((EC_BITS[level] << 3) | mask, 0x537, 10) ^ 0x5412;
  for (let i = 0; i < 15; i++) {
    const bit = !test && ((info >> i) & 1) === 1;
    if (i < 6) m[i][8] = bit;
    else if (i < 8) m[i + 1][8] = bit;
    else m[n - 15 + i][8] = bit;
    if (i < 8) m[8][n - i - 1] = bit;
    else if (i < 9) m[8][15 - i] = bit;
    else m[8][14 - i] = bit;
  }
  m[n - 8][8] = !test;
  if (version < 7) return;
  const bits = bch(version, 0x1f25, 12);
  for (let i = 0; i < 18; i++) {
    const bit = !test && ((bits >> i) & 1) === 1;
    m[Math.floor(i / 3)][(i % 3) + n - 11] = bit;
    m[(i % 3) + n - 11][Math.floor(i / 3)] = bit;
  }
}

const MASKS: ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r * c) % 3) + ((r + c) % 2)) % 2 === 0,
];

function placeData(m: Matrix, data: number[], mask: number) {
  const n = m.length;
  let dir = -1;
  let row = n - 1;
  let bitIndex = 7;
  let byteIndex = 0;
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (;;) {
      for (let k = 0; k < 2; k++) {
        if (m[row][col - k] != null) continue;
        let dark = byteIndex < data.length && ((data[byteIndex] >>> bitIndex) & 1) === 1;
        if (MASKS[mask](row, col - k)) dark = !dark;
        m[row][col - k] = dark;
        if (--bitIndex === -1) {
          byteIndex++;
          bitIndex = 7;
        }
      }
      row += dir;
      if (row < 0 || row >= n) {
        row -= dir;
        dir = -dir;
        break;
      }
    }
  }
}

function build(version: number, level: ECLevel, data: number[], mask: number, test: boolean): boolean[][] {
  const n = version * 4 + 17;
  const m: Matrix = Array.from({ length: n }, () => new Array<boolean | null>(n).fill(null));
  placeFunctionPatterns(m, version);
  placeInfo(m, version, level, mask, test);
  placeData(m, data, mask);
  return m.map((row) => row.map((v) => v === true));
}

export function lostPoint(m: boolean[][]): number {
  const n = m.length;
  let score = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      let same = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if ((dr !== 0 || dc !== 0) && r + dr >= 0 && r + dr < n && c + dc >= 0 && c + dc < n && m[r][c] === m[r + dr][c + dc]) same++;
        }
      }
      if (same > 5) score += 3 + same - 5;
    }
  }
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const dark = Number(m[r][c]) + Number(m[r + 1][c]) + Number(m[r][c + 1]) + Number(m[r + 1][c + 1]);
      if (dark === 0 || dark === 4) score += 3;
    }
  }
  const finder = (get: (i: number) => boolean) => get(0) && !get(1) && get(2) && get(3) && get(4) && !get(5) && get(6);
  for (let a = 0; a < n; a++) {
    for (let b = 0; b < n - 6; b++) {
      if (finder((i) => m[a][b + i])) score += 40;
      if (finder((i) => m[b + i][a])) score += 40;
    }
  }
  let darkCount = 0;
  for (const row of m) for (const v of row) if (v) darkCount++;
  return score + 10 * (Math.abs((100 * darkCount) / n / n - 50) / 5);
}

export function encodeQR(text: string, level: ECLevel = "M"): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const version = pickVersion(bytes, level);
  const data = codewords(bytes, version, level);
  let best = 0;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const score = lostPoint(build(version, level, data, mask, true));
    if (score < bestScore) {
      bestScore = score;
      best = mask;
    }
  }
  return build(version, level, data, best, false);
}

export function qrPath(matrix: boolean[][]): string {
  const parts: string[] = [];
  matrix.forEach((row, y) => row.forEach((dark, x) => dark && parts.push(`M ${x} ${y} l 1 0 0 1 -1 0 Z`)));
  return parts.join(" ");
}
