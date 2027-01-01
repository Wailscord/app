import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { ClipOverlay } from "./ClipOverlay";
import { ClipTimeline } from "./ClipTimeline";
import { drawClip, outputSize, type ClipEdits, type ClipTrack } from "./editing";

interface Props {
  source: string;
  duration: number;
  edits: ClipEdits;
  images: ReadonlyMap<string, HTMLImageElement>;
  track?: ClipTrack;
  cropping: boolean;
  select(id: string): void;
  change(edits: ClipEdits): void;
  failed(): void;
}

const cropRatios = { "9:16": 9 / 16, "16:9": 16 / 9 };

function CropBox({ crop }: { crop: ClipEdits["crop"] }) {
  const ratio = crop === "original" ? "var(--clip-aspect)" : cropRatios[crop];
  return <div className="clipCropBox" aria-hidden style={{ "--crop": ratio } as CSSProperties} />;
}

function paint(video: HTMLVideoElement, canvas: HTMLCanvasElement, { edits: saved, images, cropping }: Props, ms: number) {
  if (!video.videoWidth || video.readyState < 2) return;
  const edits: ClipEdits = cropping ? { ...saved, crop: "original", tracks: [] } : saved;
  const size = outputSize(video.videoWidth, video.videoHeight, edits.crop);
  if (canvas.width !== size.width || canvas.height !== size.height || !canvas.parentElement?.style.length) {
    canvas.width = size.width;
    canvas.height = size.height;
    canvas.parentElement?.style.setProperty("--clip-aspect", String(size.width / size.height));
  }
  const ctx = canvas.getContext("2d");
  if (ctx) drawClip(ctx, video, video.videoWidth, video.videoHeight, ms, edits, images);
}

function usePlayback(props: Props) {
  const video = useRef<HTMLVideoElement>(null), canvas = useRef<HTMLCanvasElement>(null), backdrop = useRef<HTMLCanvasElement>(null);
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
    player.onloadeddata = () => {
      const back = backdrop.current;
      back?.getContext("2d")?.drawImage(player, 0, 0, back.width, back.height);
      player.currentTime = latest.current.edits.startMs / 1000;
      sync();
    };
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
  return { video, canvas, backdrop, playing, time, seek, toggle };
}

const editable = "input, textarea, [contenteditable], [role=dialog] [role=dialog]";

function useEditorKeys({ select, change, edits, track }: Props, toggle: () => void) {
  const act = useEffectEvent((event: KeyboardEvent) => {
    if (event.target instanceof Element && event.target.closest(editable)) return;
    if (event.key === "Delete" && track) {
      select("");
      change({ ...edits, tracks: edits.tracks.filter((item) => item.id !== track.id) });
    } else if (event.key === " " && !(event.target instanceof Element && event.target.closest("button, [role=button], [role=slider]"))) toggle();
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  useEffect(() => {
    const keyDown = (event: KeyboardEvent) => act(event);
    document.addEventListener("keydown", keyDown);
    return () => document.removeEventListener("keydown", keyDown);
  }, []);
}

export function ClipPreview(props: Props) {
  const { video, canvas, backdrop, playing, time, seek, toggle } = usePlayback(props);
  const { track, edits, images, cropping, select, change } = props;
  useEditorKeys(props, toggle);
  return <>
    <canvas ref={backdrop} className="clipBackdrop" width={352} height={198} aria-hidden />
    <div className="clipStage">
      <video hidden muted playsInline src={props.source} ref={video} preload="auto" disablePictureInPicture disableRemotePlayback onError={props.failed} />
      <div className="clipFrame" onClick={() => { if (track) select(""); else toggle(); }}>
        <canvas ref={canvas} />
        {cropping ? <CropBox crop={edits.crop} /> : edits.tracks.map((item) => time >= item.startMs && time < item.endMs && <ClipOverlay key={item.id} track={item} image={images.get(item.id)}
          selected={item.id === track?.id} select={() => select(item.id)}
          change={(next) => change({ ...edits, tracks: edits.tracks.map((old) => old.id === next.id ? next : old) })} />)}
      </div>
    </div>
    <ClipTimeline {...props} time={time} seek={seek} playing={playing} toggle={toggle} />
  </>;
}
