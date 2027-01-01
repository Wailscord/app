import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { isLinux } from "@/platform/phone";
import type { VoiceAudio } from "@/platform/types";
import { getChannel, useChannelStore } from "@/stores/channel";
import { InputDevices } from "./inputDevices";
import { meterInput } from "./inputLevel";
import { InputSignal } from "./inputSignal";
import { capture, connectOutput, inputChanged, monitorLevel, sensitivity, useAudio } from "./media";
import { useMutedSpeech } from "./mutedSpeech";
import { voiceGain, watchVoiceGain, type CallSpeakers } from "./speaking";
import workletURL from "./voiceWorklet.js?url&no-inline";

export interface VoiceAudioIO {
  setEnabled(send: boolean, receive: boolean): void;
  listen(enabled: boolean): void;
  resetInputDetection(): void;
  monitor(meter: HTMLMeterElement, signal: AbortSignal): void;
  drain(): string[];
  play(frame: VoiceAudio): void;
  playStream(watch: number, frame: VoiceAudio, gain: number): void;
  setStreamGain(watch: number, gain: number): void;
  stopStream(watch: number): void;
}

function unsupportedAudio(message: string) {
  if (isLinux) showToast("Calls don't work with this version of WebKitGTK. Update it and install the GStreamer plugins \"good\" and \"bad\".", { kind: "error" });
  return new Error(message);
}

const rate = 48_000;
const frameSize = rate / 50;
const format = { codec: "opus", numberOfChannels: 1, sampleRate: rate };
const streamFormat = { ...format, numberOfChannels: 2 };
const encoding = { ...format, bitrate: 64_000, opus: { format: "opus", frameDuration: 20_000, application: "voip" } };
const streamEncoding = { ...streamFormat, bitrate: 128_000, opus: { ...encoding.opus, application: "audio" } };

function inputBitrate(channelId: string, screen: boolean) {
  const channel = getChannel(channelId);
  const bitrate = channel?.guild_id ? channel.bitrate ?? encoding.bitrate : encoding.bitrate;
  return Math.max(screen ? streamEncoding.bitrate : 8000, Math.min(bitrate, 384_000));
}

declare class AudioData {
  constructor(init: {
    format: "f32"; timestamp: number; sampleRate: number; numberOfChannels: number; numberOfFrames: number;
    data: Float32Array; transfer: ArrayBuffer[];
  });
  timestamp: number;
  sampleRate: number;
  numberOfChannels: number;
  numberOfFrames: number;
  copyTo(data: Float32Array, options: { planeIndex: number; format: "f32-planar" }): void;
  close(): void;
}
declare class EncodedAudioChunk {
  constructor(init: { type: "key"; timestamp: number; data: Uint8Array });
  byteLength: number;
  copyTo(data: Uint8Array): void;
}
declare class AudioEncoder {
  constructor(init: { output(chunk: EncodedAudioChunk): void; error(error: DOMException): void });
  static isConfigSupported(config: typeof encoding): Promise<{ supported: boolean }>;
  state: string;
  encodeQueueSize: number;
  configure(config: typeof encoding): void;
  encode(data: AudioData): void;
  close(): void;
}
declare class AudioDecoder {
  constructor(init: { output(data: AudioData): void; error(error: DOMException): void });
  static isConfigSupported(config: typeof format): Promise<{ supported: boolean }>;
  state: string;
  decodeQueueSize: number;
  configure(config: typeof format): void;
  decode(chunk: EncodedAudioChunk): void;
  close(): void;
}

function encodePacket(chunk: EncodedAudioChunk): string {
  const bytes = new Uint8Array(chunk.byteLength);
  chunk.copyTo(bytes);
  if ("toBase64" in bytes && typeof bytes.toBase64 === "function") return bytes.toBase64();
  return btoa(String.fromCharCode(...bytes));
}

function decodePacket(opus: string): Uint8Array {
  if ("fromBase64" in Uint8Array && typeof Uint8Array.fromBase64 === "function") return Uint8Array.fromBase64(opus);
  return Uint8Array.from(atob(opus), (c) => c.charCodeAt(0));
}

function timestamp(samples: number) {
  return Math.round(samples * 1_000_000 / rate);
}

