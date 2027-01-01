import { useCallback, useContext, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref, type RefObject } from "react";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { cx, Modal, Tooltip } from "@/components/common";
import { ArrowAngleRightUpIcon, ArrowLargeLeftIcon, ArrowLargeRightIcon, FullscreenEnterIcon, FullscreenExitIcon, MagnifyingGlassMinusIcon, MagnifyingGlassPlusIcon, MaximizeIcon, MoreHorizontalIcon, PauseIcon, PlayIcon, WindowLaunchIcon } from "@/icons";
import { Slot } from "@/extensions/Slot";
import { analyserOf } from "./audioAnalysis";
import { AttachmentMessage, Download, openViewerMenu, useAttachment } from "./AttachmentActions";
import { renderSpoilers, useChannel, useUserSetting } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { canForward } from "../message/forwarding";
import { openForwardMessage } from "../message/ForwardMessage";
import { galleryKey, galleryThumbnail, galleryVideo, galleryWarning, mediaFilename, mediaForward, visibleGallery, type GalleryMedia } from "./gallery";
import { MediaControls, MediaVolume } from "./MediaControls";
import { mediaTime } from "./mediaTime";
import { PlaybackSpeed } from "./PlaybackSpeed";
import { playbackKeys, useMediaVolume, usePlayback } from "./usePlayback";
import { VoiceSeek } from "./VoiceSeek";
import { cycleVoiceRate, useVoiceRate, voiceHistory } from "./voicePlayback";
import { AttachmentFlags, hasFlag } from "../constants";
import { ClipHeader } from "./ClipHeader";
import { useViewerGestures } from "./useViewerGestures";
import { ViewerImage } from "./ViewerImage";
import { t } from "@/i18n";
import { contentLink } from "@/markdown/links";
import { proxied } from "@/platform/native";
import { formatFileSize } from "@/utils";
import { assetURL } from "@/utils/cdn";
import type { Attachment } from "@/discord/types";
import "./media.css";

const EMPTY_REVEALS = new Set<string>();

export function useMediaGallery(items: readonly GalleryMedia[]) {
  const showSpoilers = useUserSetting(renderSpoilers) === "ALWAYS";
  const [revealed, setRevealed] = useState(EMPTY_REVEALS);
  const [selected, setSelected] = useState<string | null>(null);
  const gallery = selected == null ? null : visibleGallery(items, selected, showSpoilers, revealed);

  function tile(index: number) {
    const item = items[index];
    const warning = galleryWarning(item, index, showSpoilers, revealed);
    const key = galleryKey(item, index);
    const sensitive = !warning && galleryWarning(item, index, showSpoilers, EMPTY_REVEALS) === "explicit";
    return {
      warning,
      hide: sensitive ? () => setRevealed((previous) => new Set([...previous].filter((entry) => entry !== key))) : undefined,
      activate: () => {
        if (warning) setRevealed((previous) => new Set(previous).add(key));
        else setSelected(key);
      },
    } as const;
  }

  return {
    tile,
    viewer: gallery && <MediaViewer item={gallery.visible[gallery.index].item} onClose={() => setSelected(null)}
      gallery={gallery.visible.length > 1 ? {
        index: gallery.index,
        previews: gallery.visible.map(({ item }) => proxied(galleryThumbnail(item))),
        onSelect: (index) => setSelected(gallery.visible[index].key),
      } : undefined} />,
  };
}

interface ViewerGallery {
  index: number;
  previews: readonly (string | undefined)[];
  onSelect(index: number): void;
  autoAdvance?: boolean;
}

interface ViewerProps {
  item: GalleryMedia;
  hideMediaOptions?: boolean;
  gallery?: ViewerGallery;
  onClose(): void;
}

function ViewerThumbnails({ index, previews, onSelect }: ViewerGallery) {
  const active = useRef<HTMLButtonElement>(null);
  const reduced = useReducedMotion();
  useLayoutEffect(() => {
    active.current?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: reduced ? "instant" : "smooth" });
  }, [index, reduced]);
  return <div className="mediaViewerThumbnails" onContextMenu={(event) => event.preventDefault()}>
    {previews.map((src, i) => <button key={i} className="wc-focus-ring" ref={i === index ? active : undefined}
      aria-current={i === index} aria-label={t(i === index ? "qv/U5V" : "zviMAG", { pageNumber: i + 1, totalPages: previews.length })}
      onClick={() => onSelect(i)}>
      {src ? <img src={src} alt="" loading="lazy" draggable={false} /> : <PlayIcon size="sm" aria-hidden />}
    </button>)}
  </div>;
}

