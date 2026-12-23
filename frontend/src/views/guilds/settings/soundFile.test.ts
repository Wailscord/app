import { afterEach, expect, test, vi } from "vitest";
import { canEncodeSound, encodeSound } from "./soundFile";

afterEach(() => { vi.unstubAllGlobals(); });

function sound(channels = 1) {
  const length = 48_000 * 6;
  return {
    sampleRate: 48_000,
    numberOfChannels: channels,
    length,
    getChannelData: (channel: number) => new Float32Array(length).fill(channel ? -0.5 : 0.5),
  } as AudioBuffer;
}

function codec(description?: Uint8Array) {
  const inputs: { numberOfFrames: number; data: Float32Array }[] = [];
  vi.stubGlobal("AudioData", class {
    constructor(input: typeof inputs[number]) { inputs.push(input); }
    close() {}
  });
  vi.stubGlobal("AudioEncoder", class {
    constructor(private callbacks: { output: (packet: object, metadata: object) => void }) {}
    configure() {}
    encode() {
      for (let i = 0; i < inputs[0].numberOfFrames / 960; i++) {
        this.callbacks.output({
          byteLength: i ? 256 : 510,
          copyTo: (dest: Uint8Array) => dest.fill(i + 1),
        }, { decoderConfig: { description } });
      }
    }
    async flush() {}
    close() {}
  });
  return inputs;
}

function readPages(uri: string) {
  expect(uri).toMatch(/^data:audio\/ogg;base64,/);
  const file = Buffer.from(uri.split(",")[1], "base64");
  const pages = [];
  for (let offset = 0; offset < file.length;) {
    expect(file.toString("ascii", offset, offset + 4)).toBe("OggS");
    const start = offset + 27 + file[offset + 26];
    const lacing = Array.from(file.subarray(offset + 27, start));
    const end = start + lacing.reduce((a, b) => a + b, 0);
    const crc = file.readUInt32LE(offset + 22);
    file.writeUInt32LE(0, offset + 22);
    let computed = 0;
    for (const byte of file.subarray(offset, end)) {
      computed ^= byte << 24;
      for (let bit = 0; bit < 8; bit++) computed = (computed << 1) ^ (computed & 0x80000000 ? 0x04c11db7 : 0);
    }
    expect(computed >>> 0).toBe(crc);
    expect(file.readUInt32LE(offset + 14)).toBe(file.readUInt32LE(14));
    expect(file.readUInt32LE(offset + 18)).toBe(pages.length);
    pages.push({
      flags: file[offset + 5],
      granule: Number(file.readBigUInt64LE(offset + 6)),
      lacing,
      data: file.subarray(start, end),
    });
    offset = end;
  }
  return pages;
}

test("a stereo cut pads only after the selection and terminates exact 255-byte segments", async () => {
  const inputs = codec();
  const buffer = sound(2);
  const left = buffer.getChannelData(0);
  left[48] = 0.25;
  left[1007] = 0.75;
  const right = buffer.getChannelData(1);
  buffer.getChannelData = (channel) => channel ? right : left;
  const pages = readPages(await encodeSound(buffer, 1, 21));
  const { numberOfFrames, data } = inputs[0];
  expect([data[0], data[959], data[960]]).toEqual([0.25, 0.75, 0]);
  expect([data[numberOfFrames], data[numberOfFrames + 959], data[numberOfFrames + 960]]).toEqual([-0.5, -0.5, 0]);
  expect(pages.map(({ flags, granule }) => [flags, granule])).toEqual([[2, 0], [0, 0], [0, 960], [4, 1272]]);
  expect(pages[0].data.toString("ascii", 0, 8)).toBe("OpusHead");
  expect(pages[0].data[9]).toBe(2);
  expect(pages[0].data.readUInt16LE(10)).toBe(312);
  expect(pages[1].data.toString("ascii", 0, 8)).toBe("OpusTags");
  expect(pages[2].lacing).toEqual([255, 255, 0]);
  expect(pages[3].lacing).toEqual([255, 1]);
  expect(pages[3].data).toEqual(Buffer.alloc(256, 2));
});

test("an encoder's advertised delay can put the cut exactly on a packet boundary", async () => {
  const header = Buffer.alloc(23).subarray(4);
  header.write("OpusHead");
  header.writeUInt16LE(240, 10);
  codec(header);
  const pages = readPages(await encodeSound(sound(), 25, 40));
  expect(pages[0].data.readUInt16LE(10)).toBe(240);
  expect(pages.map(({ granule }) => granule)).toEqual([0, 0, 960]);
  expect(pages[2].flags).toBe(4);
});

test.each([[0, 0], [2, 1], [-1, 5], [0, 5000.001], [5900, 6001], [0, NaN]])(
  "rejects an invalid selection from %s to %s ms before encoding",
  async (start, end) => { await expect(encodeSound(sound(), start, end)).rejects.toThrow(RangeError); },
);

test("WebCodecs without an Opus encoder is not supported", async () => {
  vi.stubGlobal("AudioData", class {});
  vi.stubGlobal("AudioEncoder", class {
    static async isConfigSupported() { return { supported: false }; }
  });
  expect(await canEncodeSound()).toBe(false);
});
