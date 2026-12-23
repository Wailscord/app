import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { Button } from "@/components/common";
import { t } from "@/i18n";
import { ImageIcon, PauseIcon, PlayIcon, TextIcon } from "@/icons";
import { mediaTime } from "@/views/chat/accessories/media";
import { drawClip, outputSize, type ClipEdits, type ClipTrack } from "./editing";

interface Props {
  source: string;
  duration: number;
  edits: ClipEdits;
  images: ReadonlyMap<string, HTMLImageElement>;
  track?: ClipTrack;
  select(id: string): void;
  change(edits: ClipEdits): void;
  failed(): void;
}

const clock = (ms: number) => `${mediaTime(ms / 1000)}.${String(Math.floor(ms % 1000 / 10)).padStart(2, "0")}`;

function Filmstrip({ source, duration }: Pick<Props, "source" | "duration">) {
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

function Timeline({ source, duration, edits, track, select, change, seek, time }: Props & { seek(ms: number): void; time: number }) {
  const min = Math.min(100, duration);
  const start = edits.startMs / duration * 100, end = edits.endMs / duration * 100;
  return <div className="clipTimeline thinScroller" dir="ltr">
    <div className="clipFilm">
      <Filmstrip source={source} duration={duration} />
      <div className="clipRegion" style={{ left: `${start}%`, right: `${100 - end}%` }} />
      <div className="clipCursor" style={{ left: `${time / duration * 100}%` }} />
      <input type="range" aria-label={t("OgfUio")} aria-valuetext={clock(time)} min={0} max={duration} step={1} value={time}
        onChange={event => seek(event.target.valueAsNumber)} />
      <input className="clipEdge" type="range" aria-label={t("+BTvw8")} aria-valuetext={clock(edits.startMs)} min={0} max={duration} step={1}
        value={edits.startMs} onChange={event => {
          const startMs = Math.min(event.target.valueAsNumber, edits.endMs - min);
          change({ ...edits, startMs });
          seek(startMs);
        }} />
      <input className="clipEdge" type="range" aria-label={t("bBgBYo")} aria-valuetext={clock(edits.endMs)} min={0} max={duration} step={1}
        value={edits.endMs} onChange={event => {
          const endMs = Math.max(event.target.valueAsNumber, edits.startMs + min);
          change({ ...edits, endMs });
          seek(endMs - 1);
        }} />
    </div>
    <div className="clipTicks body-xs/medium"><span>{clock(edits.startMs)}</span><span>{clock(edits.endMs)}</span></div>
    {edits.tracks.map(item => <button key={item.id} type="button" className="clipTimelineItem body-xs/semibold"
      aria-pressed={track?.id === item.id} style={{ marginLeft: `${item.startMs / duration * 100}%`, width: `${(item.endMs - item.startMs) / duration * 100}%` }}
      onClick={() => { select(item.id); seek(item.startMs); }}>
      {item.type === "text" ? <TextIcon size="xs" /> : <ImageIcon size="xs" />}
      <span>{item.type === "text" ? t("EDmwVf", { text: item.text }) : t("lZuIri", { fileName: item.fileName ?? t("heHHUW") })}</span>
    </button>)}
  </div>;
}

function paint(video: HTMLVideoElement, canvas: HTMLCanvasElement, { edits, images }: Props, ms: number) {
  if (!video.videoWidth || video.readyState < 2) return;
  const size = outputSize(video.videoWidth, video.videoHeight, edits.crop);
  if (canvas.width !== size.width || canvas.height !== size.height || !canvas.style.length) {
    canvas.width = size.width;
    canvas.height = size.height;
    canvas.style.setProperty("--clip-aspect", String(size.width / size.height));
  }
  const ctx = canvas.getContext("2d");
  if (ctx) drawClip(ctx, video, video.videoWidth, video.videoHeight, ms, edits, images);
}

function usePlayback(props: Props) {
  const video = useRef<HTMLVideoElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [time, setTime] = useState(props.edits.startMs);
  const [playing, play] = useState(false);
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
    if (video.current?.paused && canvas.current) paint(video.current, canvas.current, props, video.current.currentTime * 1000);
  }, [props]);
  useEffect(() => {
    const player = video.current, target = canvas.current;
    if (!player || !target) return;
    let frame = 0;
    function sync() {
      if (!player || !target) return;
      const ms = player.currentTime * 1000;
      if (!player.paused && ms >= latest.current.edits.endMs) {
        player.pause();
        player.currentTime = latest.current.edits.startMs / 1000;
        return;
      }
      paint(player, target, latest.current, ms);
      setTime(Math.round(ms));
    }
    const tick = () => { sync(); if (!player.paused) frame = requestAnimationFrame(tick); };
    player.onloadeddata = () => { player.currentTime = latest.current.edits.startMs / 1000; sync(); };
    player.onseeked = sync;
    player.onplay = () => { play(true); frame = requestAnimationFrame(tick); };
    player.onpause = () => { play(false); cancelAnimationFrame(frame); sync(); };
    return () => {
      cancelAnimationFrame(frame);
      player.onplay = player.onpause = player.onloadeddata = player.onseeked = null;
      player.pause();
    };
  }, []);
  function seek(ms: number) {
    if (!video.current) return;
    video.current.pause();
    video.current.currentTime = ms / 1000;
    setTime(ms);
  }
  function toggle() {
    const player = video.current;
    if (!player) return;
    if (!player.paused) return player.pause();
    if (time < props.edits.startMs || time >= props.edits.endMs - 1) seek(props.edits.startMs);
    void player.play().catch(error => { if (error.name !== "AbortError") props.failed(); });
  }
  return { video, canvas, playing, time, seek, toggle };
}

export function ClipPreview(props: Props) {
  const { video, canvas, playing, time, seek, toggle } = usePlayback(props);
  const { track, edits, change } = props;
  function move(event: PointerEvent<HTMLCanvasElement>) {
    if (!track || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (event.clientX - box.left) / box.width));
    const y = Math.max(0, Math.min(1, (event.clientY - box.top) / box.height));
    change({ ...edits, tracks: edits.tracks.map(item => item === track ? { ...item, x, y } : item) });
  }
  return <div className="clipPreview">
    <div className="clipStage">
      <video hidden muted playsInline src={props.source} ref={video} preload="auto" disablePictureInPicture disableRemotePlayback onError={props.failed} />
      <canvas ref={canvas} data-move={!!track} onPointerDown={event => {
        if (!track || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        seek(time >= track.startMs && time < track.endMs ? time : track.startMs);
        move(event);
      }} onPointerMove={move} onClick={() => { if (!track) toggle(); }} />
    </div>
    <div className="clipPlayback">
      <Button size="small" variant="icon-only" icon={playing ? PauseIcon : PlayIcon} aria-label={t(playing ? "ZcgDJX" : "RscU7I")} onClick={toggle} />
      <span className="body-sm/medium" dir="ltr">{clock(time)} / {clock(props.duration)}</span>
      <span className="body-sm/semibold">{t("OgfUio")} {clock(edits.endMs - edits.startMs)}</span>
    </div>
    <Timeline {...props} time={time} seek={seek} />
  </div>;
}
