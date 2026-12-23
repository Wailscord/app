import type { CaptureDevice } from "./CaptureDevice";
import type { CameraFrame, ScreenProfile, ScreenQuality } from "@/platform/types";
import { base64, unbase64 } from "@/utils/mediaBytes";
import { capture, playCamera } from "./media";
import { videoFrame } from "./videoStats";
import { previewCamera } from "@/platform/mock/camera";

const codec = "vp09.00.31.08";
const cameraEncoding = {
  codec, width: 1280, height: 720, framerate: 30, bitrate: 2_500_000, latencyMode: "realtime",
} satisfies VideoEncoderConfig;

const cameraLadder = [16, 20, 24, 26, 32, 40, 42, 56, 80].map((scale) => ({
  width: 16 * scale, height: 9 * scale,
  bitrate: Math.max(150_000, Math.round(cameraEncoding.bitrate * scale * scale / (80 * 80))),
}));
const maxFrameBytes = 512 << 10;

function fitSource(profile: ScreenProfile, video: HTMLVideoElement) {
  const { videoWidth: width, videoHeight: height } = video;
  if (!width || !height) throw new DOMException("Screen has no picture.", "NotReadableError");
  const portrait = height > width;
  const scale = Math.min(1, (portrait ? 2160 : 3840) / width, (portrait ? 3840 : 2160) / height);
  profile.width = Math.max(2, 2 * Math.floor(width * scale / 2));
  profile.height = Math.max(2, 2 * Math.floor(height * scale / 2));
}

function screenProfile({ resolution, fps }: ScreenQuality): ScreenProfile {
  if (fps === 5 && resolution !== 0) throw new DOMException("Documents requires Source resolution.", "NotSupportedError");
  return { resolution, fps, width: resolution * 16 / 9, height: resolution };
}

function screenConstraints({ resolution, fps, width, height }: ScreenProfile): MediaTrackConstraints {
  const video: MediaTrackConstraints = { frameRate: { ideal: fps, max: fps } };
  if (resolution !== 0) {
    video.width = { max: width };
    video.height = { max: height };
  }
  return video;
}

async function constrainScreen(video: HTMLVideoElement, track: MediaStreamTrack, profile: ScreenProfile) {
  const resized = new Promise((resolve) => video.addEventListener("resize", resolve, { once: true, signal: AbortSignal.timeout(1000) }));
  await track.applyConstraints(screenConstraints(profile));
  if (profile.resolution === 0) await Promise.race([resized, new Promise((resolve) => setTimeout(resolve, 500))]);
}

function screenEncoding({ width, height, fps }: ScreenProfile): typeof cameraEncoding {
  const pixels = width * height;
  const rate = pixels * fps;
  const level = pixels <= 983_040 && Math.max(width, height) <= 2752 && rate <= 36_864_000 ? 31
    : pixels <= 2_228_224 ? (rate <= 83_558_400 ? 40 : 41)
    : rate <= 311_951_360 ? 50 : 51;
  const cap = pixels <= 1280 * 720 ? 2_500_000
    : pixels <= 1920 * 1080 ? 4_000_000
    : pixels <= 2560 * 1440 ? 6_000_000 : 8_000_000;
  return {
    codec: `vp09.00.${level}.08`, width, height, framerate: fps,
    bitrate: fps === 60 ? cap * 1.5 : cap, latencyMode: "realtime",
  };
}

function screenFrames(video: HTMLVideoElement, { width, height, resolution }: ScreenProfile) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Screen video canvas unavailable.");

  let sourceWidth = 0, sourceHeight = 0, w = 0, h = 0;
  return () => {
    if (sourceWidth !== video.videoWidth || sourceHeight !== video.videoHeight) {
      sourceWidth = video.videoWidth;
      sourceHeight = video.videoHeight;
      const scale = Math.min(width / sourceWidth, height / sourceHeight, resolution === 0 ? 1 : Infinity);
      w = Math.max(1, Math.round(sourceWidth * scale));
      h = Math.max(1, Math.round(sourceHeight * scale));
      context.clearRect(0, 0, width, height);
    }
    context.drawImage(video, Math.floor((width - w) / 2), Math.floor((height - h) / 2), w, h);
    return canvas;
  };
}

class Camera {
  private readonly encoder: VideoEncoder;
  private readonly queue: EncodedVideoChunk[] = [];
  private buffer = new Uint8Array(0);
  private request?: number;
  private frameInterval: number;
  private screenFrame?: () => HTMLCanvasElement;
  private current?: typeof cameraEncoding;
  private want = 0;
  private offered = 0;
  private encoded = 0;
  private nextFrame = 0;
  private lastKey = -Infinity;

