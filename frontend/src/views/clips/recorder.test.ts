import { readFileSync } from "node:fs";
import { BufferSource, EncodedPacketSink, Input, MP4 } from "mediabunny";
import { assert, expect, test, vi } from "vitest";
import { ClipBuffer, clipEncoding, ClipRecorder, exportMP4 } from "./recorder";

const config = { codec: "avc1.42001f", description: new Uint8Array([1]) };
function chunk(timestamp: number, type: EncodedVideoChunkType = "key", byteLength = 100): EncodedVideoChunk {
  return { timestamp, type, byteLength, duration: null, copyTo() { throw new Error("Unexpected frame copy"); } };
}

test("the replay window advances on keyframes and snapshots survive eviction", () => {
  const buffer = new ClipBuffer();
  buffer.push(chunk(0, "delta"), config);
  expect(buffer.snapshot(0, 40_000)).toBeUndefined();
  for (let at = 1; at <= 30; at++) {
    buffer.push(chunk(at * 1e6));
    buffer.push(chunk(at * 1e6 + 960_000, "delta"));
  }
  const saved = buffer.snapshot(31e6, 60_000);
  expect(saved?.end).toBe(31e6);
  buffer.push(chunk(31e6));
  const next = buffer.snapshot(31e6, 40_000);
  expect(next?.chunks[0]).toMatchObject({ timestamp: 2e6, type: "key" });
  buffer.clear();
  expect(saved?.chunks[0].timestamp).toBe(1e6);
  expect(saved?.chunks.at(-1)?.timestamp).toBe(30_960_000);
  expect(buffer.snapshot(31e6, 40_000)).toBeUndefined();
});

test("a byte overflow, stale source or discontinuity cannot expose orphaned deltas or the previous recording", () => {
  const buffer = new ClipBuffer();
  buffer.push(chunk(100), config);
  buffer.push(chunk(101, "delta", 63 << 20));
  buffer.push(chunk(102, "delta"));
  expect(buffer.snapshot(105, 10)).toBeUndefined();
  buffer.push(chunk(200));
  expect(buffer.snapshot(3e6, 10)).toBeUndefined();
  buffer.push(chunk(3e6, "delta"));
  expect(buffer.snapshot(3e6, 10)).toBeUndefined();
  buffer.push(chunk(4e6));
  buffer.push(chunk(1e6, "delta"));
  expect(buffer.snapshot(1e6, 10)).toBeUndefined();
  buffer.clear();
  buffer.push(chunk(6e6));
  expect(buffer.snapshot(6e6, 10)).toBeUndefined();
});

test("portrait and 4K shares fit the AVC encoder without stretching or upscaling small windows", () => {
  expect(clipEncoding({ width: 3840, height: 2160, fps: 60 })).toMatchObject({ width: 1280, height: 720, framerate: 30 });
  expect(clipEncoding({ width: 900, height: 1440, fps: 15 })).toMatchObject({ width: 720, height: 1152, framerate: 15 });
  expect(clipEncoding({ width: 456, height: 380, fps: 5 })).toMatchObject({ width: 456, height: 380, framerate: 5 });
});

test("Save drains delayed output through the click and retains later pictures only for the next save", async () => {
  const now = vi.spyOn(performance, "now").mockReturnValue(4000);
  const queued: EncodedVideoChunk[] = [];
  vi.stubGlobal("VideoEncoder", class {
    constructor(private codec: VideoEncoderInit) {}
    encodeQueueSize = 1;
    configure() { this.codec.output(chunk(1_000_000), { decoderConfig: config }); }
    encode(frame: VideoFrame) { queued.push(chunk(frame.timestamp)); }
    async flush() {
      await Promise.resolve();
      now.mockReturnValue(6500);
      for (const packet of queued.splice(0)) this.codec.output(packet);
    }
    close() {}
  });
  try {
    const recorder = new ClipRecorder(clipEncoding({ width: 640, height: 360, fps: 30 }), vi.fn(), vi.fn());
    recorder.frame({ timestamp: 2_500_000 } as VideoFrame);
    recorder.frame({ timestamp: 3_900_000 } as VideoFrame);
    const result = recorder.snapshot();
    recorder.frame({ timestamp: 4_010_000 } as VideoFrame);
    recorder.frame({ timestamp: 5_000_000 } as VideoFrame);
    const saved = await result;
    expect(saved?.chunks.map((value) => value.timestamp)).toEqual([1_000_000, 2_500_000, 3_900_000]);
    expect(saved?.end).toBe(3_933_333);
    recorder.frame({ timestamp: 6_000_000 } as VideoFrame);
    expect((await recorder.snapshot())?.chunks.map((value) => value.timestamp)).toEqual([
      1_000_000, 2_500_000, 3_900_000, 4_010_000, 5_000_000, 6_000_000,
    ]);
    recorder.close();
  } finally { now.mockRestore(); vi.unstubAllGlobals(); }
});

test("export rebases real H.264 frames to zero and includes only the selected pictures, not the source's audio or metadata", async () => {
  const bytes = readFileSync(new URL("../../platform/mock/fixtures/rally.mp4", import.meta.url));
  const input = new Input({ source: new BufferSource(bytes), formats: [MP4] });
  const track = await input.getPrimaryVideoTrack();
  assert.isNotNull(track);
  const decoder = await track.getDecoderConfig();
  assert.isNotNull(decoder);
  const key = await new EncodedPacketSink(track).getFirstPacket();
  assert.isNotNull(key);
  const sample = {
    ...chunk(42_000_000, key.type, key.data.length),
    copyTo(dest: AllowSharedBufferSource) {
      if (!(dest instanceof Uint8Array)) throw new TypeError("Expected byte view");
      dest.set(key.data);
    },
  };
  const snapshot = { chunks: [sample, { ...sample, timestamp: 42_500_000 }], config: decoder, end: 42_750_000 };
  await expect(exportMP4(snapshot, AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
  const { data, durationMs } = await exportMP4(snapshot, new AbortController().signal);
  const result = new Input({ source: new BufferSource(data), formats: [MP4] });
  expect(durationMs).toBe(750);
  expect(await result.computeDuration()).toBeCloseTo(0.75, 4);
  expect(await result.getAudioTracks()).toEqual([]);
  const video = await result.getPrimaryVideoTrack();
  assert.isNotNull(video);
  const sink = new EncodedPacketSink(video);
  const first = await sink.getFirstPacket();
  assert.isNotNull(first);
  expect(first).toMatchObject({ timestamp: 0, duration: 0.5, type: "key" });
  expect(Buffer.compare(first.data, key.data)).toBe(0);
  expect(await sink.getNextPacket(first)).toMatchObject({ timestamp: 0.5, duration: 0.25 });
  input.dispose(); result.dispose();
});