interface Microphone { gain: GainNode; detector: InputSignal; devices: InputDevices }
type WorkletMessage = { samples: Float32Array<ArrayBuffer>; start: number } | { detected: boolean; generation: number };

async function startInput(context: AudioContext, input: Microphone, signal: AbortSignal, packets: string[], fail: (error: unknown) => void,
  channelId: string, muteStage?: () => void) {
  function muted(error?: unknown) {
    if (signal.aborted) return;
    const missing = input.devices.failed(error, useAudio.getState().audioinput);
    if (muteStage) muteStage();
    else useAudio.setState({ muted: true });
    if (missing) return;
    const denied = error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError");
    showToast(denied ? t("xtLKAo") : t("MA+OZh"), { kind: "error" });
  }
  let stream: MediaStream;
  try {
    stream = await capture("audio", signal, muted);
  } catch (error) {
    muted(error);
    return false;
  }
  if (signal.aborted) return false;
  input.devices.clear();
  encodeInput(context, stream, signal, packets, fail, channelId, input);
  return true;
}

function encodeInput(context: AudioContext, stream: MediaStream, signal: AbortSignal, packets: string[],
  fail: (error: unknown) => void, channelId: string, microphone?: Microphone) {
  const config = { ...(microphone ? encoding : streamEncoding), bitrate: inputBitrate(channelId, !microphone) };
  const encoder = new AudioEncoder({
    output(chunk) {
      if (signal.aborted) return;
      if (packets.length === 3) packets.shift();
      packets.push(encodePacket(chunk));
    },
    error(error) { if (!signal.aborted) fail(error); },
  });
  signal.addEventListener("abort", () => {
    if (encoder.state !== "closed") encoder.close();
  }, { once: true });
  encoder.configure(config);
  signal.addEventListener("abort", useChannelStore.subscribe(() => {
    const bitrate = inputBitrate(channelId, !microphone);
    if (signal.aborted || config.bitrate === bitrate) return;
    config.bitrate = bitrate;
    try {
      encoder.configure(config);
    } catch (error) {
      fail(error);
    }
  }), { once: true });
  const source = context.createMediaStreamSource(stream);
  const settings = microphone ? useAudio.getState() : undefined;
  const node = new AudioWorkletNode(context, "voice-input", {
    channelCount: config.numberOfChannels, channelCountMode: "explicit", numberOfOutputs: microphone ? 1 : 0,
    processorOptions: settings ? { pushToTalk: settings.pushToTalk, detectInput: !settings.pushToTalk, ...sensitivity(settings) } : { stereo: true },
  });
  if (microphone && !settings?.pushToTalk) microphone.detector.attach(node.port, signal);
  signal.addEventListener("abort", () => {
    node.port.postMessage("stop");
    node.port.close();
    source.disconnect();
    microphone?.gain.disconnect(node);
    node.disconnect();
  }, { once: true });
  node.addEventListener("processorerror", () => fail(new Error(microphone ? "Microphone processing failed." : "Screen audio processing failed.")), { signal });
  if (settings?.inputProfile === "custom" && !settings.pushToTalk) {
    signal.addEventListener("abort", useAudio.subscribe((next, prev) => {
      if (next.autoThreshold !== prev.autoThreshold || next.threshold !== prev.threshold) {
        node.port.postMessage(sensitivity(next));
      }
    }), { once: true });
  }
  node.port.onmessage = ({ data }: MessageEvent<WorkletMessage>) => {
    if (signal.aborted) return;
    if ("detected" in data) {
      microphone?.detector.report(data.detected, data.generation);
      return;
    }
    node.port.postMessage("ready");
    if (encoder.encodeQueueSize >= 3 || context.currentTime * rate - data.start > 5 * frameSize) return;
    try {
      const audio = new AudioData({
        format: "f32", sampleRate: rate, numberOfChannels: config.numberOfChannels, numberOfFrames: frameSize,
        timestamp: timestamp(data.start), data: data.samples, transfer: [data.samples.buffer],
      });
      try {
        encoder.encode(audio);
      } finally {
        audio.close();
      }
    } catch (error) {
      fail(error);
    }
  };
  if (microphone) {
    source.connect(microphone.gain).connect(node).connect(context.destination);
    meterInput(microphone.gain, signal);
  } else source.connect(node);
}

