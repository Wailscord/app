import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openCamera, pickScreen, videoPlayback } from "./cameraCodec";
import { measureVideo } from "./videoStats";

let session: AbortController;
beforeEach(() => {
  session = new AbortController();
  vi.useFakeTimers();
});
afterEach(() => {
  session.abort();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

class Chunk {
  readonly type: EncodedVideoChunkType;
  readonly timestamp: number;
  constructor(private init: { data: Uint8Array; type: EncodedVideoChunkType; timestamp: number }) {
    this.type = init.type;
    this.timestamp = init.timestamp;
  }
  get byteLength() { return this.init.data.length; }
  copyTo(dest: Uint8Array) { dest.set(this.init.data); }
}

function captureFixture() {
  const failed = vi.fn();
  const track = Object.assign(new EventTarget(), { readyState: "live", stop: vi.fn(), applyConstraints: vi.fn() });
  const sound = Object.assign(new EventTarget(), { readyState: "live", enabled: true, stop: vi.fn() });
  const audio: typeof sound[] = [];
  const stream = { getTracks: () => [track, ...audio], getVideoTracks: () => [track], getAudioTracks: () => audio };
  const getUserMedia = vi.fn(async () => stream);
  const getDisplayMedia = vi.fn(async (_options: DisplayMediaStreamOptions) => stream);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia, getDisplayMedia } });
  let callback: ((now: number) => void) | undefined;
  const video = Object.assign(new EventTarget(), {
    srcObject: null, videoWidth: 900, videoHeight: 1440, play: vi.fn(async () => {}), pause: vi.fn(),
    requestVideoFrameCallback(next: (now: number) => void) { callback = next; return 1; },
    cancelVideoFrameCallback() { callback = undefined; },
  });
  const context = { drawImage: vi.fn(), clearRect: vi.fn(), fillRect: vi.fn() };
  const toDataURL = vi.fn(() => "data:image/jpeg;base64,ABCD");
  vi.stubGlobal("document", {
    createElement: (tag: string) => tag === "canvas" ? { getContext: () => context, captureStream: () => stream, toDataURL } : video,
  });
  const released = vi.fn(), encoded = vi.fn();
  class Frame {
    constructor(readonly source: unknown, readonly init: { timestamp: number }) {}
    close = released;
  }
  vi.stubGlobal("VideoFrame", Frame);
  const configure = vi.fn(), close = vi.fn();
  const isConfigSupported = vi.fn(async (_config: VideoEncoderConfig) => ({ supported: true }));
  let encoderError: WebCodecsErrorCallback;
  vi.stubGlobal("VideoEncoder", class {
    static isConfigSupported = isConfigSupported;
    constructor(private init: { output(packet: Chunk): void; error: WebCodecsErrorCallback }) { encoderError = init.error; }
    configure = configure;
    close = close;
    reset = vi.fn();
    encodeQueueSize = 0;
    encode(frame: Frame, options: VideoEncoderEncodeOptions) {
      encoded(frame.source);
      const type = options.keyFrame ? "key" : "delta";
      this.init.output(new Chunk({ type, timestamp: frame.init.timestamp, data: Uint8Array.of(0xff, 0x80, 0) }));
    }
  });
  function tick(ms = 50) {
    vi.advanceTimersByTime(ms);
    const next = callback;
    callback = undefined;
    next?.(performance.now());
  }
  return {
    failed, track, video, released, close, configure, isConfigSupported, tick, context, encoded, getDisplayMedia, getUserMedia, sound, audio, toDataURL,
    failEncoder: () => encoderError(new DOMException("Encoding failed", "EncodingError")),
  };
}

it("does not leave a camera playing if its session ends while starting the video", async () => {
  const { video, track, failed } = captureFixture();
  video.play.mockImplementation(async () => session.abort());
  await expect(openCamera(session.signal, failed)).rejects.toMatchObject({ name: "AbortError" });
  expect(video.srcObject).toBeNull();
  expect(track.stop).toHaveBeenCalledOnce();
  expect(failed).not.toHaveBeenCalled();
});