  constructor(
    readonly stream: MediaStream,
    private video: HTMLVideoElement,
    private active: AbortSignal,
    private fail: (error: unknown) => void,
    private encoding: typeof cameraEncoding,
    profile?: ScreenProfile,
    private readonly onPicture?: (frame: VideoFrame) => void,
  ) {
    this.frameInterval = 1000 / encoding.framerate;
    if (profile) this.screenFrame = screenFrames(video, profile);
    else this.current = encoding;
    this.encoder = new VideoEncoder({ output: (chunk) => this.enqueue(chunk), error: fail });
    active.addEventListener("abort", () => {
      if (this.request !== undefined) video.cancelVideoFrameCallback(this.request);
      if (this.encoder.state !== "closed") this.encoder.close();
      this.queue.length = 0;
    }, { once: true });
    if (this.current) {
      this.encoder.configure(this.current);
      this.request = video.requestVideoFrameCallback(this.encode);
    }
  }

  private encode = (now: number) => {
    if (this.active.aborted || !this.current) return;
    try {
      this.request = this.video.requestVideoFrameCallback(this.encode);
      if (now < this.nextFrame) return;
      this.offered++;
      if (this.encoder.encodeQueueSize >= 2 || this.queue.length >= 2) return;
      this.nextFrame = (now - this.nextFrame > this.frameInterval ? now : this.nextFrame) + this.frameInterval;
      const timestamp = Math.round(now * 1000);
      const frame = new VideoFrame(this.screenFrame?.() ?? this.video, { timestamp });
      try {
        this.encoder.encode(frame, { keyFrame: timestamp - this.lastKey >= 1_000_000 });
        this.onPicture?.(frame);
      } finally {
        frame.close();
      }
    } catch (error) {
      this.fail(error);
    }
  };

  thumbnail() {
    if (!this.screenFrame || this.active.aborted || this.video.paused || this.video.readyState < 2) return;
    const track = this.stream.getVideoTracks()[0];
    if (!track?.enabled || track.muted || track.readyState !== "live") return;
    try {
      const source = this.screenFrame();
      const scale = Math.min(512 / source.width, 288 / source.height);
      const target = document.createElement("canvas");
      target.width = Math.max(1, Math.floor(source.width * scale));
      target.height = Math.max(1, Math.floor(source.height * scale));
      const context = target.getContext("2d", { alpha: false });
      if (!context) return;
      context.drawImage(source, 0, 0, target.width, target.height);
      const image = target.toDataURL("image/jpeg");
      if (image.startsWith("data:image/jpeg;base64,")) return image;
    } catch (error) {
      if (!(error instanceof DOMException)) throw error;
    }
  }

  private discard() {
    this.queue.length = 0;
    this.lastKey = -Infinity;
  }

  private enqueue(chunk: EncodedVideoChunk) {
    if (this.active.aborted || !this.current) return;
    if (chunk.byteLength > maxFrameBytes) return this.discard();
    if (this.queue.length === 3) this.discard();
    if (chunk.type === "key") this.lastKey = chunk.timestamp;
    if (this.lastKey !== -Infinity) {
      this.queue.push(chunk);
      this.encoded++;
    }
  }

  takeRate() {
    const { offered, encoded } = this;
    this.offered = this.encoded = 0;
    return { offered, encoded };
  }

  drain(): CameraFrame | undefined {
    const chunk = this.queue.shift();
    if (!chunk) return;
    if (performance.now() * 1000 - chunk.timestamp > 250_000) {
      this.discard();
      return;
    }
    if (chunk.byteLength > this.buffer.length) this.buffer = new Uint8Array(chunk.byteLength);
    const bytes = this.buffer.subarray(0, chunk.byteLength);
    chunk.copyTo(bytes);
    if (this.current) videoFrame(this.stream, this.current.width, this.current.height, chunk.byteLength);
    return { data: base64(bytes), timestamp: Math.round(chunk.timestamp * 90 / 1000) >>> 0, key: chunk.type === "key" };
  }

  async changeQuality(quality: ScreenQuality): Promise<ScreenProfile> {
    const profile = screenProfile(quality);
    await constrainScreen(this.video, this.stream.getVideoTracks()[0], profile);
    if (profile.resolution === 0) fitSource(profile, this.video);
    const encoding = screenEncoding(profile);
    if (!(await VideoEncoder.isConfigSupported(encoding)).supported) throw new DOMException("Unsupported screen size.", "NotSupportedError");
    this.active.throwIfAborted();
    const { want } = this;
    this.setQuality(0);
    this.encoding = encoding;
    this.screenFrame = screenFrames(this.video, profile);
    this.setQuality(want);
    return profile;
  }

