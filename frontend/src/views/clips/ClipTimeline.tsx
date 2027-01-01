import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { Button, Text } from "@/components/common";
import { t } from "@/i18n";
import { PauseIcon, PlayIcon, SkipBackwardIcon, SkipForwardIcon } from "@/icons";
import { mediaTime } from "@/views/chat/accessories/mediaTime";
import type { ClipEdits, ClipTrack } from "./editing";

const SKIP = 10_000, TRACK_MIN = 1000, EDGE_MIN = 100;
const trackColors = { text: "#d53fae", image: "#3f7fd5" };

const clamp = (value: number, min: number, max: number) => Math.round(Math.min(max, Math.max(min, value)));

export function clock(ms: number) {
  const time = mediaTime(ms / 1000);
  return `${time.length < 5 ? `0${time}` : time}.${String(Math.floor(ms % 1000 / 10)).padStart(2, "0")}`;
}

interface TimelineProps {
  source: string;
  duration: number;
  edits: ClipEdits;
  track?: ClipTrack;
  time: number;
  playing: boolean;
  toggle(): void;
  seek(ms: number): void;
  select(id: string): void;
  change(edits: ClipEdits): void;
}

function Filmstrip({ source, duration }: Pick<TimelineProps, "source" | "duration">) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const video = document.createElement("video");
    video.muted = video.playsInline = true;
    let index = 0;
    function release() {
      video.onseeked = video.onloadeddata = null;
      video.removeAttribute("src");
      video.load();
    }
    function next() {
      if (index >= 10) return release();
      video.currentTime = (index + 0.5) * duration / 10000;
    }
    video.onloadeddata = next;
    video.onseeked = () => {
      ctx.drawImage(video, 96 * index++, 0, 96, 54);
      next();
    };
    video.src = source;
    return release;
  }, [source, duration]);
  return <canvas aria-hidden ref={canvas} width={960} height={54} />;
}

const intervals = [1, 2, 5, 10, 15, 20, 30];

function Ruler({ duration }: { duration: number }) {
  const seconds = duration / 1000;
  const step = intervals.find((value) => seconds / 6 <= value) ?? 10 * Math.round(seconds / 60);
  const ticks = Array.from({ length: Math.floor(seconds / (step / 5)) + 1 }, (_, i) => i);
  return <div className="clipRuler" aria-hidden>{ticks.map((i) => <div key={i} data-major={i % 5 === 0} style={{ left: `${i * step / 5 / seconds * 100}%` }}>
    {i % 5 === 0 && <Text variant="footnote/normal" color="text-muted">{i * step / 5}s</Text>}
  </div>)}</div>;
}

interface DragProps { duration: number; value: number; set(ms: number): void; begin?(): void }

let origin: { x: number; value: number } | undefined;

function dragProps({ duration, value, set, begin }: DragProps) {
  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (event.button !== 0) return;
      event.stopPropagation();
      begin?.();
      event.currentTarget.setPointerCapture(event.pointerId);
      origin = { x: event.clientX, value };
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const lane = event.currentTarget.closest("[data-lane]");
      if (!lane || !origin || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
      event.stopPropagation();
      set(origin.value + (event.clientX - origin.x) * duration / lane.getBoundingClientRect().width);
    },
    onLostPointerCapture() { origin = undefined; },
    onKeyDown(event: KeyboardEvent<HTMLElement>) {
      const side = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
      if (!side) return;
      event.preventDefault();
      event.stopPropagation();
      set(value + side * (event.shiftKey ? 1000 : 100));
    },
  };
}

function Edge({ side, label, min, max, ...drag }: DragProps & { side: "start" | "end"; label: string; min: number; max: number }) {
  const { value } = drag;
  return <button type="button" className="clipEdge wc-focus-ring" data-side={side} role="slider" aria-label={label} aria-valuemin={min} aria-valuemax={max}
    aria-valuenow={value} aria-valuetext={clock(value)} {...dragProps(drag)}><span /></button>;
}