it("never connects the raw camera to the encoder video during a filter change or failed mask", async () => {
  const { failed, video, encoded, tick, track } = captureFixture();
  const transform = vi.fn(() => new Promise<MediaStream>(resolve => setTimeout(() => resolve(new EventTarget() as MediaStream), 50)));
  const pending = openCamera(session.signal, failed, undefined, transform);
  await vi.advanceTimersByTimeAsync(0);
  expect(transform).toHaveBeenCalledOnce();
  tick(20);
  expect(video.srcObject).toBeNull();
  expect(encoded).not.toHaveBeenCalled();
  session.abort();
  const rejection = expect(pending).rejects.toMatchObject({ name: "AbortError" });
  await vi.advanceTimersByTimeAsync(30);
  await rejection;
  expect(track.stop).toHaveBeenCalledOnce();
  await expect(openCamera(new AbortController().signal, failed, undefined, async () => { throw new Error("mask lost"); })).rejects.toThrow("mask lost");
  expect(video.srcObject).toBeNull();
  expect(encoded).not.toHaveBeenCalled();
});

it("measures only drained VP9 data and follows encoder changes without counting dropped frames", async () => {
  const { tick, failed } = captureFixture();
  const camera = await openCamera(session.signal, failed);
  tick();
  camera.drain();
  const overlay = measureVideo(camera.stream);
  for (let frame = 0; frame < 20; frame++) {
    tick();
    camera.drain();
  }
  expect(overlay.sample()).toEqual({ width: 1280, height: 720, fps: 20, kbps: .48 });
  tick();
  tick(950);
  expect(camera.drain()).toBeUndefined();
  expect(overlay.sample()).toMatchObject({ fps: 0, kbps: 0 });
  camera.setQuality(50);
  tick();
  camera.drain();
  tick();
  camera.drain();
  expect(overlay.sample()).toEqual({ width: 416, height: 234, fps: 20, kbps: .48 });
  overlay.stop();
});

it("pauses without leaking buffered pictures, then resumes at the requested rate with a keyframe", async () => {
  const { failed, track, configure, released, tick, close } = captureFixture();
  const camera = await openCamera(session.signal, failed);
  tick(47_721_859);
  expect(camera.drain()).toEqual({ data: "/4AA", timestamp: 14, key: true });
  tick();
  camera.setQuality(0);
  tick();
  expect(camera.drain()).toBeUndefined();
  expect(released).toHaveBeenCalledTimes(2);
  expect(track.stop).not.toHaveBeenCalled();
  camera.setQuality(50);
  expect(configure).toHaveBeenLastCalledWith(expect.objectContaining({ width: 416, height: 234, bitrate: 264_063 }));
  tick();
  expect(camera.drain()?.key).toBe(true);
  tick();
  expect(camera.drain()?.key).toBe(false);
  tick(1000);
  expect(camera.drain()?.key).toBe(true);
  tick();
  track.dispatchEvent(new Event("ended"));
  expect(failed).toHaveBeenCalledOnce();
  expect(track.stop).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
  expect(camera.drain()).toBeUndefined();
});

it("changes Auto resolution, FULL and silent frame rates without reopening the camera or sending old deltas", async () => {
  const { failed, configure, tick, getUserMedia, track } = captureFixture();
  const camera = await openCamera(session.signal, failed);
  expect(track.applyConstraints).toHaveBeenCalledWith(expect.objectContaining({ width: 1280, height: 720, frameRate: 30 }));
  expect(configure).toHaveBeenLastCalledWith(expect.objectContaining({ width: 1280, height: 720, bitrate: 2_500_000 }));
  tick();
  expect(camera.drain()?.key).toBe(true);
  tick();
  camera.setQuality(70);
  expect(camera.drain()).toBeUndefined();
  expect(configure).toHaveBeenLastCalledWith(expect.objectContaining({ width: 640, height: 360, bitrate: 625_000 }));
  tick();
  expect(camera.drain()?.key).toBe(true);
  camera.setQuality(79);
  tick();
  expect(camera.drain()?.key).toBe(false);
  camera.setQuality(70, true);
  expect(configure).toHaveBeenLastCalledWith(expect.objectContaining({ width: 1280, height: 720, bitrate: 625_000, framerate: 30 }));
  tick();
  expect(camera.drain()?.key).toBe(true);
  camera.setQuality(70, true, true);
  expect(configure).toHaveBeenLastCalledWith(expect.objectContaining({ framerate: 20 }));
  tick();
  expect(camera.drain()?.key).toBe(true);
  tick(40);
  expect(camera.drain()).toBeUndefined();
  camera.setQuality(1, false, true);
  expect(configure).toHaveBeenLastCalledWith(expect.objectContaining({ width: 256, height: 144, bitrate: 150_000, framerate: 12 }));
  tick();
  expect(camera.drain()?.key).toBe(true);
  tick(80);
  expect(camera.drain()).toBeUndefined();
  camera.setQuality(0, true);
  tick(200);
  expect(camera.drain()).toBeUndefined();
  camera.setQuality(100);
  tick();
  expect(camera.drain()?.key).toBe(true);
  expect(getUserMedia).toHaveBeenCalledOnce();
  expect(failed).not.toHaveBeenCalled();
});

