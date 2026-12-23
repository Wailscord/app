import type { ClipSettings } from "./clipSettings";

const second = 1_000_000;
export const clipLimits = { width: 1280, height: 720, fps: 30 } as const;
export const maxClipFile = 64 << 20;
export const maxClipPayload = maxClipFile - (1 << 20);

type Capture = Pick<ClipSettings, "clipsQuality" | "clipsLength">;
export const basicCapture: Capture = { clipsQuality: { resolution: clipLimits.height, frameRate: clipLimits.fps, bitratePercent: 75 }, clipsLength: 30_000 };

function avcLevel(width: number, height: number, fps: number) {
  const blocks = Math.ceil(width / 16) * Math.ceil(height / 16), rate = blocks * fps;
  if (blocks <= 3600 && rate <= 108_000) return "1f";
  if (blocks <= 8192 && rate <= 245_760) return "28";
  if (blocks <= 8704 && rate <= 522_240) return "2a";
  return rate <= 983_040 ? "33" : "34";
}

export function clipEncoding({ width, height, fps }: { width: number; height: number; fps: number }, { clipsQuality, clipsLength }: Capture = basicCapture) {
  const { resolution, frameRate, bitratePercent } = clipsQuality;
  const scale = resolution ? Math.min(1, resolution * 16 / 9 / Math.max(width, height), resolution / Math.min(width, height)) : 1;
  const [w, h] = [width, height].map((side) => Math.max(2, 2 * Math.floor(side * scale / 2)));
  const framerate = Math.min(fps, frameRate);
  return {
    codec: `avc1.4200${avcLevel(w, h, framerate)}`, avc: { format: "avc" }, latencyMode: "realtime",
    bitrate: Math.round(Math.min(Math.max(w * h * framerate, 9_000_000) * 0.11 * bitratePercent / 75, maxClipPayload * 8 / (clipsLength / 1000) * 0.85)),
    width: w, height: h, framerate,
  } satisfies VideoEncoderConfig;
}

interface Group { chunks: EncodedVideoChunk[]; size: number }

export class ClipBuffer {
  private groups: Group[] = [];
  private bytes = 0;
  private config?: VideoDecoderConfig;
  private last = -Infinity;

  constructor(private readonly maxDuration = basicCapture.clipsLength * 1000) {}

  clear() {
    this.groups.length = this.bytes = 0;
    this.last = -Infinity;
    this.config = undefined;
  }

  push(chunk: EncodedVideoChunk, config?: VideoDecoderConfig) {
    const at = chunk.timestamp;
    if (at <= this.last || at - this.last > 2 * second) {
      this.groups.length = this.bytes = 0;
    }
    this.last = at;
    if (config?.description) this.config = config;
    if (chunk.type === "key" && this.config) this.groups.push({ chunks: [], size: 0 });
    const group = this.groups.at(-1);
    if (!group) return;
    group.chunks.push(chunk);
    group.size += chunk.byteLength;
    this.bytes += chunk.byteLength;
    while (this.groups.length && (this.bytes > maxClipPayload || at - this.groups[0].chunks[0].timestamp >= this.maxDuration)) {
      this.bytes -= this.groups[0].size;
      this.groups.shift();
    }
  }

  snapshot(cutoff: number, interval: number) {
    if (!this.config || !this.groups.length || cutoff - this.last > 2 * second) return;
    const chunks = this.groups.flatMap((group) => group.chunks);
    let last = chunks.at(-1);
    while (last && last.timestamp > cutoff) {
      chunks.pop();
      last = chunks.at(-1);
    }
    if (!last || cutoff - last.timestamp > 2 * second) return;
    const end = Math.min(last.timestamp + interval, chunks[0].timestamp + this.maxDuration);
    return { chunks, config: this.config, end };
  }
}

export type ClipSnapshot = NonNullable<ReturnType<ClipBuffer["snapshot"]>>;

export async function exportMP4({ chunks, config, end }: ClipSnapshot, signal: AbortSignal) {
  signal.throwIfAborted();
  const { BufferTarget, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output } = await import("mediabunny");
  signal.throwIfAborted();
  const output = new Output({ target: new BufferTarget(), format: new Mp4OutputFormat({ fastStart: "in-memory" }) });
  const video = new EncodedVideoPacketSource("avc");
  output.addVideoTrack(video);
  const start = chunks[0].timestamp;
  try {
    await output.start();
    for (const [index, chunk] of chunks.entries()) {
      signal.throwIfAborted();
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      const next = chunks[index + 1]?.timestamp ?? end;
      const packet = new EncodedPacket(bytes, chunk.type, (chunk.timestamp - start) / second, (next - chunk.timestamp) / second);
      await video.add(packet, index ? undefined : { decoderConfig: config });
    }
    await output.finalize();
  } catch (error) {
    await output.cancel();
    throw error;
  }
  signal.throwIfAborted();
  if (!output.target.buffer || output.target.buffer.byteLength > maxClipFile) throw new RangeError("Clip exceeds the local storage limit.");
  return { data: new Uint8Array(output.target.buffer), durationMs: Math.ceil((end - start) / 1000) };
}

export class ClipRecorder {
  private readonly encoder: VideoEncoder;
  private readonly buffer: ClipBuffer;
  private readonly interval: number;
  private next = -Infinity;
  private key = -Infinity;
  private started = false;

  constructor(config: ReturnType<typeof clipEncoding>, ready: () => void, private failed: () => void, clipsLength = basicCapture.clipsLength) {
    this.buffer = new ClipBuffer(clipsLength * 1000);
    this.interval = Math.round(second / config.framerate);
    this.encoder = new VideoEncoder({
      output: (chunk, metadata) => {
        this.buffer.push(chunk, metadata?.decoderConfig);
        if (!this.started && chunk.type === "key" && metadata?.decoderConfig?.description) {
          this.started = true;
          ready();
        }
      },
      error: failed,
    });
    try { this.encoder.configure(config); }
    catch (error) { this.close(); throw error; }
  }

  frame(frame: VideoFrame) {
    const at = frame.timestamp;
    if (at < this.next || this.encoder.encodeQueueSize >= 2) return;
    this.next = Math.max(this.next + this.interval, at + this.interval / 2);
    const keyFrame = at - this.key >= second;
    if (keyFrame) this.key = at;
    try { this.encoder.encode(frame, { keyFrame }); }
    catch { this.failed(); }
  }

  async snapshot() {
    const cutoff = performance.now() * 1000;
    await this.encoder.flush();
    return this.buffer.snapshot(cutoff, this.interval);
  }

  close() {
    if (this.encoder.state !== "closed") this.encoder.close();
    this.buffer.clear();
  }
}
