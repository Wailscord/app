import { lazy, Suspense, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Button, NewBadge, Text, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { ClipsIcon, PencilIcon, ShareIcon, StarIcon, StarOutlineIcon, TrashIcon } from "@/icons";
import { formatDate } from "@/utils/dates";
import { mediaTime } from "@/views/chat/accessories/media";
import { openModal } from "@/views/menus/shared";
import { clipName, datePresets, filterClips, gameFacets, type ClipFilter } from "./browse";
import { confirmDelete, ExportClip } from "./ClipActions";
import { openClipMenu } from "./ClipMenu";
import { shareClips } from "./ClipShare";
import type { ClipTarget } from "@/views/composer/clipDraft";
import type { PendingClip } from "@/views/composer/store";
import { ClipStill } from "./ClipStill";
import { markGallerySeen, toggleClipFavorite, type ClipLibrary, type ClipSession, type LocalClip } from "./library";
import "./clips.css";

const ClipEditor = lazy(async () => ({ default: (await import("./ClipEditor")).ClipEditor }));

interface GalleryProps { library: ClipLibrary; initialId?: string; close?(): void; target?: ClipTarget }
interface TileProps {
  clip: LocalClip; owner: ClipSession; fresh: boolean; edit(): void; share(): void;
  selecting: boolean; selected: boolean; toggle(): void;
}

function ClipTile({ clip, owner, fresh, edit, share, selecting, selected, toggle }: TileProps) {
  const title = clipName(clip);
  const favorite = t(clip.isFavorite ? "IZsalP" : "ihBfyA");
  return <article className="clipsTile" data-selected={selected}
    onContextMenu={selecting ? undefined : (event) => openClipMenu(event, clip, { edit, share })}>
    <button type="button" className="clipsMain wc-focus-ring" onClick={selecting ? toggle : edit}>
      <div className="clipsCover">
        <ClipsIcon size="lg" />
        <ClipStill owner={owner} clip={clip} />
        {fresh && <NewBadge />}
        <span className="body-xs/semibold">{mediaTime(clip.durationMs / 1000)}</span>
      </div>
      <Text variant="body-md/semibold" lineClamp={1}>{title}</Text>
        <Text variant="body-xs/normal" color="text-muted" lineClamp={1}>{clip.applicationName && <>{clip.applicationName} &middot; </>}{formatDate(clip.createdAt, "L LT")}</Text>
    </button>
    <input className="clipsSelect" type="checkbox" aria-label={`${t("XqMe3N")} ${title}`} checked={selected} onChange={toggle} />
    {!selecting && <>
      <div className="clipsStar" data-starred={!!clip.isFavorite}>
        <Tooltip text={favorite}><Button variant="overlay-secondary" size="small" icon={clip.isFavorite ? StarIcon : StarOutlineIcon}
          aria-label={favorite} aria-pressed={!!clip.isFavorite} onClick={() => toggleClipFavorite([clip])} /></Tooltip>
      </div>
      <div className="clipsQuick">
        <Tooltip text={t("bt75uw")}><Button variant="overlay-secondary" size="small" icon={PencilIcon} aria-label={t("bt75uw")} onClick={edit} /></Tooltip>
        <Tooltip text={t("RDE0Sc")}><Button variant="overlay-secondary" size="small" icon={ShareIcon} aria-label={t("RDE0Sc")} onClick={share} /></Tooltip>
        <ExportClip clip={clip} overlay />
        <Tooltip text={t("oyYWHE")}><Button variant="overlay-secondary" size="small" icon={TrashIcon} aria-label={t("oyYWHE")} onClick={() => confirmDelete([clip])} /></Tooltip>
      </div>
    </>}
  </article>;
}

function ClipNavigation({ clips, filter, set }: { clips: readonly LocalClip[]; filter: ClipFilter; set(value: ClipFilter): void }) {
  const games = useMemo(() => gameFacets(clips), [clips]);
  const count = clips.filter(clip => clip.isFavorite).length;
  return <nav className="clipsNav body-sm/medium" aria-label={t("z2jK6X")}>
    <button type="button" aria-pressed={!filter.favorites && !filter.games.length} onClick={() => set({ ...filter, games: [], favorites: false })}>
      <ClipsIcon size="sm" /><span>{t("dPVrEv")}</span>{clips.length}
    </button>
    <button type="button" aria-pressed={!!filter.favorites} onClick={() => set({ ...filter, games: [], favorites: true })}>
      <StarIcon size="sm" /><span>{t("9rlCk1")}</span>{count}
    </button>
    {games.length > 0 && <Text variant="body-xs/semibold" color="text-muted">{t("URyqtP")}</Text>}
    {games.map(({ id, name, count }) => {
      const active = filter.games.includes(id);
      return <button type="button" key={id} title={name} aria-pressed={active} onClick={() => set({ ...filter,
        games: active ? filter.games.filter(game => game !== id) : [...filter.games, id] })}><span>{name}</span>{count}</button>;
    })}
  </nav>;
}

const initialFilter: ClipFilter = { query: "", games: [] };

function ClipSearch({ filter, set, count }: { filter: ClipFilter; set(value: ClipFilter): void; count: number }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function find(event: globalThis.KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "f") return;
      const active = document.activeElement?.closest('[role="dialog"]');
      if (active && !active.contains(ref.current)) return;
      event.preventDefault();
      event.stopPropagation();
      ref.current?.focus();
      ref.current?.select();
    }
    window.addEventListener("keydown", find, true);
    return () => window.removeEventListener("keydown", find, true);
  }, []);
  return <div className="clipsTools body-sm/medium">
    <input ref={ref} type="search" aria-label={t("5h0QOP")} placeholder={t("5h0QOP")} value={filter.query}
      onChange={event => set({ ...filter, query: event.target.value })} />
    <select aria-label={t("XvNMNk")} value={filter.oldest ? "oldest" : "recent"} onChange={event => set({ ...filter, oldest: event.target.value === "oldest" })}>
      <option value="recent">{t("4LLKx3")}</option><option value="oldest">{t("0gitSE")}</option>
    </select>
    <select aria-label={t("upqksT")} value={filter.date ?? ""} onChange={event => set({ ...filter, date: event.target.value as ClipFilter["date"] || undefined })}>
      <option value="">{t("upqksT")}</option>{Object.entries(datePresets).map(([id, key]) => <option key={id} value={id}>{t(key)}</option>)}
    </select>
    {filter.date === "custom" && <>
      <label>{t("96vZuU")} <input type="date" max={filter.before} value={filter.after ?? ""} onChange={event => set({ ...filter, after: event.target.value })} /></label>
      <label>{t("GL51/b")} <input type="date" min={filter.after} value={filter.before ?? ""} onChange={event => set({ ...filter, before: event.target.value })} /></label>
    </>}
    {(filter.query || filter.date || filter.games.length > 0) && <Button variant="secondary" size="small"
      onClick={() => set({ ...initialFilter, favorites: filter.favorites, oldest: filter.oldest })}>{t("O8k7O4")}</Button>}
    <Text variant="body-sm/medium" color="text-muted" role="status">{t("+YIqQM", { count })}</Text>
  </div>;
}

