import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { showToast } from "@/extensions/registry";
import { ChannelType } from "@/discord/types";
import { emit } from "@/stores/dispatcher";
import { useParticipantAudio } from "@/stores/participantAudio";
import { Permissions } from "@/utils/permissions";
import { useMissingInput } from "./inputDevices";
import { useSilentInput } from "./inputSignal";
import { setInputProfile, setPushToTalk, useAudio } from "./media";
import { CallSpeakers, isSpeaking } from "./speaking";
import { openScreenAudio, openVoiceAudio } from "./voiceCodec";

vi.mock("@/extensions/registry", () => ({ showToast: vi.fn() }));
vi.mock("@/platform/native", () => ({}));
vi.mock("./permissionDenied", () => ({ showPermissionDenied: vi.fn() }));

let controller: AbortController;
beforeEach(() => {
  controller = new AbortController();
  vi.useFakeTimers({ now: 0 });
});
afterEach(() => {
  controller.abort();
  useAudio.setState(useAudio.getInitialState());
  useParticipantAudio.setState({ users: new Map(), v: 0 });
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

class Track extends EventTarget {
  readyState = "live";
  stop() { this.readyState = "ended"; }
}
class Node extends EventTarget {
  target?: unknown;
  connect<T>(target: T) { this.target = target; return target; }
  disconnect = vi.fn();
}
class Gain extends Node {
  gain = { value: 1 };
}
class Port {
  close = vi.fn();
  postMessage = vi.fn();
  onmessage?: (event: { data: { samples: Float32Array; start: number } | { detected: boolean; generation: number } }) => void;
  detect(detected: boolean, generation = 0) { this.onmessage?.({ data: { detected, generation } }); }
  constructor(private channels: number) {}
  send(value: number, start = 0) {
    const samples = new Float32Array(960 * this.channels);
    samples[0] = value;
    this.onmessage?.({ data: { start, samples } });
  }
}
class Chunk {
  constructor(readonly init: { data: Uint8Array; timestamp: number }) {}
  get byteLength() { return this.init.data.length; }
  copyTo(dest: Uint8Array) { dest.set(this.init.data); }
}
class Codec {
  static async isConfigSupported() { return { supported: true }; }
  numberOfChannels = 0;
  configure(config: { numberOfChannels: number }) { this.numberOfChannels = config.numberOfChannels; }
  close = vi.fn();
}

function setup() {
  const fail = vi.fn();
  const tracks: Track[] = [];
  const getUserMedia = vi.fn(async () => {
    const track = new Track();
    tracks.push(track);
    return { getTracks: () => [track] };
  });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  const ports: Port[] = [];
  const modes: unknown[] = [];
  vi.stubGlobal("AudioWorkletNode", class extends Node {
    port: Port;
    constructor(_context: AudioContext, _name: string, options: AudioWorkletNodeOptions) {
      super();
      this.port = new Port(options.channelCount ?? 2);
      ports.push(this.port);
      modes.push(options.processorOptions);
    }
  });
  const close = vi.fn();
  const setSinkId = vi.fn();
  const gains: Gain[] = [];
  const analyser = { fftSize: 0, getFloatTimeDomainData: (data: Float32Array) => data.fill(0.25) };
  const starts: number[] = [];
  class Source extends Node {
    buffer?: { channels: Float32Array[] };
    start(time: number) { starts.push(time); }
    stop = vi.fn();
  }
  const sources: Source[] = [];
  const inputs: MediaStream[] = [];
  vi.stubGlobal("MediaStream", class {
    constructor(private tracks: MediaStreamTrack[]) {}
    getTracks() { return this.tracks; }
  });
  vi.stubGlobal("AudioContext", class {
    close = close;
    setSinkId = setSinkId;
    audioWorklet = { addModule: vi.fn() };
    sampleRate = 48_000;
    get currentTime() { return Date.now() / 1000; }
    resume = vi.fn();
    createAnalyser() { return analyser; }
    createGain() {
      const gain = Object.assign(new Gain(), { context: this });
      gains.push(gain);
      return gain;
    }
    createMediaStreamSource(stream: MediaStream) { inputs.push(stream); return new Node(); }
    createBuffer(count: number, length: number) {
      const channels = Array.from({ length: count }, () => new Float32Array(length));
      return { channels, getChannelData: (i: number) => channels[i] };
    }
    createBufferSource() {
      const source = new Source();
      sources.push(source);
      return source;
    }
  });
  vi.stubGlobal("EncodedAudioChunk", Chunk);
  vi.stubGlobal("AudioData", class {
    constructor(readonly init: { data: Float32Array; timestamp: number }) {}
    close = vi.fn();
  });
  const rates: number[] = [];
  const encoders: { output(packet: Chunk): void }[] = [];
  vi.stubGlobal("AudioEncoder", class extends Codec {
    encodeQueueSize = 0;
    constructor(private init: { output(packet: Chunk): void }) { super(); encoders.push(init); }
    override configure(config: { numberOfChannels: number; bitrate: number }) {
      super.configure(config);
      rates.push(config.bitrate);
    }
    encode({ init }: { init: { data: Float32Array; timestamp: number; numberOfChannels: number; numberOfFrames: number } }) {
      if (init.numberOfChannels !== this.numberOfChannels || init.data.length !== this.numberOfChannels * init.numberOfFrames) {
        throw new Error("Invalid PCM format");
      }
      this.init.output(new Chunk({ timestamp: init.timestamp, data: Uint8Array.of(init.data[0]) }));
    }
  });
  const decoders: Codec[] = [];
  const decoded: number[][] = [];
  const released = vi.fn();
  vi.stubGlobal("AudioDecoder", class extends Codec {
    packets: number[] = [];
    decodeQueueSize = 0;
    constructor(private init: { output(data: unknown): void }) {
      super();
      decoders.push(this);
      decoded.push(this.packets);
    }
    decode({ init }: Chunk) {
      this.packets.push(init.data[0]);
      const copyTo = (samples: Float32Array, { planeIndex }: { planeIndex: number }) => samples.fill(init.data[0] / (planeIndex ? -255 : 255));
      this.init.output({ timestamp: init.timestamp, sampleRate: 48_000, numberOfFrames: 960, numberOfChannels: this.numberOfChannels, copyTo, close: released });
    }
  });
  return { fail, tracks, getUserMedia, inputs, ports, modes, close, setSinkId, gains, analyser, starts, sources, encoders, decoders, decoded, released, rates };
}

function frame(timestamp: number, byte: number, userId = "1") {
  return { timestamp, userId, opus: btoa(String.fromCharCode(byte)) };
}

it("follows channel bitrate without reopening capture, including screen audio's minimum", async () => {
  const r = setup();
  const id = "500";
  emit("CHANNEL_CREATE", { id, guild_id: "90", type: ChannelType.GUILD_VOICE, bitrate: 96_000 });
  try {
    const mic = await openVoiceAudio(controller.signal, r.fail, id);
    const screen = await openScreenAudio(new Track() as unknown as MediaStreamTrack, controller.signal, r.fail, id);
    mic.setEnabled(true, true);
    await vi.advanceTimersByTimeAsync(0);
    screen.setEnabled(true);
    expect(r.rates).toEqual([96_000, 128_000]);
    emit("CHANNEL_UPDATE", { id, name: "Renamed" });
    emit("CHANNEL_UPDATE", { id, bitrate: 384_000 });
    emit("CHANNEL_UPDATE", { id, bitrate: 8000 });
    expect(r.rates).toEqual([96_000, 128_000, 384_000, 384_000, 8000, 128_000]);
    expect(r.getUserMedia).toHaveBeenCalledOnce();
    expect(r.tracks[0].readyState).toBe("live");
    r.ports[0].send(12);
    r.ports[1].send(33);
    expect(mic.drain().map(atob)).toEqual(["\x0c"]);
    expect(screen.drain().map(atob)).toEqual(["!"]);
    mic.setEnabled(false, true);
    screen.setEnabled(false);
    emit("CHANNEL_UPDATE", { id, bitrate: 256_000 });
    expect(r.rates).toHaveLength(6);
    mic.setEnabled(true, true);
    await vi.advanceTimersByTimeAsync(0);
    expect(r.rates.at(-1)).toBe(256_000);
  } finally {
    controller.abort();
    emit("CHANNEL_DELETE", { id });
  }
});
it("sends only approved display sound and discards queued and late audio across disable and abort", async () => {
  const r = setup();
  const track = Object.assign(new Track(), { enabled: true }) as unknown as MediaStreamTrack;
  const io = await openScreenAudio(track, controller.signal, r.fail, "10");
  expect(r.inputs).toEqual([]);
  io.setEnabled(true);
  io.setEnabled(true);
  expect(r.inputs.map((stream) => stream.getTracks())).toEqual([[track]]);
  useAudio.setState({ muted: true, deafened: true, inputVolume: 0 });
  for (let i = 1; i <= 5; i++) r.ports[0].send(i);
  expect(io.drain().map(atob)).toEqual(["\x03", "\x04", "\x05"]);
  r.ports[0].send(6);
  io.setEnabled(false);
  expect(r.ports[0].close).toHaveBeenCalledOnce();
  expect(track.enabled).toBe(true);
  io.setEnabled(true);
  r.ports[0].send(7);
  r.encoders[0].output(new Chunk({ timestamp: 0, data: Uint8Array.of(8) }));
  r.ports[1].send(9);
  expect(io.drain().map(atob)).toEqual(["\x09"]);
  r.ports[1].send(10);
  controller.abort();
  r.encoders[1].output(new Chunk({ timestamp: 0, data: Uint8Array.of(11) }));
  io.setEnabled(true);
  expect(io.drain()).toEqual([]);
  expect(r.inputs).toHaveLength(2);
  expect(r.close).toHaveBeenCalledOnce();
  expect(track.readyState).toBe("live");
  expect(r.getUserMedia).not.toHaveBeenCalled();
  expect(r.fail).not.toHaveBeenCalled();
});

it("releases the screen audio context when approval is cancelled during setup", async () => {
  const r = setup();
  const opening = openScreenAudio(new Track() as unknown as MediaStreamTrack, controller.signal, r.fail, "10");
  controller.abort();
  await expect(opening).rejects.toMatchObject({ name: "AbortError" });
  expect(r.close).toHaveBeenCalledOnce();
  expect(r.inputs).toEqual([]);
  expect(r.fail).not.toHaveBeenCalled();
});

it("keeps only the latest three packets and never drains a muted or retired input", async () => {
  const r = setup();
  const io = await openVoiceAudio(controller.signal, r.fail, "10");
  io.play(frame(0, 1));
  expect(r.decoded).toEqual([]);
  io.setEnabled(false, true);
  expect(r.getUserMedia).not.toHaveBeenCalled();
  io.setEnabled(true, true);
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(r.getUserMedia).toHaveBeenCalledOnce();
  for (let i = 1; i <= 5; i++) r.ports[0].send(i);
  expect(io.drain().map(atob)).toEqual(["\x03", "\x04", "\x05"]);
  expect(io.drain()).toEqual([]);
  r.ports[0].send(6);
  useAudio.setState({ muted: true });
  expect(r.tracks[0].readyState).toBe("ended");
  expect(r.ports[0].close).toHaveBeenCalledOnce();
  useAudio.setState({ muted: false, audioinput: "headset" });
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(r.getUserMedia).toHaveBeenLastCalledWith({ audio: { deviceId: { exact: "headset" } } });
  r.encoders[0].output(new Chunk({ timestamp: 0, data: Uint8Array.of(7) }));
  r.ports[1].send(8);
  expect(io.drain().map(atob)).toEqual(["\x08"]);
  r.ports[1].send(9);
  io.setEnabled(false, true);
  expect(r.tracks[1].readyState).toBe("ended");
  expect(io.drain()).toEqual([]);
});

it("keeps local silence reports out of the encoder and retires them on mic and session changes", async () => {
  const r = setup();
  const io = await openVoiceAudio(controller.signal, r.fail, "10");
  const warning = () => useSilentInput.getState().source?.channelId;
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(r.modes[0]).toMatchObject({ detectInput: true });
  const first = r.ports[0];
  first.detect(false);
  expect(warning()).toBe("10");
  expect(io.drain()).toEqual([]);
  expect(first.postMessage).not.toHaveBeenCalledWith("ready");
  io.resetInputDetection();
  expect(first.postMessage).toHaveBeenCalledWith({ resetDetection: 1 });
  first.detect(false);
  expect(warning()).toBeUndefined();
  first.detect(false, 1);
  expect(warning()).toBe("10");
  first.detect(true, 1);
  expect(warning()).toBeUndefined();
  first.send(5);
  expect(io.drain().map(atob)).toEqual(["\x05"]);

  useAudio.setState({ muted: true });
  useAudio.setState({ muted: false });
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  r.ports[1].detect(false);
  expect(warning()).toBeUndefined();
  useAudio.setState({ audioinput: "usb" });
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  r.ports[2].detect(false);
  expect(warning()).toBe("10");
  first.detect(true);
  expect(warning()).toBe("10");
  useAudio.setState({ deafened: true });
  expect(warning()).toBeUndefined();
  r.ports[2].detect(false);
  expect(warning()).toBeUndefined();
  expect(r.getUserMedia).toHaveBeenCalledTimes(3);
});

it("clears the warning on mute, disconnect and push-to-talk without opening a second track", async () => {
  const r = setup();
  const io = await openVoiceAudio(controller.signal, r.fail, "10");
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  r.ports[0].detect(false);
  expect(useSilentInput.getState().source?.channelId).toBe("10");
  useAudio.setState({ muted: true });
  expect(useSilentInput.getState().source).toBeUndefined();
  io.setEnabled(true, true);
  expect(r.getUserMedia).toHaveBeenCalledOnce();
  useAudio.setState({ muted: false, pushToTalk: true });
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(r.modes[1]).toMatchObject({ detectInput: false });
  useAudio.setState({ pushToTalk: false });
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  r.ports[2].detect(false);
  expect(useSilentInput.getState().source?.channelId).toBe("10");
  controller.abort();
  expect(useSilentInput.getState().source).toBeUndefined();
});

it("meters the existing input without opening the microphone or disconnecting the encoder", async () => {
  const r = setup();
  const io = await openVoiceAudio(controller.signal, r.fail, "10");
  const cancel = vi.fn();
  vi.stubGlobal("requestAnimationFrame", () => 17);
  vi.stubGlobal("cancelAnimationFrame", cancel);
  const meter = { value: 0 } as HTMLMeterElement;
  const menu = new AbortController();
  io.monitor(meter, menu.signal);
  expect(r.getUserMedia).not.toHaveBeenCalled();
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(meter.value).toBe(0.5);
  menu.abort();
  expect(r.gains[0].disconnect).toHaveBeenCalledWith(r.analyser);
  expect(cancel).toHaveBeenCalledWith(17);
  expect(meter.value).toBe(0);
  r.ports[0].send(2);
  expect(io.drain().map(atob)).toEqual(["\x02"]);
  io.monitor(meter, new AbortController().signal);
  controller.abort();
  expect(meter.value).toBe(0);
  expect(cancel).toHaveBeenCalledTimes(2);
  expect(r.getUserMedia).toHaveBeenCalledOnce();
});

it("drops captured and late frames across microphone mode changes", async () => {
  const r = setup();
  const io = await openVoiceAudio(controller.signal, r.fail, "10");
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  r.ports[0].send(5);
  useAudio.setState({ pushToTalk: true });
  expect(r.tracks[0].readyState).toBe("ended");
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(r.modes[1]).toMatchObject({ pushToTalk: true });
  r.encoders[0].output(new Chunk({ timestamp: 0, data: Uint8Array.of(7) }));
  r.ports[1].send(8);
  expect(io.drain().map(atob)).toEqual(["\x08"]);
  r.ports[1].send(9);
  useAudio.setState({ pushToTalk: false, autoThreshold: false, threshold: -74 });
  expect(r.tracks[1].readyState).toBe("ended");
  expect(io.drain()).toEqual([]);
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(r.modes[2]).toMatchObject({ pushToTalk: false, autoThreshold: false, threshold: -74 });
  useAudio.setState({ threshold: -32 });
  expect(r.tracks[2].readyState).toBe("live");
  expect(r.ports[2].postMessage).toHaveBeenLastCalledWith({ autoThreshold: false, threshold: -32 });
  expect(r.ports[0].postMessage).toHaveBeenLastCalledWith("stop");
});

it("retires the old encoder and restores custom processing and sensitivity after switching profiles", async () => {
  const r = setup();
  const getSupportedConstraints = () => ({ autoGainControl: true, echoCancellation: true, noiseSuppression: true });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: r.getUserMedia, getSupportedConstraints } });
  const processing = { autoGainControl: false, echoCancellation: true, noiseSuppression: false };
  useAudio.setState({ autoThreshold: false, threshold: -48, processing });
  const io = await openVoiceAudio(controller.signal, r.fail, "10");
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  r.ports[0].send(7);
  setInputProfile("studio");
  expect(r.tracks[0].readyState).toBe("ended");
  expect(io.drain()).toEqual([]);
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(r.getUserMedia).toHaveBeenLastCalledWith({ audio: {
    autoGainControl: false, echoCancellation: false, noiseSuppression: false,
  } });
  expect(r.modes[1]).toMatchObject({ autoThreshold: false, threshold: -84 });
  r.encoders[0].output(new Chunk({ timestamp: 0, data: Uint8Array.of(9) }));
  expect(io.drain()).toEqual([]);

  setInputProfile("isolation");
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(r.modes[2]).toMatchObject({ autoThreshold: true });
  expect(r.getUserMedia).toHaveBeenLastCalledWith({ audio: {
    autoGainControl: true, echoCancellation: true, noiseSuppression: true,
  } });
  setInputProfile("custom");
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(r.modes[3]).toMatchObject({ autoThreshold: false, threshold: -48 });
  expect(r.getUserMedia).toHaveBeenLastCalledWith({ audio: processing });
});