  setQuality(quality: number, full = false, reduced = false) {
    if (this.active.aborted) return;
    this.want = quality;
    try {
      if (quality <= 0) {
        if (!this.current) return;
        this.current = undefined;
        if (this.request !== undefined) this.video.cancelVideoFrameCallback(this.request);
        this.request = undefined;
        this.encoder.reset();
        this.discard();
        return;
      }
      const want = Math.min(100, quality);
      let { width, height, framerate, bitrate } = this.encoding;
      if (this.screenFrame) {
        bitrate = Math.round(bitrate * want / 100);
      } else {
        const rung = Math.max(0, Math.floor(want / 10) - 2);
        const target = cameraLadder[rung];
        if (!full) ({ width, height } = target);
        bitrate = target.bitrate;
        if (reduced) framerate = rung === 0 ? 12 : 20;
      }
      const last = this.current;
      if (last && last.bitrate === bitrate && last.width === width && last.framerate === framerate) return;
      if (last && !this.screenFrame) {
        this.encoder.reset();
        this.discard();
      }
      this.current = { ...this.encoding, width, height, framerate, bitrate };
      this.frameInterval = 1000 / framerate;
      this.nextFrame = this.lastKey = -Infinity;
      this.encoder.configure(this.current);
      this.request ??= this.video.requestVideoFrameCallback(this.encode);
    } catch (error) {
      this.fail(error);
    }
  }
}

type CameraSource = Pick<Camera, "stream" | "drain" | "setQuality" | "takeRate">;
type VideoCapture = (kind: "video", signal: AbortSignal, ended: () => void) => Promise<MediaStream>;
type Transform = (stream: MediaStream, signal: AbortSignal) => Promise<MediaStream>;

export function openCamera(signal: AbortSignal, failed: (error: unknown) => void, source: VideoCapture = capture, transform?: Transform): Promise<CameraSource> {
  return openVideo(signal, failed, source, undefined, undefined, transform);
}

function captureScreen(audio: boolean, video: MediaTrackConstraints) {
  if (!navigator.mediaDevices?.getDisplayMedia) throw new DOMException("Screen capture unavailable.", "NotSupportedError");
  return navigator.mediaDevices.getDisplayMedia({ audio, video });
}