function BulkActions({ clips, reset, share }: { clips: LocalClip[]; reset(): void; share(): void }) {
  const all = clips.every(clip => clip.isFavorite);
  return <div className="clipsBulk" role="group" aria-label={t("XqMe3N")}>
    <Text variant="body-sm/semibold">{t("cSfYIv", { count: clips.length })}</Text>
    <Button size="small" variant="secondary" onClick={reset}>{t("VkKicb")}</Button>
    <Button size="small" variant="secondary" icon={all ? StarIcon : StarOutlineIcon} aria-label={t(all ? "IZsalP" : "ihBfyA")}
      onClick={() => toggleClipFavorite(clips)} />
    <Button size="small" variant="critical-secondary" aria-label={t("oyYWHE")} icon={TrashIcon} onClick={() => confirmDelete(clips)} />
    <Button size="small" icon={ShareIcon} onClick={share}>{t("RDE0Sc")}</Button>
  </div>;
}

function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  if (!(event.target instanceof HTMLElement) || !event.target.matches(".clipsMain")) return;
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(".clipsMain"));
  const index = buttons.findIndex(button => button === event.target);
  const columns = getComputedStyle(event.currentTarget).gridTemplateColumns.split(" ").length;
  const right = document.dir === "rtl" ? -1 : 1;
  const next = { ArrowRight: index + right, ArrowLeft: index - right, ArrowDown: index + columns, ArrowUp: index - columns,
    Home: 0, End: buttons.length - 1 }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  event.stopPropagation();
  buttons[next]?.focus();
}

export function openEditor(owner: ClipSession, clip: LocalClip, done?: () => void, target?: ClipTarget, replace?: PendingClip) {
  markGallerySeen(owner, clip.id);
  openModal(close => <Suspense fallback={null}>
    <ClipEditor owner={owner} id={clip.id} close={close} done={done} target={target} replace={replace} />
  </Suspense>);
}

export function ClipGallery({ library, initialId, close, target }: GalleryProps) {
  const { clips, owner } = library;
  const [filter, change] = useState(initialFilter);
  const [selected, select] = useState<string[]>([]);
  const initial = useRef(initialId);
  const visible = useMemo(() => filterClips(clips, filter), [clips, filter]);
  const picked = visible.filter(clip => selected.includes(clip.id));
  useEffect(() => () => { if (owner) markGallerySeen(owner); }, [owner]);
  useEffect(() => {
    if (!initial.current || !owner) return;
    const clip = clips.find(item => item.id === initial.current);
    initial.current = undefined;
    if (clip) openEditor(owner, clip, close, target);
  }, [clips, owner, close, target]);
  const set = (next: ClipFilter) => { select([]); change(next); };
  if (!owner || !clips.length) return <div className="localClipEmpty"><ClipsIcon size="lg" />
    <Text variant="body-md/semibold">{t("+M2iLf")}</Text><Text color="text-subtle">{t("m2GEpP")}</Text>
  </div>;
  const share = (selection: LocalClip[]) => shareClips(owner, selection, close, target);
  return <div className="clipsLibrary">
    <ClipNavigation clips={clips} filter={filter} set={set} />
    <div className="clipsShelf">
      <ClipSearch filter={filter} set={set} count={visible.length} />
      {picked.length > 0 && <BulkActions clips={picked} reset={() => select([])} share={() => share(picked)} />}
      {visible.length ? <div className="clipsGrid thinScroller" data-selecting={!!picked.length} onKeyDown={moveFocus}>
        {visible.map(clip => <ClipTile key={clip.id} clip={clip} owner={owner} fresh={library.newClipIds.includes(clip.id)}
          selecting={picked.length > 0} selected={selected.includes(clip.id)}
          toggle={() => select(ids => ids.includes(clip.id) ? ids.filter(id => id !== clip.id) : [...ids, clip.id])}
          edit={() => openEditor(owner, clip, close, target)} share={() => share([clip])} />)}
      </div> : <div className="localClipEmpty"><ClipsIcon size="lg" />
        <Text variant="body-md/semibold">{t("+M2iLf")}</Text><Text color="text-subtle">{t("xkY5xS")}</Text>
      </div>}
    </div>
  </div>;
}
