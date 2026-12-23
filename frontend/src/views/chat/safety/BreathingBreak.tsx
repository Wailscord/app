import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { Button, Heading, Modal, Text } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import { PauseIcon, PlayIcon } from "@/icons";
import { isSoundDisabled, useNotificationSettingsStore } from "@/stores/notifications";
import { useUserStore } from "@/stores/user";
import { connectOutput, useAudio } from "@/views/audio/media";
import { useStreamerMode } from "@/views/settings/streamerMode";
import "./breathingBreak.css";

function renderBeat(context: AudioContext) {
  const rate = 16_000;
  const loop = context.createBuffer(1, 8 * rate, rate);
  const samples = loop.getChannelData(0);
  const chords = [[110, 261.63, 329.63, 493.88], [87.31, 220, 329.63, 392], [130.81, 246.94, 293.66, 392], [98, 220, 293.66, 349.23]];
  for (const [bar, notes] of chords.entries()) {
    const start = bar * 2 * rate;
    for (const [voice, hz] of notes.entries()) {
      const delay = Math.round(voice * 0.045 * rate);
      const length = 2 * rate - delay;
      const step = 2 * Math.PI * hz / rate;
      for (let i = 0; i < length; i++) {
        const envelope = Math.min(1, i / 600) * (1 - i / length) ** 2;
        samples[start + delay + i] += Math.sin(i * step) * envelope * (voice ? 0.047 : 0.08);
      }
    }
    for (let i = 0; i < rate / 3; i++) {
      const time = i / rate;
      const kick = Math.sin(2 * Math.PI * (54 * time + 1 - Math.exp(-45 * time)));
      samples[start + i] += 0.14 * kick * Math.exp(-16 * time);
      const brush = (Math.random() - 0.5) * Math.exp(-32 * time);
      samples[start + rate + i] += 0.055 * brush;
      samples[start + 1.56 * rate + i] += 0.02 * brush;
    }
  }
  return loop;
}

function soundBlocked() {
  const { deafened, outputVolume } = useAudio.getState();
  return deafened || !(outputVolume > 0) || isSoundDisabled("vibing_wumpus");
}

interface Track {
  loop?: AudioBuffer;
  offset: number;
}

async function playBeat(track: Track, controller: AbortController, started: () => void) {
  const { signal } = controller;
  const { audiooutput } = useAudio.getState();
  const context = new AudioContext();
  const timeout = window.setTimeout(() => controller.abort(), 2000);
  signal.addEventListener("abort", () => {
    clearTimeout(timeout);
    if (context.state !== "closed") void context.close();
  }, { once: true });
  const gain = context.createGain();
  const volume = () => Math.min(1, useAudio.getState().outputVolume / 100) * 0.5;
  function update() {
    if (soundBlocked() || useAudio.getState().audiooutput !== audiooutput) return controller.abort();
    const now = context.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime(volume(), now, 0.03);
  }
  signal.addEventListener("abort", useAudio.subscribe(update), { once: true });
  signal.addEventListener("abort", useNotificationSettingsStore.subscribe(update), { once: true });
  signal.addEventListener("abort", useStreamerMode.subscribe(update), { once: true });
  await Promise.all([context.resume(), connectOutput(context, gain, audiooutput, signal)]);
  if (signal.aborted) return;
  clearTimeout(timeout);
  if (context.state !== "running" || document.hidden) return controller.abort();
  context.addEventListener("statechange", () => {
    if (context.state !== "running") controller.abort();
  }, { signal });
  const source = context.createBufferSource();
  const loop = track.loop ??= renderBeat(context);
  source.buffer = loop;
  source.loop = true;
  source.connect(gain);
  const start = context.currentTime;
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(volume(), start + 0.5);
  source.start(start, track.offset);
  signal.addEventListener("abort", () => {
    track.offset = (track.offset + context.currentTime - start) % loop.duration;
    source.disconnect();
  }, { once: true });
  started();
}

export function BreathingBreak({ onClose }: { onClose(): void }) {
  const reduced = useReducedMotion();
  const [playing, setPlaying] = useState(false);
  const track = useRef<Track>({ offset: 0 });
  const active = useRef<AbortController | null>(null);
  const closing = useRef(false);

  function pause() {
    active.current?.abort();
    setPlaying(false);
  }
  function play(manual: boolean) {
    if (closing.current || document.hidden) return;
    active.current?.abort();
    if (soundBlocked() || typeof AudioContext === "undefined") {
      setPlaying(manual);
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    controller.signal.addEventListener("abort", () => {
      active.current = null;
      setPlaying(false);
    }, { once: true });
    void playBeat(track.current, controller, () => setPlaying(true)).catch(() => controller.abort());
  }
  function stop() {
    closing.current = true;
    pause();
  }
  const open = useEffectEvent(() => { if (!reduced) play(false); });
  const close = useEffectEvent(onClose);
  useLayoutEffect(() => {
    open();
    const visibility = () => { if (document.hidden) pause(); };
    document.addEventListener("visibilitychange", visibility);
    const unsubscribe = useUserStore.subscribe((next, prev) => {
      if (next.currentUserId !== prev.currentUserId) {
        stop();
        close();
      }
    });
    return () => {
      unsubscribe();
      document.removeEventListener("visibilitychange", visibility);
      active.current?.abort();
    };
  }, []);
  useLayoutEffect(() => { if (reduced) pause(); }, [reduced]);

  const title = t("L4ifkZ");
  return <Modal aria-label={title} className="breathingBreak" paddingSize="lg" onClosing={stop} onClose={onClose}
    footer={<>
      <Button variant="secondary" onClick={onClose}>{t("8eKkaf")}</Button>
      <Button icon={playing ? PauseIcon : PlayIcon} onClick={() => playing ? pause() : play(true)}>
        {playing ? t("ZcgDJX") : t("RscU7I")}
      </Button>
    </>}>
    <div className="breathingCycle" aria-hidden="true" data-playing={playing}>
      <div className="breathingBloom"><span /><span /><span /><span /></div>
    </div>
    <Heading variant="heading-xl/semibold">{title}</Heading>
    <Text variant="body-md/normal" color="text-subtle">{t("GkCsLr")}</Text>
  </Modal>;
}