it("skips frames while the bridge stalls and resumes with a fresh keyframe", async () => {
  const { failed, tick, released } = captureFixture();
  const camera = await openCamera(session.signal, failed);
  for (let i = 0; i < 10; i++) tick();
  expect(released.mock.calls.length).toBeLessThan(4);
  expect(camera.drain()).toBeUndefined();
  tick();
  expect(camera.drain()?.key).toBe(true);
  tick();
  session.abort();
  expect(camera.drain()).toBeUndefined();
  expect(failed).not.toHaveBeenCalled();
});

it("opens the video-only picker in the click and stops a selection that arrives after cancellation", async () => {
  const { getDisplayMedia, track, failed, video } = captureFixture();
  const opening = pickScreen(session.signal, failed, false);
  expect(getDisplayMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false }));
  session.abort();
  await expect(opening).rejects.toMatchObject({ name: "AbortError" });
  expect(track.stop).toHaveBeenCalledOnce();
  expect(video.play).not.toHaveBeenCalled();
  expect(failed).not.toHaveBeenCalled();
});

it.each([true, false])("keeps display sound out of the preview with consent %s", async (requested) => {
  const { audio, sound, getDisplayMedia, getUserMedia, failed } = captureFixture();
  audio.push(sound);
  await pickScreen(session.signal, failed, false, requested);
  expect(getDisplayMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: requested }));
  expect(getUserMedia).not.toHaveBeenCalled();
  if (requested) {
    expect(sound.enabled).toBe(false);
    expect(sound.stop).not.toHaveBeenCalled();
  } else {
    expect(sound.stop).toHaveBeenCalled();
  }
  session.abort();
  expect(sound.stop).toHaveBeenCalled();
});

it("uses only the synthetic pattern for a mock screen and stops it on cancellation", async () => {
  const { getDisplayMedia, getUserMedia, track, failed } = captureFixture();
  await pickScreen(session.signal, failed, true);
  expect(getDisplayMedia).not.toHaveBeenCalled();
  expect(getUserMedia).not.toHaveBeenCalled();
  session.abort();
  expect(track.stop).toHaveBeenCalledOnce();
  expect(failed).not.toHaveBeenCalled();
});

it("releases the preview when screen access is revoked before confirmation", async () => {
  const { track, failed, video, close } = captureFixture();
  await pickScreen(session.signal, failed, false);
  track.dispatchEvent(new Event("ended"));
  expect(track.stop).toHaveBeenCalledOnce();
  expect(video.srcObject).toBeNull();
  expect(close).toHaveBeenCalledOnce();
  expect(failed).toHaveBeenCalledWith(expect.objectContaining({ name: "NotReadableError" }));
});

it("fits one approved portrait source into a JPEG without starting another capture or encoding for viewers", async () => {
  const { failed, track, video, context, getDisplayMedia, toDataURL, encoded } = captureFixture();
  const screen = await pickScreen(session.signal, failed, false, false, { resolution: 0, fps: 5 });
  Object.assign(video, { paused: false, readyState: 2 });
  Object.assign(track, { enabled: true, muted: true });
  expect(screen.thumbnail()).toBeUndefined();
  Object.assign(track, { muted: false });
  expect(screen.thumbnail()).toBe("data:image/jpeg;base64,ABCD");
  expect(context.drawImage).toHaveBeenLastCalledWith(expect.objectContaining({ width: 900, height: 1440 }), 0, 0, 180, 288);
  expect(toDataURL).toHaveBeenCalledWith("image/jpeg");
  expect(encoded).not.toHaveBeenCalled();
  expect(getDisplayMedia).toHaveBeenCalledOnce();
  session.abort();
  expect(screen.thumbnail()).toBeUndefined();
  expect(toDataURL).toHaveBeenCalledOnce();
});

