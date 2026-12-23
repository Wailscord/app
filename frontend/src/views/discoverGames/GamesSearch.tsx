import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button, Checkbox, Heading, Popout, Scroller, TabBar, Text, TextInput, useFocusLock } from "@/components/common";
import type { GameRecord } from "@/discord/games";
import { t } from "@/i18n";
import { useTabScroll } from "@/router/tabScroll";
import { ArrowLargeLeftIcon, ChevronSmallDownIcon, FiltersHorizontalIcon,
  GameControllerIcon, MagnifyingGlassIcon, UnknownGameIcon, XSmallIcon } from "@/icons";
import { DiscoveryMenu, useTabLayout } from "@/screens/AppShell/DiscoveryHeader";
import { DiscoveryPages } from "@/screens/AppShell/DiscoveryPages";
import { getCachedGame, useCachedGameVersion } from "@/stores/actions/statusGames";
import { gameGenreLabel } from "@/views/gameProfile/GameMetadata";
import { gameAssetURL } from "@/views/gameProfile/media";
import { openGameProfile } from "@/views/gameProfile/open";
import { autocompleteGames, changeGamePage, filterOptions, gamePageCount, normalizeGameQuery, PAGE_SIZE, platforms,
  submitGameSearch, toggleGameFilter, useGamesSearch, type GameSearch, type Suggestion } from "./search";
import { DiscoveryCover, discoveryGameVisible } from "./shared";
import "./search.css";

const listId = "global-discovery-games-search-dropdown";
const optionId = (id: string) => `${listId}___${id}`;

function visible(game: GameRecord) {
  const cached = getCachedGame(game.id);
  return discoveryGameVisible(game) && (!cached || cached === game || discoveryGameVisible(cached));
}

function useSuggestions(query: string) {
  const [delivered, setDelivered] = useState("");
  const [previous, setPrevious] = useState<Suggestion[]>();
  const last = useRef(0);
  const cache = useGamesSearch((s) => s.suggestions);
  const results = useGamesSearch((s) => s.suggestions.get(delivered)?.data);
  const loading = useGamesSearch((s) => s.suggestions.get(delivered)?.loading);
  useEffect(() => {
    if (query === delivered) return;
    function update() {
      if (cache !== useGamesSearch.getState().suggestions) return;
      last.current = Date.now();
      if (query) autocompleteGames(query);
      setDelivered(query);
    }
    if (!query || !delivered) return update();
    const timer = setTimeout(update, Math.min(200, Math.max(0, 500 - (Date.now() - last.current))));
    return () => clearTimeout(timer);
  }, [query, delivered, cache]);
  const current = delivered === query ? results : undefined;
  useEffect(() => {
    if (!query || current) setPrevious(current);
  }, [query, current]);
  return { results: current ?? previous, busy: delivered !== query || loading };
}

function GameOptionIcon({ game }: { game: Suggestion }) {
  const src = gameAssetURL(game.id, game.icon, 30);
  const [failed, setFailed] = useState<string>();
  return src && failed !== src ? <img alt="" src={src} width={30} height={30} onError={() => setFailed(src)} />
    : <UnknownGameIcon size="custom" width={30} height={30} />;
}

