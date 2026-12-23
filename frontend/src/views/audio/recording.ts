import { capture, useAudio } from "./media";
import { resizeWaveform } from "./waveform";

export interface VoiceRecording {
  file: File;
  duration_secs: number;
  waveform: string;
}

const limit = 1_199_500;
const formats = ["audio/ogg;codecs=opus", "audio/ogg", "audio/webm;codecs=opus", "audio/webm", "audio/mp4;codecs=opus", "audio/mp4"];

function waveform(levels: number[]) {
  const values = resizeWaveform(levels, Math.min(256, levels.length), false);
  return btoa(String.fromCharCode(...values.map(Math.round)));
}

function recordingInput(context: AudioContext, stream: MediaStream, active: AbortSignal) {
  const input = context.createGain();
  input.gain.value = useAudio.getState().inputVolume / 100;
  active.addEventListener("abort", useAudio.subscribe(({ inputVolume }) => {
    input.gain.value = inputVolume / 100;
  }), { once: true });
  const level = context.createAnalyser();
  level.fftSize = 4096;
  const destination = context.createMediaStreamDestination();
  active.addEventListener("abort", () => {
    for (const track of destination.stream.getTracks()) track.stop();
  }, { once: true });
  destination.channelCount = 1;
  context.createMediaStreamSource(stream).connect(input).connect(level).connect(destination);
  return { level, audio: destination.stream };
}

export function voiceRecordingFormat() {
  if (typeof AudioContext === "undefined" || typeof MediaRecorder === "undefined" || !globalThis.navigator?.mediaDevices?.getUserMedia) return;
  return formats.find(type => MediaRecorder.isTypeSupported(type));
}

export async function startRecording(signal: AbortSignal, onStop: (result: VoiceRecording | Error) => void,
  onSample?: (level: number) => void, onFinalizing?: () => void): Promise<() => void> {
  signal.throwIfAborted();
  const mimeType = voiceRecordingFormat();
  if (!mimeType) {
    throw new Error("This browser can’t record voice messages.");
  }

  const options = { sampleRate: 48000, sinkId: { type: "none" } } as const;
  const context = new AudioContext(options);
  const session = new AbortController();
  const active = session.signal;
  let stopRecorder: (() => void) | undefined;
  function stop() {
    if (active.aborted) return;
    try {
      stopRecorder?.();
    } finally {
      session.abort(signal.reason);
      void context.close();
    }
  }
  signal.addEventListener("abort", stop, { signal: active });
  try {
    const [stream] = await Promise.all([capture("audio", active, stop), context.resume()]);
    active.throwIfAborted();
    const { level, audio } = recordingInput(context, stream, active);
    const samples = new Float32Array(level.fftSize);
    const levels: number[] = [];
    function measure() {
      level.getFloatTimeDomainData(samples);
      let energy = 0;
      for (let i = 0; i < samples.length; i++) energy += samples[i] * samples[i];
      const db = Math.max(-100, Math.min(0, 10 * Math.log10(energy / samples.length)));
      const sample = Math.round((db + 100) * 2.55);
      levels.push(sample);
      onSample?.(sample);
    }

    const recorder = new MediaRecorder(audio, { mimeType, audioBitsPerSecond: 32000 });
    const chunks: Blob[] = [];
    let duration = 0;
    recorder.ondataavailable = ({ data }) => {
      if (!signal.aborted && data.size) chunks.push(data);
    };
    recorder.onerror = () => {
      recorder.onstop = null;
      stop();
      if (!signal.aborted) onStop(new Error("Couldn’t record the voice message."));
    };
    recorder.onstop = () => {
      stop();
      if (signal.aborted) return;
      if (!chunks.length || duration <= 0) return onStop(new Error("No audio was recorded."));
      const type = mimeType.split(";")[0];
      const extension = type === "audio/mp4" ? "m4a" : type.slice("audio/".length);
      const file = new File(chunks, `voice-message.${extension}`, { type });
      onStop({ file, duration_secs: duration, waveform: waveform(levels) });
    };
    recorder.start();
    const started = performance.now();
    const interval = setInterval(measure, 48);
    const timeout = setTimeout(stop, limit);
    stopRecorder = () => {
      clearInterval(interval);
      clearTimeout(timeout);
      duration = Math.min(performance.now() - started, limit) / 1000;
      if (!signal.aborted) {
        if (!levels.length) measure();
        onFinalizing?.();
      }
      if (recorder.state !== "inactive") recorder.stop();
    };
    return stop;
  } catch (error) {
    stop();
    throw error;
  }
}
