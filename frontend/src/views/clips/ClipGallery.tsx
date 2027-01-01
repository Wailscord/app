import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Badge, Button, Heading, Scroller, Text, TextButton, Tooltip } from "@/components/common";
import type { GameRecord } from "@/discord/games";
import { t } from "@/i18n";
import { ClipsIcon, HomeIcon, MagnifyingGlassIcon, SettingsIcon, ShareIcon, StarIcon, StarOutlineIcon, TrashIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { getCachedGame, useGameRecords } from "@/stores/actions/statusGames";
import type { ClipTarget } from "@/views/composer/clipDraft";
import type { PendingClip } from "@/views/composer/store";
import { GameIcon } from "@/views/guilds/settings/ServerLinkedGameDetails";
import { openModal } from "@/views/menus/shared";
import { openSettings } from "@/views/settings/store";
import { clipMonths, filterClips, gameFacets, type ClipFilter, type ClipPicker } from "./browse";
import { confirmDelete } from "./ClipActions";
import { ClipFilters } from "./ClipFilters";
import { ClipHome } from "./ClipHome";
import { shareClips } from "./ClipShare";
import { ClipTile, type ClipHandlers } from "./ClipTile";
import { markGallerySeen, toggleClipFavorite, type ClipLibrary, type ClipSession, type LocalClip } from "./library";
import "./clips.css";

const ClipEditor = lazy(async () => ({ default: (await import("./ClipEditor")).ClipEditor }));
const EMPTY_ARTWORK = "https://cdn.discordapp.com/assets/content/1e6b3a97c86291528609222cdeb8b18fdcce3270f796106d4af3d0f7fa3cce18.svg";
const SHARE_LIMIT = 10;

interface GalleryProps { library: ClipLibrary & { owner: ClipSession }; initialId?: string; close(): void; target?: ClipTarget; picker?: ClipPicker }
type Page = "home" | "all" | "favorites" | { game: string };

function RailItem({ label, icon, selected, disabled, count = 0, onClick }: {
  label: string; icon: ReactNode; selected?: boolean; disabled?: boolean; count?: number; onClick(): void;
}) {
  return <Tooltip text={label} position="right">
    <button type="button" className="clipsRailItem wc-focus-ring" aria-label={label} aria-pressed={selected} disabled={disabled && !selected} onClick={onClick}>
      {icon}{count > 0 && <span className="clipsRailBadge"><Badge count={count} /></span>}
    </button>
  </Tooltip>;
}

function Rail({ library: { clips, newClipIds }, facets, games, page, open, close }: {
  library: ClipLibrary; facets: ReturnType<typeof gameFacets>; games: ReadonlyMap<string, GameRecord>; page: Page; open(page: Page): void; close(): void;
}) {
  return <nav className="clipsRail" aria-label={t("z2jK6X")}>
    <div>
      <RailItem label={t("iVqj8B")} icon={<HomeIcon size="sm" color="currentColor" />} selected={page === "home"} onClick={() => open("home")} />
      <RailItem label={t("dPVrEv")} icon={<ClipsIcon size="sm" color="currentColor" />} selected={page === "all"} disabled={!clips.length}
        count={newClipIds.length} onClick={() => open("all")} />
      <RailItem label={t("9rlCk1")} icon={<StarIcon size="sm" color="currentColor" />} selected={page === "favorites"}
        disabled={!clips.some((clip) => clip.isFavorite)} onClick={() => open("favorites")} />
    </div>
    {facets.length > 0 && <>
      <div className="clipsRailDivider" />
      <Scroller fade className="clipsRailGames">{facets.map(({ id, name }) => {
        const selected = typeof page === "object" && page.game === id;
        return <RailItem key={id} label={name} icon={<GameIcon game={games.get(id)} size={32} />} selected={selected}
          count={clips.filter((clip) => clip.applicationId === id && newClipIds.includes(clip.id)).length} onClick={() => open(selected ? "all" : { game: id })} />;
      })}</Scroller>
    </>}
    <div><RailItem label={t("3D5yo/")} icon={<SettingsIcon size="sm" color="currentColor" />} onClick={() => { close(); openSettings("clips"); }} /></div>
  </nav>;
}

function BulkActions({ clips, reset, share }: { clips: LocalClip[]; reset(): void; share(): void }) {
  const all = clips.every(clip => clip.isFavorite), full = clips.length > SHARE_LIMIT;
  const favorite = t(all ? "IZsalP" : "ihBfyA");
  return <div className="clipsBulk" role="region" aria-label={t("z2jK6X")}>
    <div>
      <Text variant="body-sm/medium">{t("cSfYIv", { count: clips.length })}</Text>
      <span className="clipsDot" aria-hidden />
      <TextButton textVariant="body-sm/medium" onClick={reset}>{t("VkKicb")}</TextButton>
    </div>
    <div>
      <Tooltip text={t("oyYWHE")}><Button size="small" variant="secondary" icon={TrashIcon} aria-label={t("oyYWHE")} onClick={() => confirmDelete(clips)} /></Tooltip>
      <Tooltip text={favorite}><Button size="small" variant="secondary" icon={all ? StarIcon : StarOutlineIcon} aria-label={favorite}
        onClick={() => { toggleClipFavorite(clips); reset(); }} /></Tooltip>
      <Tooltip text={t("qpw1d9")} shouldShow={full ? undefined : false}><span>
        <Button size="small" icon={ShareIcon} disabled={full} onClick={share}>{t("RDE0Sc")}</Button>
      </span></Tooltip>
    </div>
  </div>;
}

function EmptyGallery({ filtered }: { filtered: boolean }) {
  return <div className="clipsEmpty">
    <img src={proxied(EMPTY_ARTWORK)} width={213} height={135} alt="" />
    <Heading level={3} variant="heading-xl/semibold">{t(filtered ? "+M2iLf" : "m2GEpP")}</Heading>
    {filtered && <Text variant="body-md/medium">{t("xkY5xS")}</Text>}
  </div>;
}

function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  if (!(event.target instanceof HTMLElement) || !event.target.matches(".clipsMain")) return;
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(".clipsMain"));
  const index = buttons.findIndex(button => button === event.target);
  const grid = event.target.closest(".clipsGrid, .clipsSessionGrid");
  const columns = grid ? getComputedStyle(grid).gridTemplateColumns.split(" ").length : 1;
  const right = document.dir === "rtl" ? -1 : 1;
  const next = { ArrowRight: index + right, ArrowLeft: index - right, ArrowDown: index + columns, ArrowUp: index - columns,
    Home: 0, End: buttons.length - 1 }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  event.stopPropagation();
  buttons[next]?.focus();
}