it("discards a late grant when switching to a channel that requires Push to Talk in Studio", async () => {
  const r = setup();
  setInputProfile("studio");
  const io = await openVoiceAudio(controller.signal, r.fail, "10");
  io.setEnabled(true, true);
  setPushToTalk(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(r.tracks[0].readyState).toBe("ended");
  expect(r.ports).toEqual([]);
  expect(useAudio.getState().inputProfile).toBe("custom");
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(r.modes[0]).toMatchObject({ pushToTalk: true });
});

it("lets a Stage speaker unmute independently and keeps denied access local to the Stage", async () => {
  const r = setup();
  useAudio.setState({ muted: true });
  const muted = vi.fn();
  const io = await openVoiceAudio(controller.signal, r.fail, "10", muted);
  io.setEnabled(false, true);
  expect(r.getUserMedia).not.toHaveBeenCalled();
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  r.ports[0].send(3);
  expect(io.drain().map(atob)).toEqual(["\x03"]);
  expect(useAudio.getState().muted).toBe(true);
  io.setEnabled(false, true);
  expect(r.tracks[0].readyState).toBe("ended");
  useAudio.setState({ muted: false });
  r.getUserMedia.mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"));
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(muted).toHaveBeenCalledOnce();
  expect(useAudio.getState().muted).toBe(false);
  expect(io.drain()).toEqual([]);
});

it("releases a late microphone grant without muting the next session", async () => {
  const r = setup();
  const io = await openVoiceAudio(controller.signal, r.fail, "10");
  io.setEnabled(true, true);
  io.setEnabled(false, true);
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(r.tracks.map((t) => t.readyState)).toEqual(["ended", "live"]);
  expect(useAudio.getState().muted).toBe(false);
  expect(showToast).not.toHaveBeenCalled();
  controller.abort();
  expect(r.tracks[1].readyState).toBe("ended");
  expect(r.close).toHaveBeenCalledOnce();
});

it("identifies missing default hardware, not a missing selected USB mic, and clears on a fresh capture", async () => {
  const r = setup();
  const io = await openVoiceAudio(controller.signal, r.fail, "10");
  const notFound = new DOMException("Unavailable", "NotFoundError");
  useAudio.setState({ audioinput: "usb" });
  r.getUserMedia.mockRejectedValueOnce(notFound);
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(useAudio.getState().muted).toBe(true);
  expect(useMissingInput.getState().source).toBeUndefined();
  useAudio.setState({ muted: false, audioinput: "" });
  r.getUserMedia.mockRejectedValueOnce(notFound);
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(useMissingInput.getState().source?.channelId).toBe("10");
  expect(useAudio.getState().muted).toBe(true);
  io.setEnabled(true, true);
  expect(r.getUserMedia).toHaveBeenCalledTimes(2);
  useAudio.setState({ muted: false });
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(useMissingInput.getState().source).toBeUndefined();
  expect(r.tracks[0].readyState).toBe("live");
});

it("only reports an empty authorized device inventory and ignores stale removals and revoked access", async () => {
  const r = setup();
  const permission = Object.assign(new EventTarget(), { state: "prompt" });
  const enumerateDevices = vi.fn(async (): Promise<{ kind: string }[]> => []);
  const mediaDevices = Object.assign(new EventTarget(), { enumerateDevices, getUserMedia: r.getUserMedia });
  vi.stubGlobal("navigator", { mediaDevices, permissions: { query: async () => permission } });
  useAudio.setState({ muted: true });
  await openVoiceAudio(controller.signal, r.fail, "10");
  const missing = () => useMissingInput.getState().source?.channelId;
  expect(missing()).toBeUndefined();
  permission.state = "granted";
  permission.dispatchEvent(new Event("change"));
  await vi.advanceTimersByTimeAsync(0);
  expect(missing()).toBe("10");
  enumerateDevices.mockResolvedValueOnce([{ kind: "audioinput" }]);
  mediaDevices.dispatchEvent(new Event("devicechange"));
  await vi.advanceTimersByTimeAsync(0);
  expect(missing()).toBeUndefined();
  enumerateDevices.mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve([]), 5)))
    .mockResolvedValueOnce([{ kind: "audioinput" }]);
  mediaDevices.dispatchEvent(new Event("devicechange"));
  mediaDevices.dispatchEvent(new Event("devicechange"));
  await vi.advanceTimersByTimeAsync(5);
  expect(missing()).toBeUndefined();
  mediaDevices.dispatchEvent(new Event("devicechange"));
  await vi.advanceTimersByTimeAsync(0);
  expect(missing()).toBe("10");
  permission.state = "denied";
  permission.dispatchEvent(new Event("change"));
  expect(missing()).toBeUndefined();
  permission.state = "granted";
  permission.dispatchEvent(new Event("change"));
  controller.abort();
  await vi.advanceTimersByTimeAsync(0);
  expect(missing()).toBeUndefined();
  expect(r.getUserMedia).not.toHaveBeenCalled();
  expect(useAudio.getState().muted).toBe(true);
});

