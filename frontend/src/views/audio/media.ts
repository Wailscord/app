import { create } from "zustand";
import { persist } from "zustand/middleware";
import { meterInput } from "./inputLevel";

export type InputProfile = "custom" | "isolation" | "studio";

const isolation = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
const studio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

interface AudioState {
  muted: boolean;
  deafened: boolean;
  audioinput: string;
  audiooutput: string;
  videoinput: string;
  inputVolume: number;
  outputVolume: number;
  streamAttenuation: boolean;
  streamAttenuationStrength: number;
  streamDrawingEnabled: boolean;
  silenceWarning: boolean;
  hardwareMuteNotice: boolean;
  packetPriority: boolean;
  inputProfile: InputProfile;
  processing: typeof isolation;
  pushToTalk: boolean;
  releaseDelay: number;
  autoThreshold: boolean;
  threshold: number;
}

export const useAudio = create<AudioState>()(persist<AudioState>(() => ({
  muted: false, deafened: false,
  audioinput: "", audiooutput: "", videoinput: "",
  inputVolume: 100, outputVolume: 100,
  streamAttenuation: true, streamAttenuationStrength: 50,
  streamDrawingEnabled: true,
  silenceWarning: true, hardwareMuteNotice: true,
  packetPriority: false,
  inputProfile: "custom", processing: { ...isolation },
  pushToTalk: false, releaseDelay: 20,
  autoThreshold: true, threshold: -60,
}), { name: "wailscord-audio" }));

export function microphoneSupport(): MediaTrackSupportedConstraints & { voiceIsolation?: boolean } {
  return navigator.mediaDevices?.getSupportedConstraints?.() ?? {};
}

export function setInputProfile(inputProfile: InputProfile) {
  const state = useAudio.getState();
  if (state.inputProfile === inputProfile || (inputProfile === "studio" && state.pushToTalk)) return;
  if (inputProfile === "isolation") {
    const support = microphoneSupport();
    if (!support.voiceIsolation && !support.noiseSuppression) return;
  }
  useAudio.setState({ inputProfile });
}

export function setPushToTalk(pushToTalk: boolean) {
  const { inputProfile } = useAudio.getState();
  useAudio.setState({ pushToTalk, inputProfile: pushToTalk && inputProfile === "studio" ? "custom" : inputProfile });
}

export function inputProcessing(state: AudioState) {
  switch (state.inputProfile) {
    case "studio": return studio;
    case "isolation": return isolation;
    default: return state.processing;
  }
}

export function inputChanged(next: AudioState, prev: AudioState) {
  return next.audioinput !== prev.audioinput || next.pushToTalk !== prev.pushToTalk || inputProcessing(next) !== inputProcessing(prev);
}

export function sensitivity(state: AudioState) {
  switch (state.inputProfile) {
    case "studio": return { autoThreshold: false, threshold: -84 };
    case "isolation": return { autoThreshold: true, threshold: state.threshold };
    default: return { autoThreshold: state.autoThreshold, threshold: state.threshold };
  }
}

export function toggleMute() {
  useAudio.setState(({ muted, deafened }) => ({ muted: !muted && !deafened, deafened: false }));
}

export function toggleDeafen() {
  useAudio.setState(({ deafened }) => ({ deafened: !deafened }));
}

type RoutableContext = AudioContext & { setSinkId?: (id: string) => Promise<void> };

export function canRouteOutput() {
  return typeof AudioContext !== "undefined" && (typeof (AudioContext.prototype as RoutableContext).setSinkId === "function" || typeof HTMLMediaElement.prototype.setSinkId === "function");
}

export function deviceOptions(devices: readonly MediaDeviceInfo[], kind: MediaDeviceKind, selected: string, defaultLabel: string) {
  const options: { value: string; label: string; disabled?: boolean }[] = [{ value: "", label: defaultLabel }];
  for (const { kind: type, deviceId, label } of devices) {
    if (type !== kind || !deviceId || !label) continue;
    if (deviceId === "default") options[0].label = label.replace(/^default/i, defaultLabel);
    else options.push({ value: deviceId, label });
  }
  if (selected && !options.some((o) => o.value === selected)) {
    options.push({ value: selected, label: "Saved device not listed", disabled: true });
  }
  return options;
}

export function cameraAvailability(devices: readonly MediaDeviceInfo[], selected: string) {
  let available = false, named = 0, missing = !!selected;
  for (const { kind, deviceId, label } of devices) {
    if (kind !== "videoinput") continue;
    available = true;
    if (deviceId === selected) missing = false;
    if (deviceId && deviceId !== "default" && label) named++;
  }
  return { available, multiple: named > 1, missing: missing && named > 0 };
}

function stopTracks(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop();
}

