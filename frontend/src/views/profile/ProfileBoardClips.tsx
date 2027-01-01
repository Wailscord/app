import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, Slider, Spinner, Text, Tooltip, cx, useEscapeLayer } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { canOpenGameProfile, gameIsRestricted, type GameRecord } from "@/discord/games";
import { t } from "@/i18n";
import { CircleXIcon, DragIcon, FullscreenEnterIcon, PauseIcon, PencilIcon, PlayIcon, TrashIcon, VoiceNormalIcon, VoiceXIcon, XSmallIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { useCurrentUser } from "@/stores/user";
import { MediaViewer } from "@/views/chat/accessories/media";
import { mediaTime } from "@/views/chat/accessories/mediaTime";
import { playback } from "@/views/chat/accessories/playback";
import { ClipStill } from "@/views/clips/ClipStill";
import { clipSession, useClipPreview, type LocalClip } from "@/views/clips/library";
import { openGameProfile } from "@/views/gameProfile/open";
import { useGames } from "@/views/guildSpace/widgets/gameViews";
import { hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { discordMediaURL } from "@/utils/externalURL";
import type { BoardClipChoice } from "./boardClipChoices";
import { boardClipLimit, clipKey } from "./boardDraft";
import { boardGameAsset } from "./boardMedia";
import type { BoardClip } from "./contentTypes";
import { useBoardOrder } from "./useBoardOrder";

interface Clip {
  id: string;
  video?: string;
  src?: string;
  local?: LocalClip;
  uploading?: boolean;
  redacted?: boolean;
  poster?: string;
  title?: string;
  game?: GameRecord;
}

interface EditClips {
  disabled?: boolean;
  onChange?: (clips: BoardClip[]) => void;
  choices?: ReadonlyMap<string, BoardClipChoice>;
  selected?: string;
  onSelect?: (id: string) => void;
}

interface ClipActions {
  disabled: boolean;
  remove: (id: string) => void;
  rename: (id: string, title: string) => void;
  reorder: (clips: Clip[]) => void;
}

function EditableTitle({ clip, actions }: { clip: Clip; actions: ClipActions }) {
  const [input, setInput] = useState<{ value: string; initial: string }>();
  const field = useRef<HTMLInputElement>(null);
  const placeholder = t("2gwc+H");
  const label = t("PDnM11");
  const title = clip.title ?? "";
  useEscapeLayer(() => {
    if (input) actions.rename(clip.id, input.initial);
    setInput(undefined);
  }, !!input);
  function change(value: string) {
    if (!input) return;
    setInput({ ...input, value });
    if (value.trim() !== title) actions.rename(clip.id, value.trim());
  }
  return <div className="up-boardClipTitle up-ownerClipTitle">
    <div className="up-clipTitleSlot"><ClipGame game={clip.game} />
      {clip.redacted ? <Text variant="body-sm/medium" lineClamp={1} color="text-overlay-light">{title}</Text> : input ? <div className="up-clipInput">
        <input ref={field} autoFocus autoComplete="off" maxLength={200} aria-label={label} placeholder={placeholder}
          value={input.value} disabled={actions.disabled} onChange={(event) => change(event.currentTarget.value)}
          onFocus={(event) => event.currentTarget.select()} onBlur={() => setInput(undefined)}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur(); }} />
        {input.value && <button type="button" aria-label={t("VkKicb")} tabIndex={-1} onMouseDown={(event) => event.preventDefault()}
          onClick={() => { change(""); field.current?.focus(); }}><CircleXIcon size="xs" color="currentColor" /></button>}
      </div> : <button type="button" className="up-clipRename wc-focus-ring" aria-label={label} disabled={actions.disabled}
        onClick={() => setInput({ value: title, initial: title })}>
        <Text tag="span" variant="body-sm/medium" lineClamp={1} color="text-overlay-light" className={title ? undefined : "is-placeholder"}>{title || placeholder}</Text><PencilIcon size="xxs" color="currentColor" />
      </button>}
    </div>
    <Tooltip text={t("ib6Mgx")}><Button variant="overlay-secondary" size="small" icon={TrashIcon} aria-label={t("ib6Mgx")}
      disabled={actions.disabled} onClick={() => actions.remove(clip.id)} /></Tooltip>
  </div>;
}