async function startListening(context: AudioContext, signal: AbortSignal, failed: () => void) {
  const stream = await capture("audio", signal, failed);
  const settings = useAudio.getState();
  const source = context.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(context, "voice-input", {
    channelCount: 1, channelCountMode: "explicit", numberOfOutputs: 1,
    processorOptions: { listen: true, pushToTalk: false, ...sensitivity(settings) },
  });
  node.port.onmessage = () => { if (!signal.aborted) useMutedSpeech.setState({ at: performance.now() }); };
  node.addEventListener("processorerror", failed, { signal });
  signal.addEventListener("abort", () => {
    node.port.postMessage("stop");
    node.port.close();
    source.disconnect();
    node.disconnect();
  }, { once: true });
  source.connect(node).connect(context.destination);
}

export async function openScreenAudio(track: MediaStreamTrack, signal: AbortSignal, fail: (error: unknown) => void, channelId: string):
  Promise<{ setEnabled(enabled: boolean): void; drain(): string[] }> {
  signal.throwIfAborted();
  const unsupported = "This browser doesn’t support Opus screen audio.";
  if (typeof AudioContext === "undefined" || typeof AudioWorkletNode === "undefined"
    || typeof AudioEncoder === "undefined" || typeof AudioData === "undefined") throw unsupportedAudio(unsupported);

  const stream = new MediaStream([track]);
  const context = new AudioContext({ sampleRate: rate, latencyHint: "interactive" });
  const session = new AbortController();
  const packets: string[] = [];
  let input: AbortController | undefined;
  function disable() {
    input?.abort();
    input = undefined;
    packets.length = 0;
  }
  function failed(error: unknown) {
    if (session.signal.aborted) return;
    session.abort();
    fail(error);
  }
  signal.addEventListener("abort", () => session.abort(signal.reason), { signal: session.signal });
  session.signal.addEventListener("abort", () => {
    disable();
    void context.close();
  }, { once: true });
  try {
    if (!context.audioWorklet || context.sampleRate !== rate) throw unsupportedAudio(unsupported);
    const [, encoder] = await Promise.all([
      context.resume(), AudioEncoder.isConfigSupported({ ...streamEncoding, bitrate: inputBitrate(channelId, true) }), context.audioWorklet.addModule(workletURL),
    ]);
    session.signal.throwIfAborted();
    if (!encoder.supported) throw unsupportedAudio(unsupported);
  } catch (error) {
    session.abort();
    throw error;
  }
  return {
    setEnabled(enabled) {
      if (session.signal.aborted || enabled === !!input) return;
      if (!enabled) return disable();
      input = new AbortController();
      try {
        encodeInput(context, stream, input.signal, packets, failed, channelId);
      } catch (error) {
        failed(error);
      }
    },
    drain: () => packets.splice(0),
  };
}

type PlaybackActivity = Pick<CallSpeakers, "sessionId" | "played">;
type VoicePlayback = { sessionId?: string; activity?: PlaybackActivity; failed(error: unknown): void };
const speechFloorPower = 10 ** (-60 / 10);

function audible(samples: Float32Array, start: number) {
  const minimum = (samples.length - start) * speechFloorPower;
  let energy = 0;
  for (let i = start; i < samples.length; i++) {
    energy += samples[i] * samples[i];
    if (energy >= minimum) return true;
  }
  return false;
}

function validPacket({ opus }: VoiceAudio) {
  return !!opus && opus.length <= 2048;
}

class Speaker {
  readonly userId: string;
  private readonly decoder: AudioDecoder;
  readonly output: GainNode;
  private readonly unsubscribe?: () => void;
  private readonly queue: { time: number; opus: string; priority?: boolean }[] = [];
  private priorityTimes?: Set<number>;
  private readonly sources = new Set<AudioBufferSourceNode>();
  private timer?: ReturnType<typeof setTimeout>;
  private closed = false;
  private decoded = -1;
  private latest: number;
  private rtp: number;

  private readonly reportSpeech?: (priority: boolean) => void;

