import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { Button, NewBadge, Text, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { CheckmarkSmallBoldIcon, MoreHorizontalIcon, PencilIcon, ScreenIcon, StarIcon, StarOutlineIcon, TrashIcon } from "@/icons";
import type { GameRecord } from "@/discord/games";
import { formatElapsed } from "@/utils/dates";
import { mediaTime } from "@/views/chat/accessories/mediaTime";
import { GameIcon } from "@/views/guilds/settings/ServerLinkedGameDetails";
import { clipName } from "./browse";
import { confirmDelete } from "./ClipActions";
import { mainAction, openClipMenu } from "./ClipMenu";
import { ClipStill } from "./ClipStill";
import { toggleClipFavorite, useClipPreview, type ClipSession, type LocalClip } from "./library";

const HOVER_DELAY = 150;

export interface ClipHandlers {
  owner: ClipSession;
  newClipIds: readonly string[];
  selected: readonly string[];
  games: ReadonlyMap<string, GameRecord>;
  picking: boolean;
  edit(clip: LocalClip): void;
  share(clips: readonly LocalClip[]): void;
  toggle(clip: LocalClip): void;
}

function HoverVideo({ clip }: { clip: LocalClip }) {
  const source = useClipPreview(clip);
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current, tile = video?.closest<HTMLElement>(".clipsTile");
    if (!video || !tile) return;
    let frame = 0;
    const tick = () => {
      tile.style.setProperty("--clip-progress", `${video.duration ? video.currentTime / video.duration * 100 : 0}%`);
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(frame);
      tile.style.removeProperty("--clip-progress");
    };
  }, [source]);
  return source ? <video ref={ref} className="clipsVideo" src={source} autoPlay muted loop playsInline aria-hidden disablePictureInPicture disableRemotePlayback /> : null;
}

function seek(event: PointerEvent<HTMLDivElement>) {
  const video = event.currentTarget.closest(".clipsTile")?.querySelector("video");
  const { left, width } = event.currentTarget.getBoundingClientRect();
  if (!video?.duration || !width) return;
  video.currentTime = Math.min(1, Math.max(0, (event.clientX - left) / width)) * video.duration;
}

function Progress() {
  return <div className="clipsProgress" dir="ltr" aria-hidden onPointerDown={(event) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    seek(event);
  }} onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) seek(event); }}>
    <div><div /></div>
  </div>;
}

function TileActions({ clip, menu }: { clip: LocalClip; menu(event: MouseEvent): void }) {
  const favorite = t(clip.isFavorite ? "IZsalP" : "ihBfyA");
  return <div className="clipsTileActions">
    <div className="clipsStar" data-starred={!!clip.isFavorite}>
      <Tooltip text={favorite}><Button variant="overlay-secondary" size="small" icon={clip.isFavorite ? StarIcon : StarOutlineIcon}
        aria-label={t("k8fFjp")} aria-pressed={!!clip.isFavorite} onClick={() => toggleClipFavorite([clip])} /></Tooltip>
    </div>
    <Tooltip text={t("UKOtz+")}><Button variant="overlay-secondary" size="small" icon={MoreHorizontalIcon} aria-label={t("UKOtz+")} aria-haspopup="menu" onClick={menu} /></Tooltip>
    <Tooltip text={t("oyYWHE")}><Button variant="overlay-secondary" size="small" icon={TrashIcon} aria-label={t("oyYWHE")} onClick={() => confirmDelete([clip])} /></Tooltip>
  </div>;
}

export function ClipTile({ clip, handlers }: { clip: LocalClip; handlers: ClipHandlers }) {
  const { owner, games, picking, edit, share, toggle } = handlers;
  const main = mainAction(picking);
  const [playing, play] = useState(false);
  const timer = useRef(0);
  const title = clipName(clip);
  const game = clip.applicationId ? games.get(clip.applicationId) : undefined;
  const selected = handlers.selected.includes(clip.id), selecting = handlers.selected.length > 0;
  const stop = () => { clearTimeout(timer.current); play(false); };
  useEffect(() => () => clearTimeout(timer.current), []);
  const menu = (event: MouseEvent) => openClipMenu(event, clip, { edit: () => edit(clip), share: () => share([clip]), picking });
  return <article className="clipsTile" data-selected={selected} onContextMenu={menu} onMouseLeave={stop}
    onMouseEnter={() => { timer.current = window.setTimeout(() => play(true), HOVER_DELAY); }}>
    <button type="button" className="clipsMain wc-focus-ring" aria-label={`${picking ? main.label : t("bt75uw")} ${title}`} onClick={(event) => {
      if (picking) share([clip]);
      else if (selecting || event.shiftKey) toggle(clip);
      else edit(clip);
    }}>
      <ClipStill owner={owner} clip={clip} />
      {playing && !selected && <HoverVideo clip={clip} />}
    </button>
    <div className="clipsScrim" />
    <div className="clipsTileHeader">
      {!picking && <button type="button" className="clipsSelect wc-focus-ring" aria-label={`${t("XqMe3N")} ${title}`} aria-pressed={selected} onClick={() => toggle(clip)}>
        {selected && <CheckmarkSmallBoldIcon size="xs" color="currentColor" />}
      </button>}
      {handlers.newClipIds.includes(clip.id) && <NewBadge />}
      <TileActions clip={clip} menu={menu} />
    </div>
    <div className="clipsTileFooter">
      <div className="clipsTitle">
        <span className="clipsGame" aria-hidden>{game ? <GameIcon game={game} size={16} /> : <ScreenIcon size="xs" color="currentColor" />}</span>
        <Text variant="body-sm/semibold" color="text-overlay-light" lineClamp={1}>{title}</Text>
      </div>
      <div className="clipsBody">
        <div className="clipsMeta">
          <Text variant="body-xs/normal" color="none">{formatElapsed(clip.createdAt)}</Text>
          <Text variant="body-xs/medium" color="text-overlay-light" tabularNumbers>{mediaTime(clip.durationMs / 1000)}</Text>
        </div>
        <div className="clipsHover">
          <Progress />
          <div>
            <Button variant="overlay-secondary" size="small" fullWidth icon={PencilIcon} onClick={() => edit(clip)}>{t("bt75uw")}</Button>
            <Button size="small" fullWidth icon={main.icon} onClick={() => share([clip])}>{main.label}</Button>
          </div>
        </div>
      </div>
    </div>
  </article>;
}