function advance(gallery: ViewerGallery, step: number) {
  const count = gallery.previews.length;
  gallery.onSelect((gallery.index + step + count) % count);
}

const touchscreen = globalThis.matchMedia?.("(any-pointer: coarse)").matches ?? false;

interface ViewerSlot { index: number; side: "current" | "previous" | "next" | "either" }

function viewerSlots(gallery?: ViewerGallery): ViewerSlot[] {
  const current: ViewerSlot = { index: gallery?.index ?? 0, side: "current" };
  const count = gallery?.previews.length ?? 1;
  if (!touchscreen || count < 2) return [current];
  const next = (current.index + 1) % count;
  if (count === 2) return [current, { index: next, side: "either" }];
  return [{ index: (current.index - 1 + count) % count, side: "previous" }, current, { index: next, side: "next" }];
}

function ForwardMedia({ item, onClose }: ViewerProps) {
  const scope = useContext(AttachmentMessage);
  const channel = useChannel(scope?.message.channel_id);
  const allowed = useAccess(() => !!scope?.open && canForward(scope.message));
  if (!scope || !channel || !allowed) return null;
  const only = mediaForward(scope.message, item);
  if (!only) return null;
  return <Tooltip text={t("I3ltXO")} position="bottom">
    <button aria-label={t("I3ltXO")} onClick={() => {
      onClose();
      openForwardMessage(scope.message, channel, only);
    }}><ArrowAngleRightUpIcon size="sm" /></button>
  </Tooltip>;
}

function useViewerKeys(content: RefObject<HTMLElement | null>, toggle: RefObject<(() => Promise<void>) | null>, gallery?: ViewerGallery) {
  useEffect(() => {
    const dialog = content.current?.closest<HTMLElement>(".chatMediaViewer");
    if (!dialog) return;
    const keydown = (event: KeyboardEvent) => {
      const target = event.target;
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        !(target instanceof Element) || target.closest("[role=dialog]") !== dialog ||
        target.closest("input, textarea, select, [contenteditable=true], [role=textbox], [role=slider]")) return;
      if (event.key === " ") {
        if (document.documentElement.classList.contains("keyboard-mode") &&
          target.closest("button, a[href], summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=switch], [role=radio], [role=option]")) return;
        if (toggle.current) {
          event.preventDefault();
          if (!event.repeat) void toggle.current();
          return;
        }
      } else if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      if (!gallery) return;
      event.preventDefault();
      if (content.current?.contains(target)) dialog.focus({ preventScroll: true });
      advance(gallery, event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1);
    };
    dialog.addEventListener("keydown", keydown);
    return () => dialog.removeEventListener("keydown", keydown);
  }, [content, toggle, gallery]);
}

