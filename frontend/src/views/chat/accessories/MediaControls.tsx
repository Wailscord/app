import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { t } from "@/i18n";
import { PauseIcon, PlayIcon, RetryIcon } from "@/icons";
import { trackDrag } from "@/views/audio/trackDrag";
import { VolumeControl } from "@/views/audio/VolumeControl";
import { mediaTime } from "./mediaTime";
import type { Playback, useMediaVolume } from "./usePlayback";
import "./mediaControls.css";

const BUFFER_DELAY = 400;

function useBuffers({ ref, duration }: Playback) {
  const [buffers, setBuffers] = useState<{ start: number; size: number }[]>([]);
  useEffect(() => {
    const media = ref.current;
    if (!media || !duration) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function read() {
      timer = undefined;
      if (!media) return;
      const ranges = Array.from({ length: media.buffered.length }, (_, i) => ({ start: media.buffered.start(i), end: media.buffered.end(i) }));
      setBuffers(ranges.filter(({ start, end }) => end - start >= 1).map(({ start, end }) => ({ start: start / duration, size: (end - start) / duration })));
    }
    function schedule() {
      clearTimeout(timer);
      timer = setTimeout(read, BUFFER_DELAY);
    }
    read();
    media.addEventListener("progress", schedule);
    return () => { clearTimeout(timer); media.removeEventListener("progress", schedule); };
  }, [ref, duration]);
  return buffers;
}

const percent = (ratio: number) => `${100 * Math.min(1, Math.max(0, ratio))}%`;

function SeekBar({ player }: { player: Playback }) {
  const { ref, playing, elapsed, duration, seek, scrub } = player;
  const track = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState(0);
  const [dragging, setDragging] = useState(false);
  const buffers = useBuffers(player);
  useLayoutEffect(() => {
    track.current?.style.setProperty("--progress", percent(duration ? elapsed / duration : 0));
  }, [elapsed, duration]);
  useEffect(() => {
    if (!playing || !duration) return;
    let frame = 0;
    function draw() {
      if (ref.current) track.current?.style.setProperty("--progress", percent(ref.current.currentTime / duration));
      frame = requestAnimationFrame(draw);
    }
    draw();
    return () => cancelAnimationFrame(frame);
  }, [ref, playing, duration]);
  return <div className="mediaBar" data-dragging={dragging} onPointerMove={({ clientX }) => {
    const box = track.current?.getBoundingClientRect();
    if (box?.width) setHover(Math.min(1, Math.max(0, (clientX - box.left) / box.width)));
  }}>
    <div ref={track} className="mediaBarTrack" style={{ "--hover": percent(hover) } as CSSProperties}>
      {buffers.map(({ start, size }) => <div key={start} className="mediaBarBuffer" style={{ left: percent(start), width: percent(size) }} />)}
      <div className="mediaBarPreview" />
      <div className="mediaBarProgress"><span className="mediaBarGrabber" /></div>
      {duration > 0 && <div className="mediaBarBubble" aria-hidden>{mediaTime(dragging ? elapsed : hover * duration)}</div>}
    </div>
    <input type="range" aria-label={t("z2lxfe")} aria-valuetext={`${mediaTime(elapsed)} / ${mediaTime(duration)}`} min={0} max={duration || 1} step={0.01} value={elapsed}
      disabled={!duration} onChange={(event) => seek(event.currentTarget.valueAsNumber)} onPointerDown={(event) => {
        if (event.button) return;
        setDragging(true);
        scrub(true);
        trackDrag(event.currentTarget, () => { setDragging(false); scrub(false); });
      }} />
  </div>;
}

export function MediaVolume({ volume }: { volume: ReturnType<typeof useMediaVolume> }) {
  return <VolumeControl {...volume} max={100} label={t("xPHVBs")} className="mediaVolume" buttonClassName="mediaButton" />;
}

interface ControlsProps {
  player: Playback;
  volume: ReturnType<typeof useMediaVolume>;
  className: string;
  children?: ReactNode;
}

export function MediaControls({ player, volume, className, children }: ControlsProps) {
  const { playing, ended, elapsed, duration, toggle } = player;
  const total = duration ? mediaTime(duration) : "-:--";
  const Icon = playing ? PauseIcon : ended ? RetryIcon : PlayIcon;
  return <div className={className} onClick={(event) => event.stopPropagation()}>
    <button type="button" className="mediaButton wc-focus-ring" onClick={() => void toggle()} aria-label={t(playing ? "ZcgDJX" : ended ? "hsvh0i" : "RscU7I")}><Icon size="md" /></button>
    <span className="durationTimeDisplay">{(duration ? mediaTime(elapsed) : total).padStart(total.length, "0")}<span>/</span>{total}</span>
    <SeekBar player={player} />
    <MediaVolume volume={volume} />
    {children}
  </div>;
}