function TrackLane({ item, duration, selected, select, change }: {
  item: ClipTrack; duration: number; selected: boolean; select(): void; change(track: ClipTrack): void;
}) {
  const label = t(item.type === "text" ? "WvkbtB" : "heHHUW"), { startMs, endMs } = item;
  const least = Math.min(TRACK_MIN, duration), length = endMs - startMs;
  const place = (ms: number) => `${ms / duration * 100}%`;
  return <div className="clipLane" data-lane>
    <div className="clipTrack wc-focus-ring" role="button" tabIndex={0} aria-label={label} data-selected={selected} onClick={select}
      style={{ left: place(startMs), width: place(length), backgroundColor: trackColors[item.type] }}
      {...dragProps({ duration, value: startMs, begin: select, set: (ms) => {
        const next = clamp(ms, 0, duration - length);
        change({ ...item, startMs: next, endMs: next + length });
      } })}>
      <div><Text variant="body-sm/medium" color="none" lineClamp={1}>{item.type === "text" ? item.text : item.fileName ?? label}</Text></div>
    </div>
    <div className="clipTrackEdge" style={{ left: place(startMs) }}>
      <Edge side="start" label={`${label}: ${t("+BTvw8")}`} value={startMs} min={0} max={endMs - least}
        duration={duration} begin={select} set={(ms) => change({ ...item, startMs: clamp(ms, 0, endMs - least) })} /></div>
    <div className="clipTrackEdge" style={{ left: place(endMs) }}>
      <Edge side="end" label={`${label}: ${t("bBgBYo")}`} value={endMs} min={startMs + least} max={duration}
        duration={duration} begin={select} set={(ms) => change({ ...item, endMs: clamp(ms, startMs + least, duration) })} /></div>
  </div>;
}

export function ClipTimeline(props: TimelineProps) {
  const { duration, edits, track, time, playing, toggle, seek, select, change } = props;
  const { startMs, endMs } = edits, least = Math.min(EDGE_MIN, duration);
  function scrub(event: PointerEvent<HTMLElement>) {
    const lane = event.currentTarget.getBoundingClientRect();
    seek(clamp((event.clientX - lane.left) / lane.width * duration, startMs, endMs));
  }
  const trim = (next: Pick<ClipEdits, "startMs" | "endMs">, at: number) => { change({ ...edits, ...next }); seek(at); };
  return <div className="clipTimeline" style={{ "--clip-time": `${time / duration * 100}%` } as CSSProperties}>
    <header>
      <Text variant="body-xs/medium" color="text-muted" tabularNumbers dir="ltr"><span>{clock(Math.max(0, time - startMs))}</span> / {clock(endMs - startMs)}</Text>
      <Button size="small" variant="icon-only" icon={SkipBackwardIcon} aria-label={t("dRVF+Z")} onClick={() => seek(Math.max(startMs, time - SKIP))} />
      <Button size="small" variant="icon-only" icon={playing ? PauseIcon : PlayIcon} aria-label={t(playing ? "ZcgDJX" : "RscU7I")} onClick={toggle} />
      <Button size="small" variant="icon-only" icon={SkipForwardIcon} aria-label={t("yV2FLL")} onClick={() => seek(Math.min(endMs, time + SKIP))} />
    </header>
    <div className="clipTracks" dir="ltr">
      <Ruler duration={duration} />
      <div className="clipLanes">
        <div className="clipPlayhead" aria-hidden />
        <div className="clipFilm" data-lane role="slider" tabIndex={0} aria-label={t("OgfUio")} aria-valuemin={startMs} aria-valuemax={endMs} aria-valuenow={time} aria-valuetext={clock(time)}
          onPointerDown={(event) => { if (event.button === 0) { event.currentTarget.setPointerCapture(event.pointerId); scrub(event); } }}
          onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) scrub(event); }}
          onKeyDown={(event) => {
            const side = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
            if (!side) return;
            event.preventDefault();
            seek(clamp(time + side * duration / (event.shiftKey ? 300 : 30), startMs, endMs));
          }}>
          <Filmstrip source={props.source} duration={duration} />
          <div className="clipCut" style={{ left: 0, width: `${startMs / duration * 100}%` }} /><div className="clipCut" style={{ right: 0, width: `${100 - endMs / duration * 100}%` }} />
          <div className="clipRegion" style={{ left: `${startMs / duration * 100}%`, right: `${100 - endMs / duration * 100}%` }}>
            <Edge side="start" label={t("+BTvw8")} value={startMs} min={0} max={endMs - least} duration={duration} set={(ms) => {
              const next = clamp(ms, 0, endMs - least);
              trim({ startMs: next, endMs }, next);
            }} />
            <Edge side="end" label={t("bBgBYo")} value={endMs} min={startMs + least} max={duration} duration={duration} set={(ms) => {
              const next = clamp(ms, startMs + least, duration);
              trim({ startMs, endMs: next }, next - 1);
            }} />
          </div>
        </div>
        {edits.tracks.map((item) => <TrackLane key={item.id} item={item} duration={duration} selected={item.id === track?.id} select={() => select(item.id)}
          change={(next) => change({ ...edits, tracks: edits.tracks.map((old) => old.id === next.id ? next : old) })} />)}
      </div>
    </div>
  </div>;
}