export function MediaViewer({ item, onClose, gallery, hideMediaOptions }: ViewerProps) {
  const inMessage = useContext(AttachmentMessage) != null;
  const content = useRef<HTMLDivElement>(null);
  const toggle = useRef<() => Promise<void>>(null);
  useViewerKeys(content, toggle, gallery);
  const filename = mediaFilename(item);
  const attachment = useAttachment(hideMediaOptions ? undefined : item);
  const { target } = attachment;
  const hidden = hideMediaOptions || attachment.hidden;
  const video = galleryVideo(item, filename);
  const source = proxied(item.proxy_url ?? item.url);
  const [failed, setFailed] = useState<string>();
  const zoomable = !video && failed !== source;
  const { zoomed, toggleZoom } = useViewerGestures(content, `${gallery?.index ?? 0}:${video ?? source}`, {
    close: onClose, step: gallery && ((direction) => advance(gallery, direction)),
  });
  const label = filename || t(video ? "UPvOia" : "Z0i3Gp");
  const description = item.description?.trim();
  function toolbar() {
    const title = t(zoomed ? "vOFof8" : "Kt4gZ6");
    const Icon = zoomed ? MagnifyingGlassMinusIcon : MagnifyingGlassPlusIcon;
    return <div className="mediaViewerBar">
      <div className="mediaViewerCaption" aria-live="polite" aria-atomic="true">
        <span>{gallery && `${gallery.index + 1} / ${gallery.previews.length}  `}{label}</span>
        {description && <div className="mediaViewerDescription">{description}</div>}
      </div>
      {(zoomable || !hidden) && <div className="mediaViewerActions">
        {zoomable && <Tooltip text={title} position="bottom">
          <button aria-label={title} onClick={() => toggleZoom()}><Icon size="sm" /></button>
        </Tooltip>}
        {!hidden && <>
          <ForwardMedia item={item} onClose={onClose} />
          <Download item={item} target={target} viewer={video ? "video" : "image"} />
          <Tooltip text={t("q5jLJB")} position="bottom"><a {...contentLink(item.url)} aria-label={t("q5jLJB")}><WindowLaunchIcon size="sm" /></a></Tooltip>
          {target && <Tooltip text={t("x8Nn4M")} position="bottom"><button aria-label={t("x8Nn4M")} aria-haspopup="menu" onClick={(event) => openViewerMenu(event, target)}><MoreHorizontalIcon size="sm" /></button></Tooltip>}
        </>}
      </div>}
    </div>;
  }
  function slot({ index, side }: ViewerSlot) {
    const active = side === "current";
    if (active && video) return <VideoPlayer key={video} ref={toggle} src={video} label={description || label} autoPlay speed={inMessage}
      onEnded={gallery?.autoAdvance ? () => advance(gallery, 1) : undefined}
      clip={!item.videoSrc && item.id && item.filename && hasFlag(item.flags, AttachmentFlags.IS_CLIP) ? item : undefined} />;
    const src = active ? source : gallery?.previews[index];
    return src && <ViewerImage src={src} alt={active ? description || label : ""} zoomed={active && zoomed} failed={failed === src}
      onError={() => setFailed(src)} onToggle={toggleZoom} />;
  }
  return <Modal onClose={onClose} className="chatMediaViewer" size="dynamic" aria-label={t("AMTX3j")}>
    <div className="mediaViewerFrame" ref={content} onContextMenu={(event) => {
      event.stopPropagation();
      if (target) openViewerMenu(event, target);
      else if (hidden) event.preventDefault();
    }}>
      {toolbar()}
      <div className={zoomed ? "mediaViewerCanvas zoomed" : "mediaViewerCanvas"}>
        {viewerSlots(gallery).map((entry) => <div key={entry.index} className="mediaViewerSlot" data-side={entry.side} inert={entry.side !== "current"}>{slot(entry)}</div>)}
      </div>
    </div>
    {gallery && <>
      <button className="mediaViewerPrevious" onClick={() => advance(gallery, -1)} aria-label={t("vgfxaA")}><ArrowLargeLeftIcon /></button>
      <button className="mediaViewerNext" onClick={() => advance(gallery, 1)} aria-label={t("XiOHRX")}><ArrowLargeRightIcon /></button>
      <ViewerThumbnails {...gallery} />
    </>}
  </Modal>;
}

export function ExpandVideo({ onOpen }: { onOpen(): void }) {
  return <Tooltip text={t("dcl9MQ")}><button className="videoOpenViewer" aria-label={t("dcl9MQ")} aria-haspopup="dialog" onClick={onOpen}><MaximizeIcon size="sm" /></button></Tooltip>;
}

function useIdle(playing: boolean, fullscreen: boolean, busy: boolean) {
  const [idle, setIdle] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const wake = useCallback(() => {
    clearTimeout(timer.current);
    setIdle(false);
    if (playing && !busy) timer.current = setTimeout(() => setIdle(true), fullscreen ? 1000 : 3000);
  }, [playing, fullscreen, busy]);
  useEffect(() => {
    wake();
    return () => clearTimeout(timer.current);
  }, [wake]);
  return { idle: idle && playing, wake, leave: () => { if (playing && !busy) { clearTimeout(timer.current); setIdle(true); } } };
}

function PlayPausePop({ playing }: { playing: boolean }) {
  const [changes, setChanges] = useState(0);
  const last = useRef(playing);
  useEffect(() => {
    if (last.current === playing) return;
    last.current = playing;
    setChanges((count) => count + 1);
  }, [playing]);
  const Icon = playing ? PlayIcon : PauseIcon;
  return changes > 0 && <div key={changes} className="playPausePop" aria-hidden><Icon size="md" /></div>;
}