function ClipGame({ game }: { game?: GameRecord }) {
  const viewer = useCurrentUser();
  const icon = game && boardGameAsset(game.id, game.media?.icon, 32);
  if (!game || !icon) return null;
  return <Tooltip text={game.name} labelChild={false}>
    {viewer && canOpenGameProfile(game, viewer.nsfw_allowed)
      ? <button className="up-clipGame wc-focus-ring" type="button" aria-label={t("8QLQB+", { gameName: game.name })} onClick={() => openGameProfile(game.id, { game })}><img src={icon} alt="" /></button>
      : <img src={icon} alt={game.name} />}
  </Tooltip>;
}

function ClipTitle({ clip: { game, title } }: { clip: Clip }) {
  if (!title && !game) return null;
  return <div className="up-boardClipTitle">
    <ClipGame game={game} />
    <div>
      <Text variant="body-sm/medium" lineClamp={1} color="text-overlay-light">{title || game?.name}</Text>
      {title && game && <Text variant="body-xs/medium" color="text-overlay-light" lineClamp={1}>{game.name}</Text>}
    </div>
  </div>;
}

function usePreview(src: string | undefined, hovering: boolean, expanded: boolean) {
  const [muted, setMuted] = useState(true);
  const [volume, setVolume] = useState(1);
  const [visible, setVisible] = useState(false);
  const [foreground, setForeground] = useState(true);
  const [paused, setPaused] = useState(false);
  const [failed, setFailed] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const reduced = useReducedMotion();
  const autoPlay = visible && !reduced;

  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const dialog = node.closest('[role="dialog"]');
    const sync = () => {
      const focused = document.activeElement?.closest('[role="dialog"]');
      setForeground(!document.hidden && (!focused || focused === dialog));
    };
    sync();
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.intersectionRatio >= 0.5), { threshold: 0.5 });
    observer.observe(node);
    document.addEventListener("visibilitychange", sync);
    document.addEventListener("focusin", sync);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
      document.removeEventListener("focusin", sync);
    };
  }, []);
  useEffect(() => {
    const player = video.current;
    if (!player) return;
    return () => { player.pause(); playback(player, false); };
  }, [src]);
  useEffect(() => {
    const player = video.current;
    if (!player) return;
    player.volume = volume;
    player.muted = muted;
  }, [volume, muted, src]);
  useEffect(() => {
    const player = video.current;
    if (!player) return;
    if (!src || !foreground || paused || expanded || (!autoPlay && !hovering)) { player.pause(); return; }
    const start = () => {
      void player.play().catch((error: unknown) => {
        if (error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "AbortError")) return;
        if (video.current === player) setFailed(true);
      });
    };
    if (autoPlay) { start(); return; }
    const timer = window.setTimeout(start, 150);
    return () => window.clearTimeout(timer);
  }, [autoPlay, hovering, paused, expanded, foreground, src]);

  function toggle() {
    const player = video.current;
    if (!player) return;
    if (!player.paused) { player.pause(); setPaused(true); return; }
    setPaused(false);
    void player.play().catch((error: unknown) => {
      if (player === video.current && !(error instanceof DOMException && error.name === "AbortError")) setFailed(true);
    });
  }
  return { frame, video, volume, setVolume, muted, setMuted, setPaused, failed, setFailed, toggle };
}

