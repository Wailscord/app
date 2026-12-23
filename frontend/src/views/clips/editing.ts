import { BlobSource, EncodedPacketSink, Input, MP4, VideoSampleSink } from "mediabunny";
import { imagePixels } from "./editingImages";
import { clipFrames } from "./editingTimeline";
import { clipFrameRates, clipLengths } from "./clipSettings";
import { clipEncoding, exportMP4, maxClipFile, maxClipPayload } from "./recorder";

type Weight = "none" | "small" | "medium" | "large";
type Interval = { startMs: number; endMs: number };
export type ClipTrack = Interval & { id: string; x: number; y: number; rotation: number } & (
  | { type: "text"; text: string; fontSize: number; color: string; strokeColor: string; strokeWidth: Weight }
  | { type: "image"; src: string; width: number; shadow: Weight; shadowColor?: string; fileName?: string }
);
export type ClipEdits = Interval & { crop: "original" | "9:16" | "16:9"; tracks: ClipTrack[] };

const maxJSON = 8 << 20;
const maxDuration = Math.max(...clipLengths), maxRate = Math.max(...clipFrameRates), maxSide = 8192;
const quality = (durationMs: number) => ({ clipsQuality: { resolution: 0, frameRate: maxRate, bitratePercent: 75 }, clipsLength: durationMs });
const weights = { none: 0, small: 1, medium: 2, large: 3 };
const commonKeys = ["id", "startMs", "endMs", "x", "y", "rotation", "type"];
const textKeys = new Set([...commonKeys, "text", "fontSize", "color", "strokeColor", "strokeWidth"]);
const imageKeys = new Set([...commonKeys, "src", "width", "shadow", "shadowColor", "fileName"]);

function check(ok: unknown): asserts ok {
  if (!ok) throw new TypeError("Invalid clip edits.");
}

function between(n: number, min: number, max: number) {
  return Number.isFinite(n) && n >= min && n <= max;
}

function color(value: string) {
  return typeof value === "string" && /^#[\da-f]{6}$/i.test(value);
}

function interval({ startMs, endMs }: Interval, durationMs: number) {
  return Number.isInteger(startMs) && Number.isInteger(endMs) && startMs >= 0 && startMs < endMs && endMs <= durationMs;
}

function validate(edits: ClipEdits, durationMs: number) {
  check(Number.isInteger(durationMs) && between(durationMs, 1, maxDuration));
  check(edits && interval(edits, durationMs) && Object.keys(edits).length === 4 &&
    ["original", "9:16", "16:9"].includes(edits.crop) && Array.isArray(edits.tracks) && edits.tracks.length <= 20);
  const ids = new Set<string>();
  for (const track of edits.tracks) {
    check(track && interval(track, durationMs) && typeof track.id === "string" && /^[\w-]{1,64}$/.test(track.id) && !ids.has(track.id));
    ids.add(track.id);
    check(between(track.x, 0, 1) && between(track.y, 0, 1) && between(track.rotation, -360, 360));
    if (track.type === "text") {
      check(Object.keys(track).every((key) => textKeys.has(key)) && typeof track.text === "string" && between(track.text.length, 1, 500) &&
        between(track.fontSize, 0.01, 0.5) && color(track.color) && color(track.strokeColor) &&
        typeof track.strokeWidth === "string" && Object.hasOwn(weights, track.strokeWidth));
    } else {
      check(track.type === "image" && Object.keys(track).every((key) => imageKeys.has(key)) && between(track.width, 0.01, 1) &&
        typeof track.shadow === "string" && Object.hasOwn(weights, track.shadow) && (track.shadowColor === undefined || color(track.shadowColor)));
      const name = track.fileName;
      check(name === undefined || typeof name === "string" && between(name.length, 1, 255) && name !== "." && name !== ".." && !/[\\/:\p{Cc}]/u.test(name));
    }
  }
}

function checkedImages(tracks: readonly ClipTrack[]) {
  check(tracks.length <= 20);
  const images: { id: string; src: string; pixels: number }[] = [];
  let total = 0, length = 0;
  for (const track of tracks) {
    if (track.type !== "image") continue;
    const { id, src } = track;
    const pixels = imagePixels(src);
    total += pixels;
    length += src.length;
    check(total <= 16 << 20 && length <= maxJSON && !images.some((item) => item.id === id));
    images.push({ id, src, pixels });
  }
  return images;
}

export function decodeEdits(json: string, durationMs: number): ClipEdits {
  check(typeof json === "string" && json.length <= maxJSON && (json.length * 3 <= maxJSON || new Blob([json]).size <= maxJSON));
  let edits: ClipEdits;
  try {
    edits = json === "" ? { startMs: 0, endMs: durationMs, crop: "original", tracks: [] } : JSON.parse(json);
  } catch {
    throw new TypeError("Invalid clip edits.");
  }
  validate(edits, durationMs);
  checkedImages(edits.tracks);
  return edits;
}