it("encodes only after confirmation, letterboxes resized windows and drops paused pictures", async () => {
  const { failed, video, context, encoded, configure, tick } = captureFixture();
  const screen = await pickScreen(session.signal, failed, false);
  tick();
  expect(encoded).not.toHaveBeenCalled();
  screen.setQuality(100);
  tick();
  expect(configure).toHaveBeenCalledWith(expect.objectContaining({
    width: 1280, height: 720, framerate: 30, bitrate: 2_500_000,
  }));
  expect(encoded).toHaveBeenCalledWith(expect.objectContaining({ width: 1280, height: 720 }));
  expect(context.drawImage).toHaveBeenLastCalledWith(video, 415, 0, 450, 720);
  expect(screen.drain()?.key).toBe(true);
  video.videoWidth = 2560;
  video.videoHeight = 1080;
  context.clearRect.mockClear();
  tick(34);
  expect(context.clearRect).toHaveBeenCalledWith(0, 0, 1280, 720);
  expect(context.drawImage).toHaveBeenLastCalledWith(video, 0, 90, 1280, 540);
  screen.setQuality(0);
  tick();
  expect(encoded).toHaveBeenCalledTimes(2);
  expect(screen.drain()).toBeUndefined();
  screen.setQuality(50);
  tick();
  expect(configure).toHaveBeenLastCalledWith(expect.objectContaining({ bitrate: 1_250_000 }));
  expect(screen.drain()?.key).toBe(true);
});

it.each([
  { resolution: 720, fps: 60, width: 1280, bitrate: 3_750_000, level: 40 },
  { resolution: 1080, fps: 30, width: 1920, bitrate: 4_000_000, level: 40 },
  { resolution: 1080, fps: 60, width: 1920, bitrate: 6_000_000, level: 41 },
  { resolution: 1440, fps: 15, width: 2560, bitrate: 6_000_000, level: 50 },
  { resolution: 1440, fps: 60, width: 2560, bitrate: 9_000_000, level: 50 },
] as const)("captures and publishes $resolution at $fps fps", async ({ resolution, fps, width, bitrate, level }) => {
  const { failed, getDisplayMedia, isConfigSupported, configure, tick, encoded } = captureFixture();
  const opening = pickScreen(session.signal, failed, false, false, { resolution, fps });
  expect(getDisplayMedia).toHaveBeenCalledWith({
    audio: false, video: { width: { max: width }, height: { max: resolution }, frameRate: { ideal: fps, max: fps } },
  });
  const screen = await opening;
  expect(screen.profile).toEqual({ resolution, fps, width, height: resolution });
  const encoding = { codec: `vp09.00.${level}.08`, width, height: resolution, framerate: fps, bitrate, latencyMode: "realtime" };
  expect(isConfigSupported).toHaveBeenCalledWith(encoding);
  expect(configure).not.toHaveBeenCalled();
  screen.setQuality(100);
  expect(configure).toHaveBeenCalledWith(encoding);
  tick(1);
  tick(Math.floor(1000 / fps));
  expect(encoded).toHaveBeenCalledTimes(1);
  tick(1);
  expect(encoded).toHaveBeenCalledTimes(2);
  screen.setQuality(50);
  expect(configure).toHaveBeenLastCalledWith({ ...encoding, bitrate: bitrate / 2 });
});

it.each([
  { input: [5120, 2880], width: 3840, height: 2160, level: 51, bitrate: 12_000_000 },
  { input: [2880, 5120], width: 2160, height: 3840, level: 51, bitrate: 12_000_000 },
  { input: [3240, 4320], width: 2160, height: 2880, level: 51, bitrate: 12_000_000 },
  { input: [1281, 721], width: 1280, height: 720, level: 40, bitrate: 3_750_000 },
  { input: [3840, 200], width: 3840, height: 200, level: 40, bitrate: 3_750_000 },
  { input: [1, 1], width: 2, height: 2, level: 31, bitrate: 3_750_000 },
])("fits Source at first play for $input", async ({ input, width, height, level, bitrate }) => {
  const { failed, video, getDisplayMedia, configure, tick, encoded } = captureFixture();
  video.play.mockImplementation(async () => { [video.videoWidth, video.videoHeight] = input; });
  const screen = await pickScreen(session.signal, failed, false, false, { resolution: 0, fps: 60 });
  expect(getDisplayMedia).toHaveBeenCalledWith({ audio: false, video: { frameRate: { ideal: 60, max: 60 } } });
  expect(screen.profile).toEqual({ resolution: 0, fps: 60, width, height });
  screen.setQuality(100);
  expect(configure).toHaveBeenCalledWith(expect.objectContaining({
    codec: `vp09.00.${level}.08`, width, height, framerate: 60, bitrate,
  }));
  tick();
  expect(encoded).toHaveBeenCalledWith(expect.objectContaining({ width, height }));
});