function Filmstrip({ clips, clip, select, progress, actions }: {
  clips: Clip[]; clip: Clip; select: (id: string) => void; progress: number; actions?: ClipActions;
}) {
  const order = useBoardOrder(clips, !actions || actions.disabled || clips.some((item) => item.uploading), (next) => {
    select(clip.id);
    actions?.reorder(next);
  }, "horizontal");
  const owner = clips.some((item) => item.local) ? clipSession() : undefined;
  return <>
    <ul className="up-boardStrip">{clips.map((item, i) => <li key={item.id} {...order.target(i)}>
      <button type="button" aria-label={t("zrtAwA", { clipNumber: i + 1 })} className="wc-focus-ring" {...(actions && order.handle(i))}
        aria-pressed={item === clip} onClick={() => select(item.id)}>
        {item.uploading ? <Spinner type="pulsingEllipsis" aria-label={t("RFRuwZ")} /> :
          item.local ? <div className="up-localThumb">{owner && <ClipStill owner={owner} clip={item.local} />}</div> :
          <video aria-hidden muted preload="none" playsInline poster={item.poster} src={item.src} />}
        {actions && !item.uploading && <DragIcon size="xs" color="currentColor" aria-hidden />}
        {item === clip && !item.uploading && <span><span style={{ transform: `scaleX(${progress})` }} /></span>}
      </button>
      {actions && <button type="button" className="up-clipRemove wc-focus-ring" aria-label={t(item.uploading ? "4z6ldH" : "ib6Mgx")}
        title={t(item.uploading ? "4z6ldH" : "ib6Mgx")} disabled={actions.disabled} onClick={() => actions.remove(item.id)}>
        {item.uploading ? <XSmallIcon size="xs" color="currentColor" /> : <TrashIcon size="xs" color="currentColor" />}
      </button>}
    </li>)}</ul>
    {actions && <span className="up-ownerLive" role="status">{order.destination != null && t("P9nKjJ", { positionNumber: order.destination + 1 })}</span>}
  </>;
}

function UploadProgress({ clip, actions }: { clip: Clip; actions?: ClipActions }) {
  const reduced = useReducedMotion();
  return <div className="up-boardUploading">
    <div role="progressbar" aria-label={t("RFRuwZ")}><Spinner type="spinningCircle" animated={!reduced} aria-hidden /></div>
    <Text color="text-overlay-light" variant="body-sm/medium">{t("RFRuwZ")}</Text>
    {actions && <Button variant="overlay-secondary" size="small" icon={XSmallIcon} aria-label={t("4z6ldH")} title={t("4z6ldH")}
      onClick={() => actions.remove(clip.id)} />}
  </div>;
}

function ExpandedClip({ clips, id, change }: { clips: Clip[]; id: string; change: (id?: string) => void }) {
  const saved = clips.filter((item) => item.video);
  const index = saved.findIndex((item) => item.id === id);
  const clip = saved[index];
  if (!clip?.video) return null;
  return <MediaViewer item={{ id, url: clip.video, videoSrc: clip.video, filename: clip.title || clip.game?.name || t("zY8Ghg") }}
    gallery={saved.length > 1 ? {
      index, previews: saved.map((item) => item.poster), onSelect: (i) => change(saved[i].id), autoAdvance: true,
    } : undefined} onClose={() => change()} />;
}