export async function loadTrackImages(tracks: readonly ClipTrack[], signal: AbortSignal, existing?: Map<string, HTMLImageElement>) {
  signal.throwIfAborted();
  const images = new Map<string, HTMLImageElement>();
  const sources = checkedImages(tracks);
  const release = () => {
    for (const image of images.values()) image.removeAttribute("src");
    images.clear();
  };
  signal.addEventListener("abort", release, { once: true });
  try {
    for (const { id, src, pixels } of sources) {
      const image = new Image();
      images.set(id, image);
      image.src = src;
      await image.decode();
      signal.throwIfAborted();
      check(image.naturalWidth * image.naturalHeight === pixels);
    }
    if (!existing) return images;
    signal.removeEventListener("abort", release);
    for (const [id, image] of images) {
      existing.get(id)?.removeAttribute("src");
      existing.set(id, image);
    }
    return existing;
  } catch (error) {
    signal.removeEventListener("abort", release);
    release();
    signal.throwIfAborted();
    throw error;
  }
}

export function outputSize(width: number, height: number, crop: ClipEdits["crop"]) {
  check(Number.isInteger(width) && width >= 2 && Number.isInteger(height) && height >= 2);
  if (crop !== "original") {
    const ratio = crop === "9:16" ? 9 / 16 : 16 / 9;
    width = Math.min(width, height * ratio);
    height = Math.min(height, width / ratio);
  }
  const config = clipEncoding({ width, height, fps: maxRate }, quality(maxDuration));
  return { width: config.width, height: config.height };
}

function drawImageTrack(ctx: CanvasRenderingContext2D, image: CanvasImageSource, track: Extract<ClipTrack, { type: "image" }>) {
  const aspect = "naturalWidth" in image ? image.naturalHeight / image.naturalWidth
    : "videoWidth" in image ? image.videoHeight / image.videoWidth
    : "displayWidth" in image ? image.displayHeight / image.displayWidth
    : Number(image.height) / Number(image.width);
  const width = ctx.canvas.width * track.width, height = width * aspect;
  const shadow = weights[track.shadow] * Math.min(ctx.canvas.width, ctx.canvas.height) / 100;
  if (shadow) {
    ctx.shadowColor = track.shadowColor ?? "#000000";
    ctx.shadowBlur = shadow;
    ctx.shadowOffsetY = shadow / 2;
  }
  ctx.drawImage(image, -width / 2, -height / 2, width, height);
}