it("paces Documents at 5 fps and preserves its first Source size across resizes", async () => {
  const { failed, video, tick, configure, context, encoded } = captureFixture();
  const screen = await pickScreen(session.signal, failed, false, false, { resolution: 0, fps: 5 });
  expect(screen.profile).toEqual({ resolution: 0, fps: 5, width: 900, height: 1440 });
  screen.setQuality(100);
  expect(configure).toHaveBeenCalledWith(expect.objectContaining({ framerate: 5, bitrate: 4_000_000 }));
  tick(10);
  expect(screen.drain()?.key).toBe(true);
  video.videoWidth = 640;
  video.videoHeight = 360;
  tick(199);
  expect(encoded).toHaveBeenCalledTimes(1);
  tick(1);
  expect(context.clearRect).toHaveBeenLastCalledWith(0, 0, 900, 1440);
  expect(context.drawImage).toHaveBeenLastCalledWith(video, 130, 540, 640, 360);
  expect(screen.drain()?.key).toBe(false);
});

it("rejects 5 fps outside Source before opening the picker", async () => {
  const { failed, getDisplayMedia } = captureFixture();
  await expect(pickScreen(session.signal, failed, false, false, { resolution: 720, fps: 5 }))
    .rejects.toMatchObject({ name: "NotSupportedError" });
  expect(getDisplayMedia).not.toHaveBeenCalled();
});

it("releases an unsupported Source instead of silently publishing at lower quality", async () => {
  const { failed, track, video, isConfigSupported, configure } = captureFixture();
  isConfigSupported.mockResolvedValueOnce({ supported: false });
  await expect(pickScreen(session.signal, failed, false, false, { resolution: 0, fps: 60 }))
    .rejects.toMatchObject({ name: "NotSupportedError" });
  expect(isConfigSupported).toHaveBeenCalledWith(expect.objectContaining({ width: 900, height: 1440, framerate: 60 }));
  expect(track.stop).toHaveBeenCalledOnce();
  expect(video.srcObject).toBeNull();
  expect(configure).not.toHaveBeenCalled();
});

it("stops sharing immediately and discards pending pictures on encoder failure", async () => {
  const { track, failed, video, failEncoder, tick } = captureFixture();
  const screen = await pickScreen(session.signal, failed, false);
  screen.setQuality(100);
  tick();
  failEncoder();
  expect(track.stop).toHaveBeenCalledOnce();
  expect(video.srcObject).toBeNull();
  expect(screen.drain()).toBeUndefined();
  expect(failed).toHaveBeenCalledOnce();
});

it("lends only active screen pictures to the local recorder and releases the frame immediately", async () => {
  const { tick, released, failed, encoded } = captureFixture();
  const picture = vi.fn(() => expect(released).not.toHaveBeenCalled());
  const screen = await pickScreen(session.signal, failed, false, false, { resolution: 720, fps: 30 }, picture);
  tick();
  expect(picture).not.toHaveBeenCalled();
  screen.setQuality(100);
  tick();
  expect(picture).toHaveBeenCalledOnce();
  expect(picture).toHaveBeenCalledWith(expect.objectContaining({ source: encoded.mock.calls[0][0] }));
  expect(released).toHaveBeenCalledOnce();
  screen.setQuality(0);
  tick();
  session.abort();
  tick();
  expect(picture).toHaveBeenCalledOnce();
});

