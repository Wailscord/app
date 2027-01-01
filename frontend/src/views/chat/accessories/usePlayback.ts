import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MediaHTMLAttributes, type RefObject } from "react";
import { create } from "zustand";
import { readJSON, writeJSON } from "@/stores/core";
import { volumePercent, volumeSetting } from "@/utils/volume";
import { playback } from "./playback";

const volumeKey = "MediaPlayerVolume";

function savedVolume() {
  const saved = readJSON<{ volume?: unknown; muted?: unknown } | null>(volumeKey, null);
  return {
    volume: typeof saved?.volume === "number" ? Math.min(1, Math.max(0, saved.volume)) : 1,
    muted: saved?.muted === true,
  };
}

const useSavedVolume = create(savedVolume);

function save(change: Partial<ReturnType<typeof savedVolume>>) {
  useSavedVolume.setState(change);
  writeJSON(volumeKey, useSavedVolume.getState());
}

export function useMediaVolume(media: RefObject<HTMLMediaElement | null>, keepsMute = false) {
  const saved = useSavedVolume();
  const [own, setOwn] = useState(false);
  const { volume } = saved;
  const muted = keepsMute ? saved.muted : own;
  useLayoutEffect(() => {
    if (!media.current) return;
    media.current.volume = volume;
    media.current.muted = muted;
  }, [media, volume, muted]);
  function mute(next: boolean) {
    setOwn(next);
    save({ muted: next });
  }
  return {
    value: Math.round(volumePercent(volume * 100)),
    muted,
    onToggle: () => mute(!muted),
    onChange(percent: number) {
      save({ volume: volumeSetting(percent) / 100 });
      if (muted !== (percent === 0)) mute(percent === 0);
    },
  };
}

export function usePlayback<T extends HTMLMediaElement>(failure: string, { duration: known = 0, rewind = false } = {}) {
  const ref = useRef<T>(null);
  const scrubbing = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [duration, setDuration] = useState(known);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const element = ref.current;
    if (!playing || !element || element.paused || element.ended) return;
    playback(element, true);
    return () => playback(element, false);
  }, [playing]);
  const events: MediaHTMLAttributes<T> = {
    onPlay: () => { setError(null); setPlaying(true); },
    onPause: ({ currentTarget }) => { if (!scrubbing.current && currentTarget.paused) setPlaying(false); },
    onTimeUpdate: ({ currentTarget }) => setElapsed(currentTarget.currentTime),
    onLoadedMetadata: ({ currentTarget }) => {
      if (Number.isFinite(currentTarget.duration)) setDuration(currentTarget.duration);
    },
    onEnded: ({ currentTarget }) => {
      if (scrubbing.current) return;
      setPlaying(false);
      if (rewind) currentTarget.currentTime = 0;
      setElapsed(currentTarget.currentTime);
    },
    onError: () => { setPlaying(false); setError(failure); },
  };
  async function play() {
    const element = ref.current;
    if (!element) return;
    if (element.error) element.load();
    try { await element.play(); }
    catch (reason) {
      if (reason instanceof DOMException && reason.name === "AbortError") return;
      setPlaying(false);
      setError(failure);
    }
  }
  async function toggle() {
    if (ref.current && !ref.current.paused) ref.current.pause();
    else await play();
  }
  function seek(time: number) {
    if (!ref.current) return;
    ref.current.currentTime = time;
    setElapsed(time);
  }
  function scrub(active: boolean) {
    const element = ref.current;
    if (!element) return;
    if (active) {
      if (element.paused) return;
      scrubbing.current = true;
      element.pause();
    } else if (scrubbing.current) {
      scrubbing.current = false;
      if (element.ended) setPlaying(false);
      else void play();
    }
  }
  const ended = !playing && duration > 0 && elapsed >= duration;
  return { ref, events, playing, elapsed, duration, ended, error, setError, play, toggle, seek, scrub };
}

export type Playback = Omit<ReturnType<typeof usePlayback>, "ref" | "events"> & { ref: RefObject<HTMLMediaElement | null> };

export function playbackKeys({ ref, duration, play, toggle, seek }: Playback) {
  return (event: KeyboardEvent<HTMLElement>) => {
    const { target, key } = event;
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      !ref.current || !(target instanceof Element) || !event.currentTarget.contains(target)) return;
    if (key === " ") {
      if (target.closest("button, a")) return;
      if (!event.repeat) void toggle();
    } else if (!duration) return;
    else if (key === "ArrowLeft" || key === "ArrowRight") {
      const step = key === "ArrowLeft" ? -5 : 5;
      seek(Math.min(duration, Math.max(0, ref.current.currentTime + step)));
    } else if (/^\d$/.test(key)) {
      seek(duration * Number(key) / 10);
      if (ref.current.paused) void play();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };
}