function captureDevice(device: CaptureDevice, audio: boolean, video: MediaTrackConstraints) {
  const exact = (id: string) => id ? { deviceId: { exact: id } } : {};
  return navigator.mediaDevices.getUserMedia({
    video: { ...video, ...exact(device.video) },
    audio: audio && { ...exact(device.audio), echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
}

export async function pickScreen(
  signal: AbortSignal,
  failed: (error: unknown) => void,
  mock: boolean,
  audio = false,
  quality: ScreenQuality = { resolution: 720, fps: 30 },
  onPicture?: (frame: VideoFrame) => void,
  device?: CaptureDevice,
) {
  const profile = screenProfile(quality);
  let mockWindow: string | undefined;
  const screen = await openVideo(signal, failed, async (_kind, active, ended) => {
    let stream: MediaStream;
    if (mock) {
      stream = await previewCamera("video", active, ended, audio);
      const { voiceMode } = await import("@/platform/mock/fixtures/guilds");
      if (voiceMode === "clips") mockWindow = (await import("@/platform/mock/fixtures/guildSpace")).hubGames[0].name;
    } else {
      stream = await (device ? captureDevice(device, audio, screenConstraints(profile)) : captureScreen(audio, screenConstraints(profile)));
      const stop = () => { for (const track of stream.getTracks()) track.stop(); };
      if (active.aborted) stop();
      else active.addEventListener("abort", stop, { once: true });
    }
    active.throwIfAborted();
    for (const track of stream.getAudioTracks()) {
      if (!audio) track.stop();
      else track.enabled = false;
    }
    const track = stream.getVideoTracks()[0];
    if (!track || track.readyState === "ended") ended();
    else track.addEventListener("ended", ended, { signal: active });
    return stream;
  }, profile, onPicture);
  const info: { profile: ScreenProfile; mockWindow?: string } = { profile, mockWindow };
  return Object.assign(screen, info);
}

async function openVideo(
  signal: AbortSignal,
  failed: (error: unknown) => void,
  source: VideoCapture,
  profile?: ScreenProfile,
  onPicture?: (frame: VideoFrame) => void,
  transform?: Transform,
): Promise<CameraSource & Pick<Camera, "thumbnail" | "changeQuality">> {
  signal.throwIfAborted();
  const video = document.createElement("video");
  const unsupported = () => profile
    ? new DOMException("This browser doesn’t support VP9 screen video.", "NotSupportedError")
    : new Error("This browser doesn’t support VP9 camera video.");
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined" || !video.requestVideoFrameCallback) {
    throw unsupported();
  }
  const session = new AbortController();
  const active = AbortSignal.any([signal, session.signal]);
  let started = false;
  function fail(error: unknown) {
    if (active.aborted) return;
    session.abort(error);
    if (started) failed(error);
  }
  function ended() {
    fail(new DOMException(profile ? "Screen capture ended." : "Camera disconnected or lost access.", "NotReadableError"));
  }
  async function checkEncoder(encoding: VideoEncoderConfig) {
    if (!(await VideoEncoder.isConfigSupported(encoding)).supported) throw unsupported();
    active.throwIfAborted();
  }

  try {
    if (!profile) await checkEncoder(cameraEncoding);
    let stream = await source("video", active, ended);
    active.throwIfAborted();
    if (!profile) {
      const { width, height, framerate } = cameraEncoding;
      await stream.getVideoTracks()[0].applyConstraints({ width, height, aspectRatio: width / height, frameRate: framerate });
      active.throwIfAborted();
      if (transform) stream = await transform(stream, active);
    }
    await playCamera(video, stream, active, ended);
    active.throwIfAborted();
    if (profile?.resolution === 0) fitSource(profile, video);
    const encoding = profile ? screenEncoding(profile) : cameraEncoding;
    if (profile) await checkEncoder(encoding);
    const camera = new Camera(stream, video, active, fail, encoding, profile, onPicture);
    started = true;
    return camera;
  } catch (error) {
    session.abort(error);
    throw active.reason;
  }
}

interface VideoCanvas {
  width: number;
  height: number;
  getContext(type: "2d", options: CanvasRenderingContext2DSettings): Pick<CanvasRenderingContext2D, "drawImage" | "clearRect"> | null;
}

export function videoPlayback(canvas: VideoCanvas, signal: AbortSignal, visible: (show: boolean) => void,
  preview?: (frame: VideoFrame) => void): (frame: CameraFrame) => void {
  const context = canvas.getContext("2d", { alpha: false });
  let decoder: VideoDecoder | undefined;
  let ticks = 0;
  let stale: ReturnType<typeof setTimeout> | undefined;

  function reset() {
    if (decoder && decoder.state !== "closed") decoder.close();
    decoder = undefined;
  }
  function hide() {
    reset();
    if (stale === undefined) return;
    clearTimeout(stale);
    stale = undefined;
    context?.clearRect(0, 0, canvas.width, canvas.height);
    visible(false);
  }
  signal.addEventListener("abort", hide, { once: true });

  return ({ data, key, timestamp }) => {
    if (signal.aborted || !context) return;
    if (!data || data.length > Math.ceil(maxFrameBytes / 3) * 4) return reset();
    const delta = (timestamp - ticks) | 0;
    if (decoder && delta <= 0) return;
    if (decoder && (delta > 45_000 || decoder.decodeQueueSize >= 3)) reset();
    try {
      if (!decoder) {
        if (!key) return;
        const current = new VideoDecoder({
          error() { if (decoder === current) reset(); },
          output(frame) {
            try {
              if (decoder !== current) return;
              if (canvas.width !== frame.displayWidth) canvas.width = frame.displayWidth;
              if (canvas.height !== frame.displayHeight) canvas.height = frame.displayHeight;
              context.drawImage(frame, 0, 0);
              videoFrame(canvas, frame.displayWidth, frame.displayHeight);
              preview?.(frame);
              const first = stale === undefined;
              clearTimeout(stale);
              stale = setTimeout(hide, 2000);
              if (first) visible(true);
            } finally {
              frame.close();
            }
          },
        });
        decoder = current;
        decoder.configure({ codec, optimizeForLatency: true });
        ticks = timestamp;
      } else {
        ticks += delta;
      }
      const bytes = unbase64(data);
      const chunk: EncodedVideoChunkInit & { transfer: ArrayBuffer[] } = {
        type: key ? "key" : "delta", timestamp: Math.round(ticks * 1000 / 90), data: bytes, transfer: [bytes.buffer],
      };
      decoder.decode(new EncodedVideoChunk(chunk));
    } catch {
      reset();
    }
  };
}
