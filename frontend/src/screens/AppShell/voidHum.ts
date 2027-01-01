import { proxied } from "@/platform/native";
import { isSoundDisabled, useNotificationSettingsStore } from "@/stores/notifications";
import { useOrbVoid, voidVolume } from "@/stores/orbVoid";
import { connectOutput, useAudio } from "@/views/audio/media";
import { useStreamerMode } from "@/views/settings/streamerMode";

const ambience = "https://cdn.discordapp.com/assets/content/17c54dd44a2b411820ed3f363af68060f2047f871370f1a2541d6fb047853d1f.mp3";
const loudness = .24 * .7, fadeSeconds = 3, humSeconds = 15;

export interface VoidHum {
  extend(): boolean;
  stop(): void;
}

function level() {
  if (isSoundDisabled("orb_void") || document.hidden || !document.hasFocus()) return 0;
  return loudness * voidVolume(useOrbVoid.getState()) * useAudio.getState().outputVolume / 100;
}

export function startVoidHum(): VoidHum | undefined {
  if (level() <= 0) return;
  const controller = new AbortController(), { signal } = controller;
  const context = new AudioContext(), fade = context.createGain(), output = context.createGain();
  let source: AudioBufferSourceNode | undefined, ends = 0;
  const update = () => output.gain.setTargetAtTime(level(), context.currentTime, .03);
  const offs = [useOrbVoid, useAudio, useNotificationSettingsStore, useStreamerMode].map((store) => store.subscribe(update));
  for (const type of ["focus", "blur"]) window.addEventListener(type, update, { signal });
  document.addEventListener("visibilitychange", update, { signal });
  fade.gain.value = 0;
  fade.connect(output);
  update();

  function stop() {
    if (signal.aborted) return;
    controller.abort();
    for (const off of offs) off();
    void context.close();
  }
  function extend() {
    if (signal.aborted) return false;
    void context.resume();
    if (!source) return true;
    const now = context.currentTime, current = fade.gain.value;
    ends = now + humSeconds;
    fade.gain.cancelScheduledValues(now);
    fade.gain.setValueAtTime(current, now);
    fade.gain.linearRampToValueAtTime(1, now + Math.max(.15, fadeSeconds * (1 - current)));
    fade.gain.setValueAtTime(1, ends - fadeSeconds);
    fade.gain.linearRampToValueAtTime(0, ends);
    source.stop(ends);
    return true;
  }
  async function play() {
    await connectOutput(context, output, useAudio.getState().audiooutput, signal);
    const response = await fetch(proxied(ambience) ?? ambience, { signal });
    if (!response.ok) throw new Error("The sound didn't load");
    const buffer = await context.decodeAudioData(await response.arrayBuffer());
    signal.throwIfAborted();
    source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = .5;
    source.loopEnd = 15.5;
    source.onended = stop;
    source.connect(fade);
    source.start(0, .5);
    extend();
  }
  void play().catch(stop);
  return { extend, stop };
}