it("keeps playing after permission denial without repeatedly opening the prompt", async () => {
  const r = setup();
  r.getUserMedia.mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"));
  const io = await openVoiceAudio(controller.signal, r.fail, "10");
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  io.setEnabled(true, true);
  io.play(frame(0, 1));
  vi.advanceTimersByTime(60);
  expect(r.getUserMedia).toHaveBeenCalledOnce();
  expect(useAudio.getState().muted).toBe(true);
  expect(showToast).toHaveBeenCalledWith(expect.stringMatching(/microphone/i), { kind: "error" });
  expect(useMissingInput.getState().source).toBeUndefined();
  expect(r.starts).toEqual([0.06]);
  expect(r.fail).not.toHaveBeenCalled();
});

it("lights only audible playback from the current participant and drops the ring on silence or local mute", async () => {
  const r = setup();
  const channel = { id: "10", type: ChannelType.DM };
  const peer = { channel_id: channel.id, user_id: "2", session_id: "peer" };
  emit("VOICE_STATE_UPDATE", { ...peer, user_id: "1", session_id: "self" });
  emit("VOICE_STATE_UPDATE", peer);
  const activity = new CallSpeakers(channel, "1", controller.signal);
  const io = await openVoiceAudio(controller.signal, r.fail, "10", undefined, activity);
  io.setEnabled(false, true);
  io.play(frame(0, 0, "2"));
  vi.advanceTimersByTime(60);
  expect(isSpeaking("2")).toBe(false);
  io.play(frame(960, 42, "2"));
  vi.advanceTimersByTime(20);
  expect(isSpeaking("2", "10")).toBe(true);
  expect(isSpeaking("1")).toBe(false);
  for (let i = 2; i < 15; i++) {
    io.play(frame(960 * i, 0, "2"));
    vi.advanceTimersByTime(20);
  }
  expect(isSpeaking("2")).toBe(false);
  io.play(frame(960 * 15, 42, "2"));
  vi.advanceTimersByTime(20);
  expect(isSpeaking("2")).toBe(true);
  useParticipantAudio.setState({ users: new Map([["2", { muted: true, volume: 100 }]]) });
  expect(isSpeaking("2")).toBe(false);
  useParticipantAudio.setState({ users: new Map() });
  io.play(frame(960 * 16, 42, "2"));
  vi.advanceTimersByTime(60);
  expect(isSpeaking("2")).toBe(true);
  useAudio.setState({ deafened: true });
  expect(isSpeaking("2")).toBe(false);
  controller.abort();
  expect(vi.getTimerCount()).toBe(0);
});