function useFullscreen(target: RefObject<HTMLElement | null>, report: (error: string) => void) {
  const [active, setActive] = useState(false);
  useEffect(() => {
    const update = () => setActive(!!target.current && document.fullscreenElement === target.current);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, [target]);
  function toggle() {
    const change = active ? document.exitFullscreen() : target.current?.requestFullscreen();
    void change?.catch((reason: unknown) => report(String(reason)));
  }
  return { active, toggle };
}

interface VideoProps {
  ref?: Ref<() => Promise<void>>;
  src: string;
  poster?: string;
  autoPlay?: boolean;
  preload?: "none" | "metadata";
  label?: string;
  clip?: GalleryMedia;
  showParticipants?: boolean;
  speed?: boolean;
  children?: ReactNode;
  onOpen?(): void;
  onEnded?(): void;
}

export function VideoPlayer({ src, poster, autoPlay = false, preload = "metadata", onOpen, label, clip, showParticipants = true, speed = false, children, ref, onEnded }: VideoProps) {
  const player = usePlayback<HTMLVideoElement>(t("u7vKPs"));
  const { ref: video, events, playing, error, toggle } = player;
  const wrapper = useRef<HTMLDivElement>(null);
  const volume = useMediaVolume(video, true);
  const fullscreen = useFullscreen(wrapper, player.setError);
  const [choosing, setChoosing] = useState(false);
  const [rate, setRate] = useState(1);
  const { idle, wake, leave } = useIdle(playing, fullscreen.active, choosing);
  useLayoutEffect(() => { if (video.current) video.current.playbackRate = rate; }, [video, rate]);
  const [started, setStarted] = useState(autoPlay);
  useImperativeHandle(ref, () => toggle);
  const Fullscreen = fullscreen.active ? FullscreenExitIcon : FullscreenEnterIcon;
  return <div ref={wrapper} className={cx("videoWrapper wc-focus-ring", clip && "clipPlayer", clip && playing && "playing")} tabIndex={started ? 0 : undefined}
    data-playing={playing} data-idle={idle} onKeyDown={playbackKeys(player)} onMouseMove={wake} onMouseLeave={leave}>
    <video ref={video} className="video" aria-label={label} src={proxied(src)} poster={proxied(poster)} autoPlay={autoPlay} playsInline preload={preload}
      onClick={() => void toggle()} {...events} onPlay={(event) => { setStarted(true); events.onPlay?.(event); }} onEnded={(event) => { events.onEnded?.(event); onEnded?.(); }} />
    {clip && <ClipHeader clip={clip} showParticipants={showParticipants} />}
    {!started && <button type="button" className="playCover" onClick={() => void toggle()} aria-label={t("RscU7I")}><span><PlayIcon size="md" /></span></button>}
    {onOpen && <ExpandVideo onOpen={() => { video.current?.pause(); onOpen(); }} />}
    {started && <>
      <PlayPausePop playing={playing} />
      <MediaControls player={player} volume={volume} className="videoControls">
        {speed && <PlaybackSpeed rate={rate} fullscreen={fullscreen.active} onChange={setRate} onOpenChange={setChoosing} />}
        <button type="button" className="mediaButton wc-focus-ring" onClick={fullscreen.toggle} aria-label={t("2nM3Pk")}><Fullscreen size="md" /></button>
      </MediaControls>
    </>}
    {children}
    {error && <span className="accessoryError" role="alert">{error}</span>}
  </div>;
}

interface VoiceProps { src?: string; seconds: number; waveform?: string; attachment?: Attachment }

export function VoicePlayback({ src, seconds, waveform, attachment }: VoiceProps) {
  const state = usePlayback<HTMLAudioElement>(t("gRHMh8"), { duration: seconds, rewind: true });
  const volume = useMediaVolume(state.ref);
  const { ref, duration, elapsed, playing, toggle } = state;
  const { onContextMenu } = useAttachment(attachment);
  const reduced = useReducedMotion();
  const review = !attachment;
  const speed = useVoiceRate(rate => review ? 1 : rate);
  const history = useMemo(() => voiceHistory(attachment?.id, seconds), [attachment?.id, seconds]);
  const label = t(playing ? "3XohGn" : "AlHqHT");
  const remaining = mediaTime(Math.ceil(Math.max(0, duration - elapsed)));
  useLayoutEffect(() => {
    const audio = ref.current;
    if (!audio) return;
    if (history?.initial) audio.currentTime = history.initial;
    return () => { audio.pause(); history?.save(audio.currentTime); };
  }, [ref, history]);
  useLayoutEffect(() => {
    if (ref.current) ref.current.defaultPlaybackRate = ref.current.playbackRate = speed;
  }, [ref, speed]);
  useEffect(() => {
    const audio = ref.current;
    if (!playing || !history || !audio) return;
    const interval = setInterval(() => history.save(audio.currentTime), 1000);
    return () => { clearInterval(interval); history.save(audio.currentTime); };
  }, [history, playing, ref]);
  const audio = <audio ref={ref} src={src} preload={review || history?.initial ? "metadata" : "none"} {...state.events} />;
  const play = <button type="button" className={review ? "voiceBarButton" : "controlIcon"} onClick={() => void toggle()} aria-label={label}>
    {playing ? <PauseIcon size={review ? "refresh_sm" : "sm"} /> : <PlayIcon size={review ? "refresh_sm" : "sm"} />}
  </button>;
  const timeline = <VoiceSeek samples={waveform} duration={duration} elapsed={elapsed} fluid={review}
    position={t(elapsed ? "64/7yo" : "OTsUp3", { currentTime: mediaTime(elapsed), duration: mediaTime(Math.ceil(duration)) })}
    pause={() => {
      const audio = ref.current;
      if (!audio || audio.paused) return false;
      audio.pause();
      return true;
    }} resume={() => { if (ref.current?.paused && !ref.current.ended) void toggle(); }}
    seek={seconds => {
      if (!ref.current) return;
      ref.current.currentTime = seconds;
      if (ref.current.paused) history?.save(seconds);
    }} />;
  const error = state.error && <div className="accessoryError" role="alert">{state.error}</div>;
  const time = <span className="voiceTime body-sm/normal">{remaining}</span>;
  if (review) return <div className="voiceReview">
    {audio}<Tooltip text={t(playing ? "ZcgDJX" : "RscU7I")} labelChild={false}>{play}</Tooltip>{timeline}{time}{error}
  </div>;
  const speedLabel = t("LgCPMt", { playbackRate: speed });
  function preload() { if (ref.current?.preload === "none") ref.current.preload = "metadata"; }
  return <div className={`voiceMessage${playing ? " playing" : ""}`} role="region" aria-label={t("c8U6xd")}
    onContextMenu={onContextMenu} onMouseEnter={preload} onFocus={preload}>
    {audio}<div className={reduced ? "voiceRipple reduced" : "voiceRipple"} />
    <div className="audioControls">{play}{timeline}{time}
      <Tooltip text={speedLabel} labelChild={false}><button type="button" className="playbackSpeed" aria-label={speedLabel} onClick={cycleVoiceRate}>
        {String(speed).replace(/^0/, "")}X
      </button></Tooltip>
      <MediaVolume volume={volume} />
    </div>{error}
  </div>;
}

type AudioProps =
  | { attachment: Attachment; voice: boolean; src?: never; label?: never; link?: never }
  | { src: string; label?: string; link?: { url: string }; attachment?: never; voice?: never };

export function AudioPlayer(props: AudioProps) {
  if (!props.voice) return <AudioTrack {...props} />;
  const { attachment } = props;
  return <VoicePlayback src={proxied(attachment.url)} attachment={attachment} seconds={attachment.duration_secs ?? 0} waveform={attachment.waveform} />;
}

function AudioTrack({ attachment, src, label, link }: AudioProps) {
  const state = usePlayback<HTMLAudioElement>(t("gRHMh8"), { duration: attachment?.duration_secs });
  const { ref: audio } = state;
  const volume = useMediaVolume(audio);
  const { hidden, target, onContextMenu } = useAttachment(attachment ?? link);
  const getAnalyser = useCallback(async () => audio.current ? analyserOf(audio.current) : undefined, [audio]);
  function preload() {
    if (audio.current?.preload === "none") audio.current.preload = "metadata";
  }
  return <div className="wrapperAudio newMosaicStyle wc-focus-ring" tabIndex={0} onKeyDown={playbackKeys(state)} onContextMenu={onContextMenu}
    role={label ? "group" : undefined} aria-label={label} onMouseEnter={attachment ? undefined : preload} onFocus={attachment ? undefined : preload}>
    <audio ref={audio} src={proxied(attachment ? attachment.url : src)} preload={attachment ? "metadata" : "none"} {...state.events} />
    {attachment && <div className="audioMetadata">
      <img src={assetURL("a6db1d05d35f13d0.svg")} width={24} height={40} alt="" draggable={false} />
      <div className="metadataContent">
        {hidden ? attachment.filename : <a {...contentLink(attachment.url)}>{attachment.filename}</a>}
        <div className="metadataSize">{formatFileSize(attachment.size)}</div>
      </div>
      {!hidden && <Download item={attachment} target={target} />}
    </div>}
    <MediaControls player={state} volume={volume} className="audioControls" />
    {attachment && <Slot name="attachment.audio" props={{ attachment, playing: state.playing, getAnalyser }} />}{state.error && <div className="accessoryError" role="alert">{state.error}</div>}
  </div>;
}
