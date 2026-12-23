import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import { resizeWaveform, voiceWidth } from "@/views/audio/waveform";

interface SeekProps {
  samples?: string;
  elapsed: number;
  duration: number;
  fluid: boolean;
  position: string;
  seek(seconds: number): void;
  pause(): boolean;
  resume(): void;
}

function decode(data?: string) {
  if (!data || data.length > 344) return [];
  try { return Array.from(atob(data), byte => byte.charCodeAt(0) / 255); }
  catch { return []; }
}

export function VoiceSeek({ samples, elapsed, duration, fluid, seek, pause, resume, position }: SeekProps) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; resume: boolean } | null>(null);
  const reduced = useReducedMotion();
  const [count, setCount] = useState(0);
  const values = useMemo(() => decode(samples), [samples]);
  const bars = useMemo(() => resizeWaveform(values, count, fluid), [count, values, fluid]);
  const progress = duration > 0 ? Math.round(elapsed / duration * count) : 0;
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setCount(Math.floor((entry.contentRect.width + 4) / 6)));
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  function move(e: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointer !== e.pointerId) return;
    const { left, width } = e.currentTarget.getBoundingClientRect();
    if (width > 0) seek(Math.min(1, Math.max(0, (e.clientX - left) / width)) * duration);
  }
  function release(e: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (active?.pointer !== e.pointerId) return;
    drag.current = null;
    if (active.resume) resume();
  }
  return <div ref={ref} className={`voiceSeek${fluid && !reduced ? " voiceSeekEnter" : ""}`}
    style={fluid ? undefined : { width: voiceWidth(duration) }} role="slider" tabIndex={0} aria-label={t("z2lxfe")}
    aria-valuemin={0} aria-valuemax={duration} aria-valuenow={Math.min(duration, Math.floor(elapsed))} aria-valuetext={position}
    onPointerDown={e => {
      if (e.button || !duration || drag.current) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { pointer: e.pointerId, resume: pause() };
      move(e);
    }} onPointerMove={move} onLostPointerCapture={release}
    onKeyDown={e => {
      const step = e.key === "ArrowRight" ? 5 : e.key === "ArrowLeft" ? -5 : undefined;
      if (step == null && e.key !== "Home" && e.key !== "End") return;
      e.preventDefault();
      e.stopPropagation();
      seek(step == null ? e.key === "Home" ? 0 : duration : Math.max(0, Math.min(duration, elapsed + step)));
    }}>
    {bars.map((level, index) => <span key={index} data-played={elapsed > 0 ? index < progress : undefined}
      style={{ height: 2 + level * 22, animationDelay: fluid && !reduced ? `${60 * index / bars.length}ms` : undefined }} />)}
  </div>;
}