function useGameCombobox(input: string) {
  useCachedGameVersion();
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState<string>();
  const inputRef = useRef<HTMLInputElement>(null);
  const query = open ? normalizeGameQuery(input) : "";
  const { results, busy } = useSuggestions(query);
  const options = query ? results?.filter(visible) : undefined;
  const hasOptions = !!options?.length;
  const active = options?.find((option) => option.id === highlight);
  function edit(value: string) {
    useGamesSearch.setState({ input: value });
    setOpen(true);
    setHighlight(undefined);
  }
  function close() {
    setOpen(false);
    setHighlight(undefined);
  }
  function clear() {
    close();
    useGamesSearch.setState({ input: "", search: undefined });
    inputRef.current?.focus();
  }
  function select(game: Suggestion) {
    close();
    if (visible(game)) openGameProfile(game.id);
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      if (active) select(active);
      else if (input.trim()) {
        close();
        submitGameSearch();
      }
      return;
    }
    if (event.key === "Escape" && query) {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (!options?.length) return;
    const index = active ? options.indexOf(active) : -1;
    let next: number;
    switch (event.key) {
      case "Home": next = 0; break;
      case "End": next = options.length - 1; break;
      case "ArrowUp": next = index <= 0 ? options.length - 1 : index - 1; break;
      case "ArrowDown": next = (index + 1) % options.length; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    const id = options[next].id;
    setHighlight(id);
    document.getElementById(optionId(id))?.scrollIntoView({ block: "nearest" });
  }
  return { inputRef, options, hasOptions, active, busy: !!query && !!busy, edit, close, clear, select, onKeyDown, setHighlight };
}

function GameHeader() {
  const input = useGamesSearch((s) => s.input);
  const submitted = useGamesSearch((s) => s.search?.query);
  const view = useGamesSearch((s) => s.view);
  const { measure, visible: tabCount, collapsed } = useTabLayout(false, !!submitted, 2);
  const [expanded, setExpanded] = useState(false);
  const floating = !submitted && collapsed;
  const { inputRef, options, hasOptions, active, busy, edit, close, clear, select, onKeyDown, setHighlight } = useGameCombobox(input);
  const tabs = [{ id: "featured", label: t("Rism7w") }, { id: "trending", label: t("TsWCdW") }] as const;
  const overflow = tabs.slice(tabCount);
  function selectView(id: string) {
    if (id === "featured" || id === "trending") useGamesSearch.setState({ view: id });
  }
  return <header className="discovery-header games-header" onBlur={(event) => {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    close();
    if (!input.trim()) setExpanded(false);
  }}>
    {submitted ? <>
      <button className="discovery-back" aria-label={t("13/7kX")} onClick={clear}><ArrowLargeLeftIcon size="sm" /></button>
      <Heading variant="heading-lg/semibold" lineClamp={1}>{t("LpAJ4R", { query: submitted })}</Heading>
    </> : <>
      <GameControllerIcon size="md" />
      <div className="discovery-measure" aria-hidden ref={measure}>
        {tabs.map(({ id, label }) => <span key={id}>{label}</span>)}
        <span>{t("UKOtz+")}<ChevronSmallDownIcon size="xs" /></span>
      </div>
      <div className="discovery-tabs" inert={floating && (expanded || !!input)}>
        {tabCount > 0 && <TabBar aria-label={t("NTv8WZ")} selected={view} onSelect={selectView} items={tabs.slice(0, tabCount)} />}
        {!!overflow.length && <DiscoveryMenu items={overflow.map(({ id, label }) => ({ id, name: label }))} selected={view} onSelect={selectView} />}
      </div>
    </>}
    {floating && !expanded && !input ? <button className="discovery-magnifier" aria-label={t("5h0QOP")} onClick={() => setExpanded(true)}>
      <MagnifyingGlassIcon size="sm" />
    </button> : <div className="games-input" data-floating={floating}>
      <TextInput value={input} inputRef={inputRef} size="sm" placeholder={t("5h0QOP")} aria-label={t("5h0QOP")} prefix={<MagnifyingGlassIcon size="sm" />}
        trailing={input ? <button className="discovery-clear wc-focus-ring" aria-label={t("VkKicb")} onClick={clear}><XSmallIcon size="sm" /></button> : undefined}
        role="combobox" autoComplete="off" autoFocus={floating} aria-autocomplete="list" aria-expanded={hasOptions}
        aria-controls={hasOptions ? listId : undefined} aria-busy={busy} aria-activedescendant={active && optionId(active.id)}
        onKeyDown={onKeyDown} onChange={edit} />
    </div>}
    {options && <div className="games-dropdown" onMouseDown={(event) => event.preventDefault()}>
      {hasOptions ? <Scroller id={listId} className="games-options" role="listbox" aria-label={t("BUqwK8")}>
        {options.map((game) => <button key={game.id} id={optionId(game.id)} role="option" tabIndex={-1}
          aria-label={t("8QLQB+", { gameName: game.name })} aria-selected={game === active}
          onMouseMove={() => setHighlight(game.id)} onClick={() => select(game)}>
          <GameOptionIcon game={game} /><Text tag="span" variant="body-md/medium" lineClamp={1}>{game.name}</Text>
        </button>)}
      </Scroller> : <Text role="status" variant="body-sm/normal" className="games-noOptions" color="text-subtle">{t("+p0UgM")}</Text>}
    </div>}
  </header>;
}

const platformKeys = { desktop: "KT6uCJ", mobile: "0DvssQ", console: "RT9Ccb", roblox: "MPURhG" } as const;

function GameFilters({ search }: { search: GameSearch }) {
  const counts = search.entry.data ?? search.previous;
  if (!counts) return null;
  const available = filterOptions(counts.facets.platform_availability, search.platforms, (a, b) => platforms.indexOf(a) - platforms.indexOf(b));
  const genres = filterOptions(counts.facets.genres, search.genres, (a, b) => gameGenreLabel(a).localeCompare(gameGenreLabel(b)));
  return <div className="games-filters">
    {!!available.length && <div role="group" aria-label={t("PNqxNe")}>
      <Heading variant="heading-sm/semibold">{t("PNqxNe")}</Heading>
      <div className="games-platforms">
        {available.map(([value, count]) => <Checkbox key={value} checked={search.platforms.includes(value)} onChange={() => toggleGameFilter(value)}>
          {t("2mZpw5", { name: t(platformKeys[value]), count })}
        </Checkbox>)}
      </div>
    </div>}
    {!!genres.length && <div role="group" aria-label={t("pDgwYB")}>
      <Heading variant="heading-sm/semibold">{t("pDgwYB")}</Heading>
      <div className="games-genres">
        {genres.map(([value, count]) => <button key={value} className="body-md/normal" aria-pressed={search.genres.includes(value)} onClick={() => toggleGameFilter(value)}>
          {t("2mZpw5", { name: gameGenreLabel(value), count })}
        </button>)}
      </div>
    </div>}
  </div>;
}

function FilterPopout({ search }: { search: GameSearch }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusLock(ref);
  return <div ref={ref} tabIndex={-1} role="dialog" aria-label={t("UdhTtk")} className="games-filterPopout">
    <Scroller><GameFilters search={search} /></Scroller>
  </div>;
}

function GameTiles({ entry }: Pick<GameSearch, "entry">) {
  useCachedGameVersion();
  if (entry.loading) return <div className="games-grid" aria-busy>
    {Array.from({ length: PAGE_SIZE }, (_, index) => <div key={index} className="games-tile" aria-hidden>
      <div className="games-tileCover" /><div className="games-tileName" />
    </div>)}
  </div>;
  const games = entry.data?.games.filter(visible);
  if (!games?.length) return <Text role="status" color="text-subtle">{t(games ? "+p0UgM" : "uvDZBZ")}</Text>;
  return <div className="games-grid">
    {games.map((game) => <button className="games-tile" key={game.id} aria-label={t("8QLQB+", { gameName: game.name })}
      onClick={() => { if (visible(game)) openGameProfile(game.id, { game }); }}>
      <div className="games-tileCover"><DiscoveryCover game={game} size="large" className="games-tileArt" /></div>
      <Text tag="span" variant="body-md/medium" lineClamp={1}>{game.name}</Text>
    </button>)}
  </div>;
}

function GameResults({ search }: { search: GameSearch }) {
  const data = useGamesSearch((s) => s.search?.entry.data);
  useGamesSearch((s) => s.search?.entry.loading);
  const counts = data ?? search.previous;
  const filters = counts && (counts.facets.genres.length > 0 || counts.facets.platform_availability.length > 0 ||
    search.platforms.length > 0 || search.genres.length > 0);
  return <div className="games-results">
    <div className="games-main">
      {filters && <div className="games-topFilter">
        <Popout align="right" renderPopout={() => <FilterPopout search={search} />}>
          <Button variant="secondary" icon={FiltersHorizontalIcon} iconPosition="end">{t("UdhTtk")}</Button>
        </Popout>
      </div>}
      <GameTiles entry={search.entry} />
      {counts && <DiscoveryPages current={search.page} last={gamePageCount(counts.total_count)} onChange={changeGamePage} />}
    </div>
    {filters && <aside className="games-sideFilter"><GameFilters search={search} /></aside>}
  </div>;
}

export function GamesSearch({ children }: { children: (view: "featured" | "trending") => ReactNode }) {
  const view = useGamesSearch((s) => s.view);
  const search = useGamesSearch((s) => s.search);
  const reset = useGamesSearch((s) => s.resetKey);
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (scroller.current) scroller.current.scrollTop = 0; }, [search, view, reset]);
  useTabScroll(scroller, search ? null : `${view}:${reset}`);
  return <div className="games-discovery">
    <GameHeader key={reset} />
    <Scroller className="games-scroller" ref={scroller}>
      <div className="games-content">{search ? <GameResults search={search} /> : children(view)}</div>
    </Scroller>
  </div>;
}