  constructor(private context: AudioContext, master: AudioNode, { userId, timestamp }: VoiceAudio, private gain: number,
    private remove: () => void, readonly voice?: VoicePlayback) {
    this.userId = userId;
    this.rtp = timestamp;
    this.latest = this.now() + 3 * frameSize;
    this.decoder = new AudioDecoder({ output: (data) => this.render(data), error: this.stop });
    this.decoder.configure(voice ? format : streamFormat);
    this.output = context.createGain();
    this.output.gain.value = gain;
    this.output.connect(master);
    if (!voice) return;
    const { activity, sessionId } = voice;
    if (activity && sessionId) this.reportSpeech = (priority) => activity.played(userId, sessionId, priority);
    this.unsubscribe = watchVoiceGain(userId, (gain) => this.setGain(gain));
  }

  setGain(gain: number) {
    if (this.gain === gain) return;
    if (gain === 0) return this.stop();
    this.gain = gain;
    this.output.gain.value = gain;
  }

  private now() {
    return Math.round(this.context.currentTime * rate);
  }

  play(frame: VoiceAudio) {
    const now = this.now();
    const delta = (frame.timestamp - this.rtp) | 0;
    let time = this.latest + delta;
    if (delta > 0) {
      if (time < now || time > now + 10 * frameSize) {
        this.queue.length = 0;
        time = now + 3 * frameSize;
      }
      this.latest = time;
      this.rtp = frame.timestamp;
    }
    if (time < now || time <= this.decoded || this.queue.length >= 10) return;
    let i = this.queue.length;
    while (i && this.queue[i - 1].time > time) i--;
    if (i && this.queue[i - 1].time === time) return;
    this.queue.splice(i, 0, { time, opus: frame.opus, priority: frame.priority });
    if (!i) this.pump();
  }

  private pump = () => {
    clearTimeout(this.timer);
    const now = this.now();
    while (this.queue.length && this.queue[0].time <= now + frameSize) {
      const { time, opus, priority } = this.queue[0];
      this.queue.shift();
      this.decoded = time;
      if (time + frameSize <= now || this.decoder.decodeQueueSize >= 3) continue;
      try {
        const pts = timestamp(time);
        if (priority && this.reportSpeech) (this.priorityTimes ??= new Set()).add(pts);
        this.decoder.decode(new EncodedAudioChunk({ type: "key", timestamp: pts, data: decodePacket(opus) }));
      } catch {
        return this.stop();
      }
    }
    this.timer = this.queue.length
      ? setTimeout(this.pump, Math.ceil((this.queue[0].time - now - frameSize) * 1000 / rate))
      : setTimeout(this.stop, 2000);
  };

  private render(data: AudioData) {
    try {
      const priority = this.priorityTimes?.delete(data.timestamp) ?? false;
      const time = data.timestamp / 1_000_000;
      const offset = Math.max(0, this.context.currentTime - time);
      if (this.closed || offset >= data.numberOfFrames / data.sampleRate) return;
      const buffer = this.context.createBuffer(data.numberOfChannels, data.numberOfFrames, data.sampleRate);
      let speaking = false;
      for (let i = 0; i < data.numberOfChannels; i++) {
        const samples = buffer.getChannelData(i);
        data.copyTo(samples, { planeIndex: i, format: "f32-planar" });
        if (this.reportSpeech) speaking ||= audible(samples, Math.floor(offset * data.sampleRate));
      }
      const source = this.context.createBufferSource();
      source.buffer = buffer;
      source.connect(this.output);
      source.onended = () => this.sources.delete(source);
      source.start(time, offset);
      this.sources.add(source);
      if (speaking) this.reportSpeech?.(priority);
    } catch (error) {
      if (this.voice) this.voice.failed(error);
      else this.stop();
    } finally {
      data.close();
    }
  }

  stop = () => {
    if (this.closed) return;
    this.closed = true;
    this.unsubscribe?.();
    this.output.disconnect();
    clearTimeout(this.timer);
    this.queue.length = 0;
    if (this.decoder.state !== "closed") this.decoder.close();
    for (const source of this.sources) source.stop();
    this.sources.clear();
    this.remove();
  };
}

function attenuation(settings: ReturnType<typeof useAudio.getState>) {
  return settings.streamAttenuation ? settings.streamAttenuationStrength : null;
}