function drawText(ctx: CanvasRenderingContext2D, track: Extract<ClipTrack, { type: "text" }>) {
  const size = ctx.canvas.height * track.fontSize;
  ctx.font = `700 ${size}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = track.color;
  const stroke = weights[track.strokeWidth] * size / 16;
  if (stroke) {
    ctx.lineJoin = "round";
    ctx.lineWidth = stroke;
    ctx.strokeStyle = track.strokeColor;
  }
  const lines = track.text.split(/\r\n?|\n/);
  for (const [i, line] of lines.entries()) {
    const y = (i - (lines.length - 1) / 2) * size * 1.15;
    if (stroke) ctx.strokeText(line, 0, y);
    ctx.fillText(line, 0, y);
  }
}

export function drawClip(ctx: CanvasRenderingContext2D, source: CanvasImageSource, width: number, height: number,
  atMs: number, edits: ClipEdits, images: ReadonlyMap<string, CanvasImageSource>) {
  const { width: w, height: h } = ctx.canvas;
  const scale = edits.crop === "original" ? 1 : Math.max(w / width, h / height);
  const sw = edits.crop === "original" ? width : w / scale, sh = edits.crop === "original" ? height : h / scale;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(source, (width - sw) / 2, (height - sh) / 2, sw, sh, 0, 0, w, h);
  for (const track of edits.tracks) {
    if (atMs < track.startMs || atMs >= track.endMs) continue;
    ctx.save();
    try {
      ctx.translate(track.x * w, track.y * h);
      ctx.rotate(track.rotation * Math.PI / 180);
      if (track.type === "text") drawText(ctx, track);
      else {
        const image = images.get(track.id);
        if (image) drawImageTrack(ctx, image, track);
      }
    } finally { ctx.restore(); }
  }
}

async function readTimeline(input: Input, sourceBytes: number, edits: ClipEdits, signal: AbortSignal) {
  const track = await input.getPrimaryVideoTrack();
  if (!track || await track.getCodec() !== "avc" || await track.getRotation() || await track.getFlip()) throw new Error("Invalid clip video.");
  const width = await track.getDisplayWidth(), height = await track.getDisplayHeight();
  const duration = await track.computeDuration();
  if (!(duration > 0 && duration <= maxDuration / 1000 + 0.001) || Math.max(width, height) > maxSide ||
    width !== await track.getCodedWidth() || height !== await track.getCodedHeight()) {
    throw new RangeError("Invalid clip dimensions or duration.");
  }
  const limit = Math.floor(duration * 1000) + 1;
  check(edits.endMs <= limit && edits.tracks.every((item) => item.endMs <= limit));
  const timestamps: number[] = [];
  let bytes = 0;
  for await (const packet of new EncodedPacketSink(track).packets(undefined, undefined, { metadataOnly: true })) {
    signal.throwIfAborted();
    bytes += packet.byteLength;
    if (!packet.byteLength || bytes > sourceBytes || timestamps.length >= maxDuration / 1000 * maxRate + 1) {
      throw new RangeError("Invalid clip samples.");
    }
    timestamps.push(packet.timestamp);
  }
  return { track, width, height, frames: clipFrames(timestamps, edits) };
}

function encodeFrame(encoder: VideoEncoder, canvas: HTMLCanvasElement, timestamp: number, duration: number, keyFrame: boolean) {
  const frame = new VideoFrame(canvas, { timestamp, duration });
  try { encoder.encode(frame, { keyFrame }); }
  finally { frame.close(); }
}

function ordered(chunk: EncodedVideoChunk, previous: EncodedVideoChunk | undefined, expected: number) {
  if (!previous) return chunk.type === "key" && chunk.timestamp === 0 && expected === 0;
  return chunk.timestamp > previous.timestamp && Math.abs(chunk.timestamp - expected) <= 1;
}

export async function renderClip(source: Blob, recipe: ClipEdits, signal: AbortSignal) {
  signal.throwIfAborted();
  if (!source.size || source.size > maxClipFile) throw new RangeError("Invalid clip size.");
  validate(recipe, maxDuration);
  const edits = { ...recipe, tracks: recipe.tracks.map((track) => ({ ...track })) };
  const input = new Input({ source: new BlobSource(source), formats: [MP4] });
  const assets = new AbortController();
  let encoder: VideoEncoder | undefined;
  let canvas: HTMLCanvasElement | undefined;
  const release = () => {
    assets.abort();
    input.dispose();
    if (encoder && encoder.state !== "closed") encoder.close();
    if (canvas) canvas.width = canvas.height = 0;
  };
  signal.addEventListener("abort", release, { once: true });
  try {
    const { track, width, height, frames } = await readTimeline(input, source.size, edits, signal);
    const size = outputSize(width, height, edits.crop);
    const images = await loadTrackImages(edits.tracks, assets.signal);
    signal.throwIfAborted();
    canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Clip canvas unavailable.");

    const chunks: EncodedVideoChunk[] = [];
    let config: VideoDecoderConfig | undefined, failure: Error | undefined;
    const start = edits.startMs * 1000, end = edits.endMs * 1000;
    let sent = 0, encodedBytes = 0, key = -Infinity;
    encoder = new VideoEncoder({
      output(chunk, metadata) {
        encodedBytes += chunk.byteLength;
        if (encodedBytes > maxClipPayload) failure = new RangeError("Clip exceeds the local storage limit.");
        if (failure) return;
        if (!chunks.length) config = metadata?.decoderConfig;
        const expected = frames[chunks.length];
        if (!expected || !ordered(chunk, chunks.at(-1), expected.atUs - start)) {
          failure = new Error("Unexpected clip frame order.");
          return;
        }
        chunks.push(chunk);
      },
      error(error) { failure = error; },
    });
    encoder.configure({ ...clipEncoding({ ...size, fps: maxRate }, quality(edits.endMs - edits.startMs)), latencyMode: "quality" });
    const samples = new VideoSampleSink(track).samples(start / 1e6, end / 1e6);
    for await (const sample of samples) {
      try {
        signal.throwIfAborted();
        if (sample.timestamp < start / 1e6 || sample.timestamp >= end / 1e6) continue;
        if (sample.timestamp !== frames[sent]?.source || sample.displayWidth !== width || sample.displayHeight !== height) {
          throw new Error("Unexpected decoded clip frame.");
        }
        while (frames[sent]?.source === sample.timestamp) {
          if (failure) throw failure;
          const { atUs } = frames[sent];
          drawClip(ctx, sample.toCanvasImageSource(), width, height, atUs / 1000, edits, images);
          const timestamp = atUs - start, duration = (frames[sent + 1]?.atUs ?? end) - atUs;
          const keyFrame = timestamp - key >= 1e6;
          if (keyFrame) key = timestamp;
          encodeFrame(encoder, canvas, timestamp, duration, keyFrame);
          if (++sent % 16 === 0) await encoder.flush();
          signal.throwIfAborted();
        }
      } finally { sample.close(); }
    }
    await encoder.flush();
    signal.throwIfAborted();
    if (failure) throw failure;
    if (!config?.description || chunks.length !== frames.length || sent !== frames.length) throw new Error("Incomplete clip render.");
    return await exportMP4({ chunks, config, end: end - start }, signal);
  } catch (error) {
    signal.throwIfAborted();
    throw error;
  } finally {
    signal.removeEventListener("abort", release);
    release();
  }
}