export function openEditor(owner: ClipSession, clip: LocalClip, done?: () => void, target?: ClipTarget, replace?: PendingClip, picker?: ClipPicker) {
  markGallerySeen(owner, clip.id);
  openModal(close => <Suspense fallback={null}>
    <ClipEditor owner={owner} id={clip.id} close={close} done={done} target={target} replace={replace} picker={picker} />
  </Suspense>);
}

const initialFilter: ClipFilter = { query: "", games: [] };

function useGameMap(ids: readonly string[]) {
  useGameRecords(ids);
  return new Map(ids.flatMap((id) => {
    const game = getCachedGame(id);
    return game ? [[id, game] as const] : [];
  }));
}

function useSearchShortcut(find: () => void) {
  useEffect(() => {
    function keyDown(event: globalThis.KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "f") return;
      if (!document.activeElement?.closest(".clipsBrowserModal")) return;
      event.preventDefault();
      event.stopPropagation();
      find();
    }
    window.addEventListener("keydown", keyDown, true);
    return () => window.removeEventListener("keydown", keyDown, true);
  }, [find]);
}

export function ClipGallery({ library: source, initialId, close, target, picker }: GalleryProps) {
  const library = useMemo(() => picker ? { ...source, clips: source.clips.filter(picker.eligible) } : source, [source, picker]);
  const { clips, owner } = library;
  const [page, turn] = useState<Page>(picker && clips.length ? "all" : "home");
  const [filter, change] = useState(initialFilter);
  const [selected, select] = useState<string[]>([]);
  const initial = useRef(initialId), search = useRef<HTMLInputElement>(null), searching = useRef(false);
  const facets = useMemo(() => gameFacets(clips), [clips]);
  const games = useGameMap(useMemo(() => facets.map((game) => game.id), [facets]));
  const game = typeof page === "object" ? page.game : undefined;
  const visible = useMemo(() => filterClips(clips, { ...filter, favorites: page === "favorites", games: game ? [game] : filter.games }), [clips, filter, page, game]);
  const picked = visible.filter(clip => selected.includes(clip.id));
  useEffect(() => () => markGallerySeen(owner), [owner]);
  useEffect(() => {
    if (!initial.current) return;
    const clip = clips.find(item => item.id === initial.current);
    initial.current = undefined;
    if (clip) openEditor(owner, clip, close, target);
  }, [clips, owner, close, target]);
  useEffect(() => {
    if (!searching.current) return;
    searching.current = false;
    search.current?.focus();
    search.current?.select();
  });
  const set = (next: ClipFilter) => { select([]); change(next); };
  const open = (next: Page) => { select([]); change(({ oldest }) => ({ ...initialFilter, oldest })); turn(next); };
  const find = useCallback(() => {
    searching.current = true;
    turn((current) => current === "home" ? "all" : typeof current === "object" ? { ...current } : current);
    search.current?.focus();
  }, []);
  useSearchShortcut(find);
  const handlers: ClipHandlers = {
    owner, games, picking: !!picker, newClipIds: library.newClipIds, selected: picked.map((clip) => clip.id),
    edit: (clip) => openEditor(owner, clip, close, target, undefined, picker),
    share: (selection) => {
      if (!picker) return shareClips(owner, selection, close, target);
      close();
      picker.pick(selection[0]);
    },
    toggle: ({ id }) => select(ids => ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id]),
  };
  const title = game ? facets.find((item) => item.id === game)?.name ?? t("dPVrEv") : t(page === "home" ? "iVqj8B" : page === "favorites" ? "9rlCk1" : "dPVrEv");
  const filtered = !!(filter.query || filter.date || filter.games.length);
  return <div className="clipsLibrary">
    <Rail library={library} facets={facets} games={games} page={page} open={open} close={close} />
    <div className="clipsShelf">
      <header className="clipsHeader">
        {game && <GameIcon game={games.get(game)} size={24} />}
        <Heading variant="heading-sm/semibold" color="text-default" lineClamp={1}>{title}</Heading>
        {page !== "home" && !filtered && <><span className="clipsDot" aria-hidden /><Text variant="body-md/normal" color="text-muted">{t("+YIqQM", { count: visible.length })}</Text></>}
        <Tooltip text={t("5h0QOP")}><Button className="clipsFind" variant="icon-only" size="small" icon={MagnifyingGlassIcon} aria-label={t("5h0QOP")} onClick={find} /></Tooltip>
      </header>
      {page !== "home" && <ClipFilters filter={filter} set={set} facets={game ? [] : facets} games={games} searchRef={search} clear={() => open(page)} />}
      {!visible.length ? <EmptyGallery filtered={clips.length > 0} /> : <Scroller className="clipsScroller" onKeyDown={moveFocus}>
        {page === "home" ? <ClipHome clips={clips} handlers={handlers} open={(id) => open(id ? { game: id } : "all")} /> :
          clipMonths(visible).map(({ id, clips }) => <section key={id}>
            <Text tag="h3" variant="body-md/semibold" color="text-default">{id}</Text>
            <div className="clipsGrid">{clips.map((clip) => <ClipTile key={clip.id} clip={clip} handlers={handlers} />)}</div>
          </section>)}
      </Scroller>}
      {picked.length > 0 && <BulkActions clips={picked} reset={() => select([])} share={() => handlers.share(picked)} />}
    </div>
  </div>;
}