async function priorityRoom() {
  const r = setup();
  const channel = { id: "80", guild_id: "70", type: ChannelType.GUILD_VOICE };
  const roles = [
    { id: "70", permissions: String(Permissions.VIEW_CHANNEL | Permissions.CONNECT | Permissions.SPEAK) },
    { id: "71", permissions: String(Permissions.PRIORITY_SPEAKER) },
  ];
  const members = ["1", "2", "3", "4"].map((user_id) => ({ user_id, roles: user_id === "3" ? [] : ["71"] }));
  emit("GUILD_CREATE", { id: "70", owner_id: "9", roles, members, channels: [channel] });
  for (const { user_id } of members) {
    emit("VOICE_STATE_UPDATE", { guild_id: "70", channel_id: "80", user_id, session_id: `session-${user_id}` });
  }
  const speakers = new CallSpeakers(channel, "1", controller.signal);
  const io = await openVoiceAudio(controller.signal, r.fail, "10", undefined, speakers);
  controller.signal.addEventListener("abort", () => emit("GUILD_DELETE", { id: "70" }));
  io.setEnabled(false, true);
  return { io, speakers, gains: r.gains };
}

it("ducks only ordinary speech during audible, permitted priority playback, not streams or saved volume", async () => {
  const { io, gains } = await priorityRoom();
  io.play({ ...frame(0, 40, "3"), priority: true });
  io.play({ ...frame(0, 0, "2"), priority: true });
  io.playStream(1, frame(0, 100, "3"), 1.5);
  vi.advanceTimersByTime(40);
  const [, , ordinary, priority, stream] = gains;
  expect(priority.gain.value).toBe(1);
  expect(ordinary.gain.value).toBe(1);
  io.play({ ...frame(960, 42, "2"), priority: true });
  vi.advanceTimersByTime(20);
  expect(ordinary.gain.value).toBe(0.1);
  expect(priority.gain.value).toBe(1);
  expect(stream.gain.value).toBe(1.5);
  useParticipantAudio.setState({ users: new Map([["3", { volume: 150, muted: false }]]) });
  expect(ordinary.gain.value).toBeCloseTo(0.15);
  io.play(frame(1920, 42, "2"));
  vi.advanceTimersByTime(20);
  expect(ordinary.gain.value).toBe(1.5);
  io.play({ ...frame(2880, 42, "2"), priority: true });
  vi.advanceTimersByTime(20);
  expect(ordinary.gain.value).toBeCloseTo(0.15);
  emit("GUILD_ROLE_UPDATE", { guild_id: "70", role: { id: "71", permissions: "0" } });
  expect(ordinary.gain.value).toBe(1.5);
  expect(isSpeaking("2")).toBe(true);
});

