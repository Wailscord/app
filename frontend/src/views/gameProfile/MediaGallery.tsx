import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Button, Clickable, cx } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { GameRecord } from "@/discord/games";
import { t } from "@/i18n";
import { PauseIcon, PlayIcon, VoiceNormalIcon, VoiceXIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { cdnSize } from "@/utils";
import { MediaViewer, VideoPlayer } from "@/views/chat/accessories/media";
import { ShelfList } from "@/views/discoverGames/shared";
import { gameAssetURL } from "./media";

interface GameMedia { url: string; preview: string | undefined; video: boolean }

function gameMedia(game: GameRecord): GameMedia[] {
  const trailers = (game.trailers ?? []).map(({ application_id, id, width }): GameMedia => {
    const base = `https://cdn.discordapp.com/app-assets/${application_id}/store/${id}`;
    const size = cdnSize(width * (globalThis.devicePixelRatio ?? 1));
    return { url: `${base}.mp4?size=${size}`, preview: proxied(`${base}.webp?size=${size}`), video: true };
  });
  const images = (game.screenshot_urls ?? []).flatMap((value): GameMedia[] => {
    const preview = gameAssetURL(game.id, { type: "url", value }, 1024);
    return preview ? [{ url: value, preview, video: false }] : [];
  });
  return [...trailers, ...images];
}

function GameArt({ src, alt, className }: { src?: string; alt: string; className?: string }) {
  const [portrait, setPortrait] = useState<string>();
  const tall = !!src && portrait === src;
  return <>
    {tall && <img className="gameProfileArtBackdrop" src={src} alt="" draggable={false} />}
    <img className={cx("gameProfileArt", className)} data-portrait={tall || undefined} src={src} alt={alt} draggable={false} decoding="async"
      onLoad={({ currentTarget: image }) => { if (image.naturalHeight > image.naturalWidth) setPortrait(src); }} />
  </>;
}

const haloWidth = 10, haloHeight = 6, haloInterval = 100;

function useHalo(host: RefObject<HTMLElement | null>, canvas: RefObject<HTMLCanvasElement | null>, enabled: boolean) {
  useEffect(() => {
    const video = host.current?.querySelector("video"), context = canvas.current?.getContext("2d");
    if (!enabled || !video || !context) return;
    let request = 0, last = -Infinity;
    const draw = () => { if (video.readyState >= 2) context.drawImage(video, 0, 0, haloWidth, haloHeight); };
    const frame = (now: number) => {
      if (now - last >= haloInterval) { last = now; draw(); }
      request = video.requestVideoFrameCallback(frame);
    };
    request = video.requestVideoFrameCallback(frame);
    video.addEventListener("seeked", draw);
    return () => { video.cancelVideoFrameCallback(request); video.removeEventListener("seeked", draw); };
  }, [host, canvas, enabled]);
}

function useTrailerViewer(host: RefObject<HTMLElement | null>, playing: boolean) {
  const [open, setOpen] = useState(false);
  const wasPlaying = useRef(false);
  const viewerVideo = () => document.querySelector(".chatMediaViewer")?.querySelector("video");
  useEffect(() => {
    const inline = host.current?.querySelector("video"), viewer = viewerVideo();
    if (!open || !inline || !viewer) return;
    viewer.currentTime = inline.currentTime;
    viewer.muted = inline.muted;
    if (!wasPlaying.current) viewer.pause();
  }, [host, open]);
  function show() {
    wasPlaying.current = playing;
    setOpen(true);
  }
  function close() {
    const inline = host.current?.querySelector("video"), viewer = viewerVideo();
    if (inline && viewer) {
      inline.currentTime = viewer.currentTime;
      inline.muted = viewer.muted;
      if (!viewer.paused) void inline.play().catch(() => undefined);
      viewer.pause();
    }
    setOpen(false);
  }
  return { open, show, close };
}

function Trailer({ media, label, obscured, onPlaying, onOpen }: {
  media: GameMedia; label: string; obscured: boolean; onPlaying: (playing: boolean) => void; onOpen: () => void;
}) {
  const [autoPlay] = useState(!obscured);
  const reduced = useReducedMotion();
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [muted, setMuted] = useState(!reduced);
  useHalo(host, canvas, !reduced);
  useEffect(() => {
    const video = host.current?.querySelector("video");
    if (!video) return;
    const report = () => onPlaying(!video.paused);
    video.addEventListener("play", report);
    video.addEventListener("pause", report);
    if (!reduced) {
      video.muted = true;
      if (autoPlay) void video.play().catch(() => undefined);
    }
    const volume = () => setMuted(video.muted);
    video.addEventListener("volumechange", volume);
    return () => {
      video.removeEventListener("play", report);
      video.removeEventListener("pause", report);
      video.removeEventListener("volumechange", volume);
      onPlaying(false);
    };
  }, [reduced, autoPlay, onPlaying]);
  function toggleMuted() {
    const video = host.current?.querySelector("video");
    if (video) video.muted = !muted;
  }
  return <div className="gameProfileTrailer" ref={host}>
    {!reduced && <canvas ref={canvas} width={haloWidth} height={haloHeight} aria-hidden />}
    <div className="gameProfileTrailerFrame">
      <VideoPlayer src={media.url} poster={media.preview} label={label} onOpen={onOpen} />
      <Button className="gameProfileTrailerSound" variant="overlay-secondary" size="small" icon={muted ? VoiceXIcon : VoiceNormalIcon}
        aria-label={t(muted ? "l3z++I" : "w4m945")} onClick={toggleMuted} />
    </div>
  </div>;
}

function Screenshot({ url, previous, label, onOpen, onShown }: { url?: string; previous?: string; label: string; onOpen: () => void; onShown: () => void }) {
  return <div className="gameProfileScreenshot">
    {previous && <div key={previous} className="gameProfileScreenshotFrame gameProfileScreenshotPrevious" onAnimationEnd={onShown}>
      <GameArt src={previous} alt="" />
    </div>}
    <Clickable className="gameProfileScreenshotFrame" onClick={onOpen}>
      <GameArt key={url} src={url} alt={label} className="gameProfileScreenshotCurrent" />
    </Clickable>
  </div>;
}

export function MediaGallery({ game }: { game: GameRecord }) {
  const media = useMemo(() => gameMedia(game), [game]);
  const reduced = useReducedMotion();
  const [selected, setSelected] = useState(0);
  const [previous, setPrevious] = useState<string>();
  const [playing, setPlaying] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const viewer = useTrailerViewer(host, playing);
  const current = media[selected];
  if (!current) return null;
  const label = t("COYYrn", { game: game.name });
  function select(index: number) {
    if (index === selected) return;
    const next = media[index];
    setPrevious(!reduced && !current.video && !next.video && current.url !== next.url ? current.preview : undefined);
    setSelected(index);
  }
  return <div className="gameProfileMedia" ref={host}>
    {current.video
      ? <Trailer key={current.url} media={current} label={label} obscured={viewer.open} onPlaying={setPlaying} onOpen={viewer.show} />
      : <Screenshot url={current.preview} previous={previous} label={label} onOpen={viewer.show} onShown={() => setPrevious(undefined)} />}
    <ShelfList>{media.map((item, index) => <button key={`${index}-${item.url}`} type="button" className="gameProfileThumbnail wc-focus-ring"
      aria-label={label} aria-pressed={index === selected} onClick={() => select(index)}>
      <span><GameArt src={item.preview} alt="" /></span>
      {item.video && <span className="gameProfileThumbnailPlay">{index === selected && playing ? <PauseIcon size="sm" /> : <PlayIcon size="sm" />}</span>}
    </button>)}</ShelfList>
    {viewer.open && <MediaViewer hideMediaOptions item={{ url: current.url, filename: game.name, videoSrc: current.video ? current.url : null }} onClose={viewer.close}
      gallery={{ index: selected, previews: media.map((item) => item.preview), onSelect: select }} />}
  </div>;
}