function ClipGallery({ clips, actions, selected, onSelect }: {
  clips: Clip[]; actions?: ClipActions; selected?: string; onSelect: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState<string>();
  const [hovering, setHovering] = useState(false);
  const [idle, setIdle] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [duration, setDuration] = useState(0);
  const timeout = useRef<number>(undefined);
  const clip = clips.find(({ id }) => id === selected) ?? clips[0];
  const local = useClipPreview(clip.uploading ? undefined : clip.local);
  const src = clip.src ?? local;
  const title = clip.title || clip.game?.name || t("zY8Ghg");
  const { frame, video, volume, setVolume, muted, setMuted, setPaused, failed, setFailed, toggle } = usePreview(src, hovering, !!expanded);
  useEffect(() => {
    setFailed(false);
    setPlaying(false);
    setElapsed(0);
    setDuration(0);
  }, [clip.id, setFailed]);
  useEffect(() => () => window.clearTimeout(timeout.current), []);

  function select(id: string) {
    setPaused(false);
    onSelect(id);
  }
  function showControls() {
    setIdle(false);
    window.clearTimeout(timeout.current);
    timeout.current = window.setTimeout(() => setIdle(true), 3000);
  }
  const playLabel = t(playing ? "ZcgDJX" : "RscU7I");
  const muteLabel = t(muted ? "YqAjXy" : "w4m945");
  return <div className="up-boardGallery">
    <div ref={frame} className={cx("up-boardPreview", playing && idle && "up-boardIdle")}
      onPointerEnter={() => { setHovering(true); showControls(); }} onPointerMove={showControls} onPointerLeave={() => { setHovering(false); setIdle(false); }}>
      {clip.uploading ? <UploadProgress clip={clip} actions={actions} /> : <>
      {src ? <video ref={video} key={src} src={src} poster={clip.local ? undefined : clip.poster} playsInline muted={muted} loop={clips.length === 1 || hovering || !!actions}
        preload={clip.local ? "metadata" : "none"} aria-label={title} onClick={toggle} disableRemotePlayback={!!clip.local}
        onContextMenu={clip.local ? (event) => event.preventDefault() : undefined}
        onPlay={({ currentTarget }) => { playback(currentTarget, true); setPlaying(true); setFailed(false); }}
        onPause={({ currentTarget }) => { playback(currentTarget, false); setPlaying(false); }}
        onError={() => setFailed(true)} onLoadedMetadata={({ currentTarget }) => setDuration(Number.isFinite(currentTarget.duration) ? currentTarget.duration : 0)}
        onTimeUpdate={({ currentTarget }) => setElapsed(currentTarget.currentTime)}
        onEnded={() => select(clips[(clips.indexOf(clip) + 1) % clips.length].id)} /> : src == null && <Spinner />}
      {(failed || src === "") && <Text role="alert" color="text-overlay-light" variant="body-sm/medium">{t("u7vKPs")}</Text>}
      {actions ? <EditableTitle key={clip.id} clip={clip} actions={actions} /> : <ClipTitle key={clip.id} clip={clip} />}
      <div className="up-boardControls">
        <Tooltip text={playLabel}><Button size="small" variant="overlay-secondary" icon={playing ? PauseIcon : PlayIcon} onClick={toggle} aria-label={playLabel} /></Tooltip>
        <Text tag="span" variant="body-xs/medium" color="text-overlay-light" tabularNumbers>{mediaTime(elapsed)} / {mediaTime(duration)}</Text>
        <Slider mini value={elapsed} max={duration || 1} step={0.1} disabled={!duration} aria-label={t("1c1np/")} aria-valuetext={t("bnnNER", { elapsed: mediaTime(elapsed), duration: mediaTime(duration) })} onChange={(value) => { if (video.current) video.current.currentTime = value; setElapsed(value); }} />
        {clip.video && <><div className="up-boardVolume">
          <Tooltip text={muteLabel}><Button size="small" variant="overlay-secondary" icon={muted ? VoiceXIcon : VoiceNormalIcon} aria-label={muteLabel} onClick={() => setMuted(!muted)} /></Tooltip>
          <div className="up-boardVolumePanel"><Slider mini value={muted ? 0 : volume * 100} step={10} aria-label={t("XiLvuG")} aria-valuetext={t("5L6uDs", { percent: muted ? 0 : Math.round(volume * 100) })} onChange={(value) => { if (value) setVolume(value / 100); setMuted(!value); }} /></div>
        </div>
        <Tooltip text={t("dcl9MQ")}><Button variant="overlay-secondary" size="small" aria-haspopup="dialog" icon={FullscreenEnterIcon} aria-label={t("dcl9MQ")} onClick={() => setExpanded(clip.id)} /></Tooltip></>}
      </div>
      </>}
    </div>
    {clips.length > 1 && <Filmstrip clips={clips} clip={clip} select={select} actions={actions}
      progress={duration > 0 ? Math.min(1, elapsed / Math.max(duration - 0.5, duration / 2)) : 0} />}
    {expanded && <ExpandedClip clips={clips} id={expanded} change={setExpanded} />}
  </div>;
}

function useBoardClips(clips: BoardClip[], choices?: EditClips["choices"]) {
  const viewer = useCurrentUser();
  const hideInvites = useStreamerMode(hideInstantInvites);
  const { games } = useGames(clips.flatMap((clip) => "id" in clip && clip.game_id ? [clip.game_id] : []));
  return useMemo(() => {
    const visible: Clip[] = [];
    if (!viewer) return visible;
    for (const clip of clips) {
      const title = clip.title?.trim();
      const displayTitle = title && hideInvites ? redactInvites(title) : title;
      if (!("id" in clip)) {
        const option = choices?.get(clip.local_clip_id);
        if (!option || option.clip.applicationId !== clip.game_id) continue;
        visible.push({ id: clipKey(clip), local: option.clip, uploading: !clip.upload_filename, game: option.game, title: displayTitle, redacted: title !== displayTitle,
          poster: boardGameAsset(option.game.id, option.game.media?.icon, 32) });
        continue;
      }
      const video = discordMediaURL(clip.video_url);
      if (!video) continue;
      const game = clip.game_id ? games?.get(clip.game_id)?.game : undefined;
      if (clip.game_id && (!game || gameIsRestricted(game, viewer.nsfw_allowed))) continue;
      const src = proxied(video);
      if (!src) continue;
      visible.push({ id: clip.id, video, src, poster: proxied(discordMediaURL(clip.thumbnail_url)), title: displayTitle, redacted: title !== displayTitle, game });
    }
    return visible;
  }, [clips, games, choices, viewer, hideInvites]);
}

export function BoardClipPreview({ clips, open }: { clips: BoardClip[]; open(): void }) {
  const items = useBoardClips(clips);
  const [expanded, setExpanded] = useState<string>();
  const [hover, setHover] = useState<string>();
  const timer = useRef<number>(undefined);
  const reduced = useReducedMotion();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  function leave() { window.clearTimeout(timer.current); setHover(undefined); }
  if (!items.length) return null;
  return <section className="acp-gallery up-overlay">
    <button className="wc-focus-ring" type="button" onClick={open}><strong>{t("zY8Ghg")}</strong>
      <span>{items.length === 1 && items[0].title || t("rUEjBe")}</span></button>
    <div>{items.slice(0, 3).map((clip, index) => <button key={clip.id} className="wc-focus-ring" type="button"
      aria-label={clip.title || t("zY8Ghg")} onClick={() => { leave(); setExpanded(clip.id); }}
      onMouseLeave={leave} onMouseEnter={() => {
        leave();
        if (!reduced && !expanded) timer.current = window.setTimeout(() => setHover(clip.id), 150);
      }}>
      {!reduced && !expanded && hover === clip.id ? <video muted autoPlay loop playsInline aria-hidden src={clip.src} poster={clip.poster} /> :
        clip.poster && <img alt="" src={clip.poster} />}
      <span><PlayIcon size="xs" />{items.length === 2 || index === 0 && items.length > 1 ? clip.title : null}</span>
    </button>)}</div>
    {expanded && <ExpandedClip clips={items} id={expanded} change={setExpanded} />}
  </section>;
}

export function BoardClips({ clips, heading, onChange, disabled, choices, selected, onSelect }: { clips: BoardClip[]; heading: ReactNode } & EditClips) {
  const [removed, setRemoved] = useState({ count: 0, canceled: false });
  const [viewing, setViewing] = useState<string>();
  const items = useBoardClips(clips, choices);
  if (!onChange) return items.length ? <>{heading}<ClipGallery clips={items} selected={viewing} onSelect={setViewing} /></> : null;
  const actions: ClipActions = {
    disabled: !!disabled,
    remove(id) {
      onChange(clips.filter((clip) => clipKey(clip) !== id));
      const canceled = !!items.find((item) => item.id === id)?.uploading;
      setRemoved(({ count }) => ({ count: count + 1, canceled }));
    },
    rename(id, title) {
      onChange(clips.map((clip) => clipKey(clip) === id ? { ...clip, title: title || undefined } : clip));
    },
    reorder(next) {
      const byId = new Map(clips.map((clip) => [clipKey(clip), clip]));
      const visible = new Set(next.map((clip) => clip.id));
      let i = 0;
      onChange(clips.map((clip) => visible.has(clipKey(clip)) ? byId.get(next[i++].id) ?? clip : clip));
    },
  };
  return <>
    {heading}
    <span className="up-ownerLive" role="status">{removed.count > 0 && <span key={removed.count}>{t(removed.canceled ? "VCQXvr" : "zyPNb3")}</span>}</span>
    {items.length ? <ClipGallery clips={items} selected={selected ?? viewing} onSelect={onSelect ?? setViewing} actions={actions} /> :
      <Text variant="body-xs/normal" color="text-subtle" className="up-ownerEmptyClips">{clips.length ? t("Yrz9rv") : t("FEcbkU", { maxClips: boardClipLimit })}</Text>}
  </>;
}