it("keeps overlapping priority speakers at full volume and restores gain after the last expires", async () => {
  const { io, speakers, gains } = await priorityRoom();
  speakers.sent(true);
  io.play(frame(0, 42, "3"));
  io.play({ ...frame(0, 42, "2"), priority: true });
  io.play({ ...frame(0, 48, "4"), priority: true });
  const [, , regular, first, second] = gains;
  expect(regular.gain.value).toBe(0.1);
  vi.advanceTimersByTime(40);
  expect(first.gain.value).toBe(1);
  expect(second.gain.value).toBe(1);
  speakers.mute();
  useParticipantAudio.setState({ users: new Map([["2", { muted: true, volume: 100 }]]) });
  expect(first.disconnect).toHaveBeenCalledOnce();
  expect(regular.gain.value).toBe(0.1);
  vi.advanceTimersByTime(200);
  expect(regular.gain.value).toBe(1);
});

it("never grants DM or replaced voice sessions priority over other callers", async () => {
  const r = setup();
  const channel = { id: "90", type: ChannelType.GROUP_DM };
  const self = { user_id: "1", channel_id: "90", session_id: "here" };
  emit("VOICE_STATE_UPDATE", self);
  emit("VOICE_STATE_UPDATE", { ...self, user_id: "2", session_id: "new" });
  const speakers = new CallSpeakers(channel, "1", controller.signal);
  const io = await openVoiceAudio(controller.signal, r.fail, "10", undefined, speakers);
  io.setEnabled(false, true);
  io.play(frame(0, 50, "3"));
  speakers.played("2", "old", true);
  expect(isSpeaking("2")).toBe(false);
  speakers.played("2", "new", true);
  expect(isSpeaking("2")).toBe(true);
  expect(r.gains[2].gain.value).toBe(1);
});