function streamMixer(context: AudioContext, master: GainNode, speakers: Map<string, Speaker>, failed: (error: unknown) => void) {
  const node = new AudioWorkletNode(context, "stream-attenuation", {
    numberOfInputs: 2, outputChannelCount: [2], channelCount: 2, channelCountMode: "explicit",
    processorOptions: { strength: attenuation(useAudio.getState()) },
  });
  const error = () => failed(new Error("Stream audio processing failed."));
  node.addEventListener("processorerror", error);
  const unsubscribe = useAudio.subscribe((next, prev) => {
    const strength = attenuation(next);
    if (strength !== attenuation(prev)) node.port.postMessage(strength);
  });
  for (const speaker of speakers.values()) speaker.output.connect(node, 0, 1);
  node.connect(master);
  return {
    node,
    close() {
      unsubscribe();
      node.removeEventListener("processorerror", error);
      for (const speaker of speakers.values()) speaker.output.disconnect(node);
      node.port.postMessage("stop");
      node.port.close();
      node.disconnect();
    },
  };
}

function playback(context: AudioContext, output: GainNode, failed: (error: unknown) => void, activity?: PlaybackActivity) {
  const speakers = new Map<string, Speaker>();
  const streams = new Map<number, Speaker>();
  let mixer: ReturnType<typeof streamMixer> | undefined;
  function retire(watch: number) {
    streams.delete(watch);
    if (!streams.size) {
      mixer?.close();
      mixer = undefined;
    }
  }
  return {
    stop() {
      for (const speaker of speakers.values()) speaker.stop();
      for (const stream of streams.values()) stream.stop();
    },
    playStream(watch: number, frame: VoiceAudio, gain: number) {
      let stream = streams.get(watch);
      if (gain === 0) return stream?.stop();
      if (stream && stream.userId !== frame.userId) {
        stream.stop();
        stream = undefined;
      }
      if (!validPacket(frame)) return;
      if (stream) stream.setGain(gain);
      else {
        mixer ??= streamMixer(context, output, speakers, failed);
        stream = new Speaker(context, mixer.node, frame, gain, () => retire(watch));
        streams.set(watch, stream);
      }
      stream.play(frame);
    },
    setStreamGain(watch: number, gain: number) { streams.get(watch)?.setGain(gain); },
    stopStream(watch: number) { streams.get(watch)?.stop(); },
    play(frame: VoiceAudio) {
      if (!validPacket(frame)) return;
      const { userId } = frame;
      const sessionId = activity?.sessionId(userId);
      let speaker = speakers.get(userId);
      if (speaker && speaker.voice?.sessionId !== sessionId) {
        speaker.stop();
        speaker = undefined;
      }
      if (!speaker) {
        if (speakers.size >= 64) return;
        const gain = voiceGain(userId);
        if (gain === 0) return;
        speaker = new Speaker(context, output, frame, gain, () => speakers.delete(userId), { failed, sessionId, activity });
        if (mixer) speaker.output.connect(mixer.node, 0, 1);
        speakers.set(userId, speaker);
      }
      speaker.play(frame);
    },
  };
}

type VoiceContext = AudioContext & { setSinkId?(id: string): Promise<void> };

function listener(context: AudioContext) {
  let ear: AbortController | undefined;
  return {
    start() {
      if (ear) return;
      const next = ear = new AbortController();
      void startListening(context, next.signal, () => next.abort()).catch(() => undefined);
    },
    stop() {
      ear?.abort();
      ear = undefined;
    },
  };
}

async function outputRoute(context: VoiceContext, output: GainNode, first: string, active: AbortSignal, failed: (error: unknown) => void) {
  let route = new AbortController();
  active.addEventListener("abort", () => route.abort(), { once: true });
  await connectOutput(context, output, first, route.signal);
  active.throwIfAborted();
  return async (id: string) => {
    route.abort();
    output.disconnect();
    const { signal } = route = new AbortController();
    try {
      if (!id && context.setSinkId) await context.setSinkId("");
      signal.throwIfAborted();
      await connectOutput(context, output, id, signal);
    } catch (error) {
      if (!signal.aborted) failed(error);
    }
  };
}