function playbackFixture(preview?: (frame: VideoFrame) => void) {
  const visible = vi.fn(), released = vi.fn();
  const context = { drawImage: vi.fn(), clearRect: vi.fn() };
  const canvas = { width: 0, height: 0, getContext: () => context };
  const decoders: Decoder[] = [];
  const timestamps: number[] = [];
  class Decoder {
    constructor(readonly init: VideoDecoderInit) { decoders.push(this); }
    configure = vi.fn();
    close = vi.fn();
    decodeQueueSize = 0;
    decode(chunk: Chunk) { timestamps.push(chunk.timestamp); }
    output() {
      const frame = { displayWidth: 640, displayHeight: 360, close() { released(); } };
      this.init.output(frame as VideoFrame);
    }
  }
  vi.stubGlobal("VideoDecoder", Decoder);
  vi.stubGlobal("EncodedVideoChunk", Chunk);
  const play = videoPlayback(canvas, session.signal, visible, preview);
  function push(timestamp: number, key = false, data = "AQ==") { play({ timestamp, key, data }); }
  return { visible, released, context, decoders, timestamps, push, canvas };
}

it("reports displayed FPS separately across tiles and discards stale decoder and hover history", () => {
  const a = playbackFixture();
  const first = measureVideo(a.canvas);
  a.push(0, true);
  a.decoders[0].output();
  a.decoders[0].init.error(new DOMException("invalid stream"));
  a.decoders[0].output();
  a.push(4500, true);
  const b = playbackFixture();
  const other = measureVideo(b.canvas);
  b.push(0, true);
  vi.advanceTimersByTime(500);
  const later = measureVideo(a.canvas);
  a.decoders[1].output();
  b.decoders[0].output();
  vi.advanceTimersByTime(500);
  expect(first.sample()).toMatchObject({ width: 640, height: 360, fps: 2 });
  first.stop();
  expect(other.sample()).toMatchObject({ fps: 1 });
  other.stop();
  expect(later.sample()).toMatchObject({ fps: 2 });
  later.stop();
  const next = measureVideo(a.canvas);
  vi.advanceTimersByTime(1000);
  expect(next.sample()).toBeUndefined();
  next.stop();
});

it("mirrors only a current decoded frame to a zoom preview before releasing it", () => {
  const preview = vi.fn();
  const { push, decoders, released, context } = playbackFixture(preview);
  push(0, true);
  decoders[0].init.error(new DOMException("Invalid VP9"));
  push(3750, true);
  decoders[0].output();
  expect(preview).not.toHaveBeenCalled();
  decoders[1].output();
  expect(preview.mock.calls[0][0]).toBe(context.drawImage.mock.calls[0][0]);
  expect(preview.mock.invocationCallOrder[0]).toBeLessThan(released.mock.invocationCallOrder[1]);
  session.abort();
  decoders[1].output();
  expect(preview).toHaveBeenCalledOnce();
  expect(released).toHaveBeenCalledTimes(3);
});

it("unwraps RTP time, rejects duplicates, and hides a stalled camera until a fresh keyframe renders", () => {
  const { visible, push, timestamps, decoders } = playbackFixture();
  push(0xffffe000);
  push(0x100000000 - 3000, true);
  push(750);
  push(750);
  push(0xffffffff);
  expect(timestamps).toHaveLength(2);
  expect(timestamps[1] - timestamps[0]).toBeCloseTo(1_000_000 / 24, -1);
  expect(visible).not.toHaveBeenCalled();
  decoders[0].output();
  vi.advanceTimersByTime(1500);
  decoders[0].output();
  vi.advanceTimersByTime(1000);
  expect(visible.mock.calls).toEqual([[true]]);
  vi.advanceTimersByTime(1500);
  expect(visible.mock.calls).toEqual([[true], [false]]);
  push(4500);
  expect(timestamps).toHaveLength(2);
  push(8250, true);
  decoders[1].output();
  expect(visible).toHaveBeenLastCalledWith(true);
});

it("drops invalidated deltas and releases late outputs from failed, overloaded, or cancelled decoders", () => {
  const { push, decoders, timestamps, context, released, visible } = playbackFixture();
  push(0, true);
  decoders[0].init.error(new DOMException("Invalid VP9"));
  push(3750);
  push(7500, true);
  decoders[1].decodeQueueSize = 3;
  push(11250);
  push(15000);
  push(18750, true);
  decoders[0].output();
  decoders[1].output();
  decoders[2].output();
  push(22500, false, "!");
  push(26250);
  session.abort();
  decoders[2].output();
  push(30000, true);
  expect(timestamps).toHaveLength(3);
  expect(context.drawImage).toHaveBeenCalledOnce();
  expect(released).toHaveBeenCalledTimes(4);
  expect(visible.mock.calls).toEqual([[true], [false]]);
});
