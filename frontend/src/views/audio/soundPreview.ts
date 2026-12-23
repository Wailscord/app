import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { setting, useUserSettingsStore } from "@/stores/userSettings";
import { soundboardURL } from "@/utils/cdn";
import { volumePercent } from "@/utils/volume";
import { connectOutput, useAudio } from "./media";

export function soundboardVolume() {
  const settings = setting("voiceAndVideo", "soundboardSettings");
  if (settings == null) return 100;
  const value = Number(setting("voiceAndVideo", "soundboardSettings", "volume") ?? 0);
  return volumePercent(value);
}

export async function decodeSound(source: string | File, signal: AbortSignal) {
  let input: Blob;
  if (typeof source === "string") {
    const response = await fetch(soundboardURL(source), { signal });
    if (!response.ok) throw new Error(t("jLlfDN"));
    input = await response.blob();
  } else {
    input = source;
  }
  const bytes = await input.arrayBuffer();
  signal.throwIfAborted();
  const context = new OfflineAudioContext(2, 1, 48_000);
  try {
    const buffer = await context.decodeAudioData(bytes);
    if (buffer.duration < 0.001 || buffer.numberOfChannels > 2) throw new RangeError("Unsupported audio format");
    return buffer;
  } catch (cause) {
    throw new Error(t("6w+Dyr"), { cause });
  }
}

interface Preview {
  soundmoji?: boolean;
  id: string;
  volume: number;
  buffer?: AudioBuffer;
  start?: number;
  end?: number;
  progress?(ms: number): void;
}

export function soundmojiVolume() {
  return volumePercent(Number(setting("voiceAndVideo", "soundmojiVolume") ?? 100));
}

function soundboardScale(preview: Preview) {
  const volume = preview.soundmoji ? soundmojiVolume() : soundboardVolume();
  return Math.min(1, useAudio.getState().outputVolume / 100) * volume / 100;
}

export async function playSoundboard(preview: Preview, controller: AbortController, listening?: () => boolean) {
  const { signal } = controller;
  const scale = soundboardScale(preview);
  if (!(scale > 0)) throw new Error(t("Ov14KI"));
  const context = new AudioContext();
  let frame: number | undefined;
  signal.addEventListener("abort", () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    void context.close();
  }, { once: true });
  const { audiooutput } = useAudio.getState();
  const gain = context.createGain();
  gain.gain.value = Math.min(1, preview.volume * scale);
  if (listening) {
    function updateVolume() {
      const next = soundboardScale(preview);
      if (!(next > 0)) controller.abort();
      else gain.gain.value = Math.min(1, preview.volume * next);
    }
    signal.addEventListener("abort", useAudio.subscribe((next, prev) => {
      if (next.deafened || next.audiooutput !== audiooutput) controller.abort();
      else if (next.outputVolume !== prev.outputVolume) updateVolume();
    }), { once: true });
    signal.addEventListener("abort", useUserSettingsStore.subscribe((next, prev) => {
      if (next.settings.voiceAndVideo !== prev.settings.voiceAndVideo) updateVolume();
    }), { once: true });
  }
  const [buffer] = await Promise.all([
    preview.buffer ?? decodeSound(preview.id, signal), context.resume(), connectOutput(context, gain, audiooutput, signal),
  ]);
  signal.throwIfAborted();
  if (listening && !listening()) return controller.abort();
  const node = context.createBufferSource();
  node.buffer = buffer;
  node.connect(gain);
  const { start = 0, end = buffer.duration * 1000, progress } = preview;
  node.onended = () => {
    if (!signal.aborted) {
      progress?.(end);
      controller.abort();
    }
  };
  const started = context.currentTime;
  node.start(0, start / 1000, (end - start) / 1000);
  if (progress) {
    const tick = () => {
      progress(Math.min(end, start + (context.currentTime - started) * 1000));
      frame = requestAnimationFrame(tick);
    };
    tick();
  }
}

export function useSoundPreview() {
  const active = useRef<AbortController | null>(null);
  const [playing, setPlaying] = useState<string>();
  const [error, setError] = useState("");
  const stop = useCallback(() => active.current?.abort(), []);
  useEffect(() => stop, [stop]);
  const toggle = (preview: Preview) => {
    stop();
    setError("");
    if (playing === preview.id) return;
    const controller = new AbortController();
    active.current = controller;
    setPlaying(preview.id);
    controller.signal.addEventListener("abort", () => {
      active.current = null;
      setPlaying(undefined);
    }, { once: true });
    void playSoundboard(preview, controller).catch((e: unknown) => {
      if (controller.signal.aborted) return;
      controller.abort();
      setError(e instanceof Error ? e.message : t("6w+Dyr"));
    });
  };
  return { playing, stop, toggle, error };
}
