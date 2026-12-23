import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { useGuildExperimentBucket } from "@/stores/experiments";
import { murmurhash3 } from "@/utils/murmurhash";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { watchFocus } from "./DMIdentity";

const hoisting = murmurhash3("2025-12_voice_channel_hoisting");

export function useVoiceWaveTreatment(guildId: string) {
  const bucket = useGuildExperimentBucket(guildId, hoisting);
  return bucket === 1 || bucket === 2 ? bucket : 0;
}

const ambient = [8, 16, 11, 13, 6];
const burst = [6, 10, 9, 16, 8];
const intro = [[2, 2, 2, 2, 2], [3, 3, 10, 6, 3], [3, 3, 7, 12, 6], [3, 3, 5, 10, 16], [3, 3, 8, 13, 7], [4, 6, 12, 9, 6]];
const jitter = (amount: number) => (Math.random() * 2 - 1) * amount;

function animate(group: SVGGElement, count: number, previous: number) {
  let frame = previous === 0 ? 0 : intro.length;
  const arrival = count > previous;
  const impact = arrival && previous > 0;
  const until = performance.now() + (arrival ? 2000 : 0);
  let quiet = false;
  let next = performance.now() + 4500 + jitter(1500);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let visible = false;
  function tick() {
    const now = performance.now();
    if (now >= next) {
      quiet = !quiet;
      next = now + (quiet ? 2000 + jitter(1000) : 4500 + jitter(1500));
    }
    const entering = now < until;
    const strong = entering && impact;
    const wave = entering && frame < intro.length;
    const heights = wave ? intro[frame++] : strong ? burst : ambient;
    const amplitude = wave ? (frame === 1 ? 2 : 4) : strong ? (quiet ? 4 : 7) : quiet ? 3 : 4;
    const duration = entering ? (impact ? "120ms" : "100ms") : "180ms";
    if (group.style.transitionDuration !== duration) group.style.transitionDuration = duration;
    for (let i = 0; i < heights.length; i++) {
      const height = Math.min(16, Math.max(2, heights[i] + jitter(amplitude)));
      (group.children[i] as SVGRectElement).style.transform = `scaleY(${height / ambient[i]})`;
    }
    timer = setTimeout(tick, 96 + jitter(32));
  }
  function update() {
    clearTimeout(timer);
    if (visible && document.hasFocus()) tick();
  }
  const stop = watchFocus(update);
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.intersectionRatio >= 0.15;
    update();
  }, { threshold: 0.15 });
  observer.observe(group.ownerSVGElement ?? group);
  return () => {
    clearTimeout(timer);
    stop();
    observer.disconnect();
    group.style.transitionDuration = "0ms";
    for (const rect of group.children) (rect as SVGRectElement).style.removeProperty("transform");
  };
}

export function VoiceWaveform({ count, locked, className }: { count: number; locked?: boolean; className: string }) {
  const id = useId();
  const bars = useRef<SVGGElement>(null);
  const last = useRef(count);
  const reduced = useReducedMotion();
  const connected = useLiveVoice(s => s.call?.phase === "connected");
  const [steady, setSteady] = useState(connected);
  useEffect(() => {
    if (!connected) { setSteady(false); return; }
    const timer = setTimeout(() => setSteady(true), 800);
    return () => clearTimeout(timer);
  }, [connected]);
  useLayoutEffect(() => {
    const previous = last.current;
    last.current = count;
    if (bars.current && !steady && !reduced) return animate(bars.current, count, previous);
  }, [count, steady, reduced]);
  if (!count) return null;
  return <svg className={className} width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
    {locked && <defs><mask id={id}>
      <rect width="20" height="20" fill="white" /><rect x="11" width="9" height="10" rx="1" fill="black" />
    </mask></defs>}
    <g className="vc_waveform" ref={bars} mask={locked ? `url(#${id})` : undefined}>
      {ambient.map((height, i) => <rect key={i} x={1 + 4 * i} y={10 - height / 2} width="2" height={height} rx="1" />)}
    </g>
    {locked && <path fillRule="evenodd" d="M13 4V3a2.5 2.5 0 0 1 5 0v1a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm1.5 0h2V3a1 1 0 1 0-2 0v1Z" />}
  </svg>;
}