function inputConstraints(kind: "audio" | "video", cameraId?: string): MediaTrackConstraints {
  const settings = useAudio.getState();
  const id = kind === "audio" ? settings.audioinput : cameraId ?? settings.videoinput;
  const constraints: MediaTrackConstraints & { voiceIsolation?: boolean } = id ? { deviceId: { exact: id } } : {};
  if (kind === "video") return constraints;
  const support = microphoneSupport();
  const processing = inputProcessing(settings);
  const isolate = settings.inputProfile === "isolation" && support.voiceIsolation;
  if (support.voiceIsolation) constraints.voiceIsolation = isolate;
  if (support.echoCancellation) constraints.echoCancellation = processing.echoCancellation;
  if (support.autoGainControl) constraints.autoGainControl = processing.autoGainControl;
  if (support.noiseSuppression) constraints.noiseSuppression = !isolate && processing.noiseSuppression;
  return constraints;
}

export async function capture(kind: "audio" | "video", signal: AbortSignal, onEnded: () => void, cameraId?: string) {
  signal.throwIfAborted();
  const stream = await navigator.mediaDevices.getUserMedia({ [kind]: inputConstraints(kind, cameraId) }).catch((error: unknown) => {
    if (!signal.aborted && error instanceof DOMException && error.name === "NotAllowedError") {
      void import("./permissionDenied").then(({ showPermissionDenied }) => showPermissionDenied(kind));
    }
    throw error;
  });
  if (signal.aborted) {
    stopTracks(stream);
    throw signal.reason;
  }
  const tracks = stream.getTracks();
  if (tracks.some((track) => track.readyState === "ended")) {
    stopTracks(stream);
    throw new DOMException("Capture ended", "NotReadableError");
  }
  signal.addEventListener("abort", () => stopTracks(stream), { once: true });
  for (const track of tracks) {
    track.addEventListener("ended", onEnded, { signal });
  }
  return stream;
}

export function playCamera(video: HTMLVideoElement, stream: MediaStream, signal: AbortSignal, ended: () => void) {
  signal.throwIfAborted();
  video.muted = true;
  video.playsInline = true;
  signal.addEventListener("abort", () => {
    video.pause();
    video.srcObject = null;
  }, { once: true });
  video.addEventListener("error", ended, { signal });
  video.srcObject = stream;
  return video.play();
}

export async function connectOutput(context: RoutableContext, output: AudioNode, audiooutput: string, signal: AbortSignal) {
  if (audiooutput) {
    try {
      if (context.setSinkId) {
        await context.setSinkId(audiooutput);
        signal.throwIfAborted();
        output.connect(context.destination);
      } else {
        const player = new Audio();
        await player.setSinkId(audiooutput);
        signal.throwIfAborted();
        const destination = context.createMediaStreamDestination();
        signal.addEventListener("abort", () => {
          player.pause();
          player.srcObject = null;
          stopTracks(destination.stream);
        }, { once: true });
        output.connect(destination);
        player.srcObject = destination.stream;
        await player.play();
        signal.throwIfAborted();
      }
    } catch (error) {
      throw new Error("Can't play through this speaker. Choose another output device.", { cause: error });
    }
  } else {
    output.connect(context.destination);
  }
}

export async function monitorMicrophone(signal: AbortSignal, onEnded: () => void, meter: HTMLMeterElement, refresh: () => void,
  onInput: (detected: boolean) => void) {
  const { audiooutput } = useAudio.getState();
  if (audiooutput && !canRouteOutput()) throw new Error("Choose the default speaker before testing.");
  const context = new AudioContext();
  signal.addEventListener("abort", () => { void context.close(); }, { once: true });
  const [stream] = await Promise.all([capture("audio", signal, onEnded), context.resume()]);
  signal.throwIfAborted();
  refresh();
  const input = context.createGain();
  const output = context.createGain();
  const delay = context.createDelay();
  delay.delayTime.value = 0.6;
  function updateVolume({ inputVolume, outputVolume }: AudioState) {
    input.gain.value = inputVolume / 100;
    output.gain.value = outputVolume / 100;
  }
  updateVolume(useAudio.getState());
  signal.addEventListener("abort", useAudio.subscribe(updateVolume), { once: true });
  context.createMediaStreamSource(stream).connect(input).connect(delay).connect(output);
  await connectOutput(context, output, audiooutput, signal);
  monitorLevel(input, meter, signal, onInput);
  meterInput(input, signal);
}

export function monitorLevel(input: GainNode, meter: HTMLMeterElement, signal: AbortSignal, onInput?: (detected: boolean) => void) {
  if (signal.aborted) return;
  const level = input.context.createAnalyser();
  level.fftSize = 1024;
  input.connect(level);
  const samples = new Float32Array(level.fftSize);
  let frame: number;
  let quietSince = input.context.currentTime;
  let detected = true;
  function measure() {
    level.getFloatTimeDomainData(samples);
    let peak = 0;
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
    if (onInput) {
      const now = input.context.currentTime;
      const db = 20 * Math.log10(peak);
      if (db > -100) quietSince = now;
      const audible = now - quietSince < 2;
      if (detected !== audible) {
        detected = audible;
        onInput(audible);
      }
      meter.value = Math.max(0, Math.min(1, 1 + db / 100));
    } else meter.value = Math.sqrt(peak);
    frame = requestAnimationFrame(measure);
  }
  measure();
  signal.addEventListener("abort", () => {
    cancelAnimationFrame(frame);
    input.disconnect(level);
    meter.value = 0;
  }, { once: true });
}