it("doesn't carry pending speech across a move, session change or call end", async () => {
  const r = setup();
  const channel = { id: "10", type: ChannelType.DM };
  const self = { channel_id: channel.id, user_id: "1", session_id: "here" };
  const peer = { channel_id: channel.id, user_id: "2", session_id: "peer" };
  emit("VOICE_STATE_UPDATE", self);
  emit("VOICE_STATE_UPDATE", peer);
  const activity = new CallSpeakers(channel, "1", controller.signal);
  const io = await openVoiceAudio(controller.signal, r.fail, "10", undefined, activity);
  io.setEnabled(false, true);
  io.play(frame(0, 42, "2"));
  emit("VOICE_STATE_UPDATE", { ...peer, session_id: "new" });
  vi.advanceTimersByTime(60);
  expect(isSpeaking("2")).toBe(false);
  io.play(frame(0, 42, "2"));
  vi.advanceTimersByTime(60);
  expect(isSpeaking("2")).toBe(true);
  emit("VOICE_STATE_UPDATE", { ...peer, channel_id: "11" });
  expect(isSpeaking("2")).toBe(false);
  emit("VOICE_STATE_UPDATE", peer);
  expect(isSpeaking("2")).toBe(false);
  activity.played("2", "peer");
  expect(isSpeaking("2")).toBe(true);
  emit("VOICE_STATE_UPDATE", { ...self, session_id: "other-device" });
  activity.played("2", "peer");
  expect(isSpeaking("2")).toBe(false);
  controller.abort();
  emit("VOICE_STATE_UPDATE", self);
  activity.played("2", "peer");
  expect(isSpeaking("2")).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

it("orders packets across RTP wrap per speaker, discards duplicates and cancels scheduled playout on deafen", async () => {
  const r = setup();
  const io = await openVoiceAudio(controller.signal, r.fail, "10");
  io.setEnabled(false, true);
  io.play(frame(2 ** 32 - 960, 1));
  io.play(frame(960, 3));
  io.play(frame(0, 2));
  io.play(frame(0, 22));
  io.play(frame(738290, 4, "2"));
  vi.advanceTimersByTime(80);
  io.play(frame(960, 33));
  io.play(frame(1920, 5));
  expect(r.decoded).toEqual([[1, 2, 3], [4]]);
  expect(r.starts).toEqual([0.06, 0.06, 0.08, 0.1]);
  expect(r.released).toHaveBeenCalledTimes(4);
  useAudio.setState({ deafened: true });
  for (const source of r.sources) expect(source.stop).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
  vi.advanceTimersByTime(200);
  expect(r.decoded).toEqual([[1, 2, 3], [4]]);
});

it.each([{ muted: true, volume: 150 }, { muted: false, volume: 0 }])(
  "drops only the silenced speaker's playing, scheduled and queued audio (mute=$muted, volume=$volume)",
  async (silent) => {
    const r = setup();
    useAudio.setState({ inputVolume: 50, outputVolume: 75 });
    const audible = { muted: false, volume: 150 };
    const users = new Map([["1", audible]]);
    useParticipantAudio.setState({ users });
    const io = await openVoiceAudio(controller.signal, r.fail, "10");
    io.setEnabled(true, true);
    io.play(frame(0, 1));
    io.play(frame(0, 2, "2"));
    io.play(frame(960, 3));
    io.play(frame(1920, 4));
    io.play(frame(1920, 5, "2"));
    await vi.advanceTimersByTimeAsync(65);

    const [mic, master, first, second] = r.gains;
    expect(first.target).toBe(master);
    expect(second.target).toBe(master);
    expect(first.gain.value).toBe(1.5);
    expect(second.gain.value).toBe(1);
    expect(r.starts).toEqual([0.06, 0.06, 0.08]);
    const [playing, other, scheduled] = r.sources;
    expect(playing.target).toBe(first);
    expect(scheduled.target).toBe(first);
    expect(other.target).toBe(second);

    users.set("1", { muted: false, volume: 25 });
    useParticipantAudio.setState({ v: 1 });
    expect(first.gain.value).toBe(0.25);
    expect(playing.stop).not.toHaveBeenCalled();
    users.set("1", silent);
    useParticipantAudio.setState({ v: 2 });
    expect(playing.stop).toHaveBeenCalledOnce();
    expect(scheduled.stop).toHaveBeenCalledOnce();
    expect(first.disconnect).toHaveBeenCalledOnce();
    expect(other.stop).not.toHaveBeenCalled();
    expect(second.gain.value).toBe(1);
    expect(master.gain.value).toBe(0.75);
    expect(mic.gain.value).toBe(0.5);
    expect(r.tracks[0].readyState).toBe("live");
    r.ports[0].send(8);
    expect(io.drain().map(atob)).toEqual(["\x08"]);

    io.play(frame(2880, 6));
    users.set("1", audible);
    useParticipantAudio.setState({ v: 3 });
    vi.advanceTimersByTime(100);
    expect(r.decoded).toEqual([[1, 3], [2, 5]]);
    io.play(frame(3840, 7));
    vi.advanceTimersByTime(40);
    expect(r.decoded).toEqual([[1, 3], [2, 5], [7]]);
    expect(r.gains[4].gain.value).toBe(1.5);
    expect(r.fail).not.toHaveBeenCalled();
  },
);

it("mixes stereo stream audio separately from the same participant's speech and volume", async () => {
  const r = setup();
  const activity = { sessionId: () => "peer", played: vi.fn() };
  const io = await openVoiceAudio(controller.signal, r.fail, "10", undefined, activity);
  io.setEnabled(false, true);
  io.play(frame(0, 0));
  io.playStream(1, frame(0, 255), 1.5);
  vi.advanceTimersByTime(40);
  expect(r.sources[1].buffer?.channels.map((plane) => plane[0])).toEqual([1, -1]);
  expect(activity.played).not.toHaveBeenCalled();
  const [, , voice, stream] = r.gains;
  expect(stream.gain.value).toBe(1.5);
  io.setStreamGain(1, 0.25);
  expect(stream.gain.value).toBe(0.25);
  expect(voice.gain.value).toBe(1);
  io.play(frame(960, 42));
  io.playStream(1, frame(960, 2), 0.25);
  vi.advanceTimersByTime(20);
  expect(activity.played).toHaveBeenCalledOnce();
  useParticipantAudio.setState({ users: new Map([["1", { muted: true, volume: 100 }]]) });
  expect(r.sources[0].stop).toHaveBeenCalledOnce();
  expect(r.sources[1].stop).not.toHaveBeenCalled();
  io.playStream(1, frame(1920, 3), 2);
  vi.advanceTimersByTime(20);
  expect(stream.gain.value).toBe(2);
  expect(r.decoded).toEqual([[0, 42], [255, 2, 3]]);
  expect(r.getUserMedia).not.toHaveBeenCalled();
});

it("updates the live stream mix without changing voices, reopening input or retaining the mixer after the last watch", async () => {
  const r = setup();
  const io = await openVoiceAudio(controller.signal, r.fail, "10");
  io.setEnabled(false, true);
  io.play(frame(0, 25, "2"));
  io.playStream(1, frame(0, 100, "3"), .5);
  io.playStream(2, frame(0, 100, "4"), .75);
  io.play(frame(0, 25, "5"));
  vi.advanceTimersByTime(40);
  expect(r.modes).toEqual([{ strength: 50 }]);
  const port = r.ports[0];
  useAudio.setState({ streamAttenuationStrength: 74 });
  expect(port.postMessage).toHaveBeenLastCalledWith(74);
  io.stopStream(1);
  useAudio.setState({ streamAttenuation: false });
  expect(port.postMessage).toHaveBeenLastCalledWith(null);
  expect(r.sources[1].stop).toHaveBeenCalledOnce();
  expect(r.sources[2].stop).not.toHaveBeenCalled();
  useAudio.setState({ streamAttenuation: true });
  expect(port.postMessage).toHaveBeenLastCalledWith(74);
  io.stopStream(2);
  expect(port.close).toHaveBeenCalledOnce();
  useAudio.setState({ streamAttenuationStrength: 19 });
  expect(port.postMessage).toHaveBeenLastCalledWith("stop");
  expect(r.sources[0].stop).not.toHaveBeenCalled();
  expect(r.sources[3].stop).not.toHaveBeenCalled();
  io.playStream(3, frame(0, 100, "3"), .75);
  expect(r.modes[1]).toEqual({ strength: 19 });
  useAudio.setState({ deafened: true });
  expect(r.ports[1].close).toHaveBeenCalledOnce();
  expect(r.getUserMedia).not.toHaveBeenCalled();
});

it("keeps simultaneous watches independent when muting, resuming and stopping stream audio", async () => {
  const r = setup();
  const io = await openVoiceAudio(controller.signal, r.fail, "10");
  io.setEnabled(false, true);
  io.playStream(7, frame(0, 1, "2"), 1);
  io.playStream(11, frame(0, 3, "3"), 1.5);
  io.playStream(7, frame(960, 2, "2"), 1);
  io.playStream(11, frame(960, 4, "3"), 1.5);
  io.playStream(11, frame(1920, 5, "3"), 1.5);
  vi.advanceTimersByTime(40);
  expect(r.starts).toEqual([0.06, 0.06]);
  const [, , first, second] = r.gains;
  io.setStreamGain(7, 0.25);
  expect(first.gain.value).toBe(0.25);
  expect(second.gain.value).toBe(1.5);
  io.setStreamGain(7, 0);
  expect(r.sources[0].stop).toHaveBeenCalledOnce();
  expect(r.sources[1].stop).not.toHaveBeenCalled();
  expect(r.decoders[0].close).toHaveBeenCalledOnce();
  expect(r.decoders[1].close).not.toHaveBeenCalled();
  vi.advanceTimersByTime(20);
  expect(r.sources[2].target).toBe(second);

  io.playStream(7, frame(1920, 6, "2"), 1);
  io.stopStream(11);
  expect(r.sources[1].stop).toHaveBeenCalledOnce();
  expect(r.sources[2].stop).toHaveBeenCalledOnce();
  expect(r.decoders[1].close).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(40);
  expect(r.decoded).toEqual([[1], [3, 4], [6]]);
  expect(r.starts).toEqual([0.06, 0.06, 0.08, 0.12]);
});

it.each(["stop", "mute", "silent frame", "owner change"])("flushes only stream playback on %s", async (action) => {
  const r = setup();
  const io = await openVoiceAudio(controller.signal, r.fail, "10");
  io.setEnabled(false, true);
  io.playStream(1, frame(0, 1), 1);
  io.playStream(1, frame(960, 2), 1);
  io.playStream(1, frame(1920, 3), 1);
  io.play(frame(0, 4));
  io.play(frame(1920, 5));
  vi.advanceTimersByTime(65);
  if (action === "stop") io.stopStream(1);
  else if (action === "mute") io.setStreamGain(1, 0);
  else if (action === "silent frame") io.playStream(1, frame(2880, 6), 0);
  else io.playStream(1, frame(0, 7, "2"), 1);
  expect(r.sources[0].stop).toHaveBeenCalledOnce();
  expect(r.sources[2].stop).toHaveBeenCalledOnce();
  expect(r.sources[1].stop).not.toHaveBeenCalled();
  vi.advanceTimersByTime(60);
  expect(r.decoded).toEqual(action === "owner change" ? [[1, 2], [4, 5], [7]] : [[1, 2], [4, 5]]);
});

it.each(["deafen", "disable", "abort"])("cancels all streams and ignores late packets on %s", async (action) => {
  const r = setup();
  const io = await openVoiceAudio(controller.signal, r.fail, "10");
  io.setEnabled(false, true);
  io.playStream(1, frame(0, 1), 1);
  io.playStream(1, frame(960, 2), 1);
  io.playStream(2, frame(0, 4, "2"), 1);
  io.playStream(2, frame(960, 5, "2"), 1);
  vi.advanceTimersByTime(40);
  if (action === "deafen") useAudio.setState({ deafened: true });
  else if (action === "disable") io.setEnabled(false, false);
  else controller.abort();
  io.playStream(1, frame(1920, 3), 1);
  io.playStream(2, frame(1920, 6, "2"), 1);
  vi.advanceTimersByTime(100);
  expect(r.starts).toEqual([0.06, 0.06]);
  for (const source of r.sources) expect(source.stop).toHaveBeenCalledOnce();
  for (const decoder of r.decoders) expect(decoder.close).toHaveBeenCalledOnce();
  expect(r.decoded).toEqual([[1], [4]]);
  expect(vi.getTimerCount()).toBe(0);
});

it("disconnects speaker gain nodes on expiry or abort and keeps playback silent while deafened", async () => {
  const r = setup();
  const io = await openVoiceAudio(controller.signal, r.fail, "10");
  io.setEnabled(false, true);
  io.play(frame(0, 1));
  vi.advanceTimersByTime(2040);
  const expired = r.gains[2];
  expect(expired.disconnect).toHaveBeenCalledOnce();
  useParticipantAudio.setState({ users: new Map([["1", { muted: false, volume: 50 }]]) });
  expect(expired.gain.value).toBe(1);
  io.play(frame(960, 2));
  expect(r.gains[3].gain.value).toBe(0.5);
  useAudio.setState({ deafened: true });
  expect(r.gains[3].disconnect).toHaveBeenCalledOnce();
  useParticipantAudio.setState({ users: new Map() });
  io.play(frame(1920, 3));
  vi.advanceTimersByTime(60);
  expect(r.decoded).toEqual([[1], []]);

  useAudio.setState({ deafened: false });
  io.setEnabled(false, true);
  io.play(frame(2880, 4));
  const active = r.gains[4];
  controller.abort();
  useParticipantAudio.setState({ users: new Map([["1", { muted: false, volume: 25 }]]) });
  expect(active.disconnect).toHaveBeenCalledOnce();
  expect(active.gain.value).toBe(1);
  expect(vi.getTimerCount()).toBe(0);
});

it("rebases after an excessive lead or underrun and discards buffered audio on hangup", async () => {
  const r = setup();
  const io = await openVoiceAudio(controller.signal, r.fail, "10");
  io.setEnabled(false, true);
  io.play(frame(0, 1));
  io.play(frame(48_000, 2));
  vi.advanceTimersByTime(500);
  io.play(frame(48_960, 3));
  vi.advanceTimersByTime(40);
  expect(r.decoded).toEqual([[2, 3]]);
  expect(r.starts).toEqual([0.06, 0.56]);
  io.play(frame(49_920, 4));
  controller.abort();
  io.setEnabled(true, true);
  io.play(frame(50_880, 5));
  vi.advanceTimersByTime(500);
  expect(r.starts).toEqual([0.06, 0.56]);
  expect(r.getUserMedia).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it("returns to the default speaker and stops a replaced mic before opening its successor", async () => {
  const r = setup();
  useAudio.setState({ audiooutput: "headset" });
  const io = await openVoiceAudio(controller.signal, r.fail, "10");
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  useAudio.setState({ inputVolume: 50, outputVolume: 75, audiooutput: "", audioinput: "usb" });
  expect(r.tracks[0].readyState).toBe("ended");
  expect(r.gains.map((g) => g.gain.value)).toEqual([0.5, 0.75]);
  expect(r.setSinkId.mock.calls).toEqual([["headset"], [""]]);
  io.setEnabled(true, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(r.getUserMedia).toHaveBeenLastCalledWith({ audio: { deviceId: { exact: "usb" } } });
  controller.abort();
  useAudio.setState({ audiooutput: "headset" });
  expect(r.setSinkId).toHaveBeenCalledTimes(2);
});

it("closes the gesture context on unsupported Opus without opening the microphone", async () => {
  const r = setup();
  vi.stubGlobal("AudioDecoder", class { static async isConfigSupported() { return { supported: false }; } });
  await expect(openVoiceAudio(controller.signal, r.fail, "10")).rejects.toThrow(/Opus/);
  expect(r.close).toHaveBeenCalledOnce();
  expect(r.getUserMedia).not.toHaveBeenCalled();
});