async function createIO(context: VoiceContext, active: AbortSignal, failed: (error: unknown) => void,
  channelId: string, muteStage?: () => void, activity?: PlaybackActivity): Promise<VoiceAudioIO> {
  const input = context.createGain();
  const microphone = { gain: input, detector: new InputSignal(channelId), devices: new InputDevices(channelId, active) };
  const output = context.createGain();
  const speakers = playback(context, output, failed, activity);
  const packets: string[] = [];
  let mic: AbortController | undefined;
  const ear = listener(context);
  let used = false;
  let receiving = false;

  function mute() {
    mic?.abort();
    mic = undefined;
    packets.length = 0;
  }
  function deafen() {
    receiving = false;
    speakers.stop();
  }
  active.addEventListener("abort", () => {
    mute();
    ear.stop();
    deafen();
  }, { once: true });

  const initial = useAudio.getState();
  const reroute = await outputRoute(context, output, initial.audiooutput, active, failed);
  function update(settings: typeof initial, previous: typeof initial) {
    input.gain.value = settings.inputVolume / 100;
    output.gain.value = settings.outputVolume / 100;
    if ((!muteStage && settings.muted) || settings.deafened || inputChanged(settings, previous)) mute();
    if (settings.deafened || inputChanged(settings, previous)) ear.stop();
    if (settings.audioinput !== previous.audioinput) microphone.detector.reset();
    if (settings.deafened) deafen();
    if (settings.audiooutput !== previous.audiooutput) void reroute(settings.audiooutput);
  }
  update(useAudio.getState(), initial);
  active.addEventListener("abort", useAudio.subscribe(update), { once: true });
  return {
    setEnabled(send, receive) {
      if (active.aborted) return;
      const { muted, deafened } = useAudio.getState();
      if (receive && !deafened) receiving = true;
      else if (receiving) deafen();
      if (send && (muteStage || !muted) && !deafened) {
        if (mic) return;
        ear.stop();
        mic = new AbortController();
        void startInput(context, microphone, mic.signal, packets, failed, channelId, muteStage).then((started) => { if (started) used = true; }, failed);
      } else if (mic) mute();
    },
    listen(enabled) {
      if (!enabled || active.aborted) ear.stop();
      else if (!mic && used) ear.start();
    },
    resetInputDetection() { microphone.detector.reset(); },
    monitor(meter, signal) {
      monitorLevel(input, meter, AbortSignal.any([active, signal]));
    },
    drain: () => packets.splice(0),
    play(frame) {
      if (receiving) speakers.play(frame);
    },
    playStream(watch, frame, gain) {
      if (receiving) speakers.playStream(watch, frame, gain);
    },
    setStreamGain: speakers.setStreamGain,
    stopStream: speakers.stopStream,
  };
}

export async function openVoiceAudio(signal: AbortSignal, fail: (error: unknown) => void, channelId: string,
  muteStage?: () => void, activity?: PlaybackActivity): Promise<VoiceAudioIO> {
  signal.throwIfAborted();
  const unsupported = "This browser doesn’t support Opus audio calls.";
  if (typeof AudioContext === "undefined" || typeof AudioWorkletNode === "undefined" || typeof AudioEncoder === "undefined"
    || typeof AudioDecoder === "undefined" || typeof AudioData === "undefined" || typeof EncodedAudioChunk === "undefined") {
    throw unsupportedAudio(unsupported);
  }
  const context: VoiceContext = new AudioContext({ sampleRate: rate, latencyHint: "interactive" });
  const session = new AbortController();
  const active = session.signal;
  function failed(error: unknown) {
    if (active.aborted) return;
    session.abort();
    fail(error);
  }
  signal.addEventListener("abort", () => session.abort(signal.reason), { signal: active });
  active.addEventListener("abort", () => { void context.close(); }, { once: true });
  try {
    if (!context.audioWorklet || context.sampleRate !== rate) throw unsupportedAudio(unsupported);
    const [, encoder, decoder, , io] = await Promise.all([
      context.resume(), AudioEncoder.isConfigSupported({ ...encoding, bitrate: inputBitrate(channelId, false) }), AudioDecoder.isConfigSupported(format),
      context.audioWorklet.addModule(workletURL), createIO(context, active, failed, channelId, muteStage, activity),
    ]);
    active.throwIfAborted();
    if (!encoder.supported || !decoder.supported) throw unsupportedAudio(unsupported);
    return io;
  } catch (error) {
    session.abort();
    throw error;
  }
}
