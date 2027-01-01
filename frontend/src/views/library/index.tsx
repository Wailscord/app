import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type RefObject } from "react";
import { Button, Scroller, SearchBar, Spinner, TabBar, Tooltip, cx } from "@/components/common";
import { useContextMenuOpen } from "@/components/common/menu/host";
import { LibraryFlag, libraryItems, libraryKey, libraryName, linkedGame, nextLibraryBoundary, type LibraryEntry, type LibraryItem, type LibrarySort } from "@/discord/library";
import { t, tx, useLocale } from "@/i18n";
import { ArrowSmallDownIcon, ArrowSmallUpIcon, EyeSlashIcon, InventoryIcon, MoreHorizontalIcon, NitroWheelIcon, ScreenSlashIcon, UnknownGameIcon } from "@/icons";
import { navigate, takeLibraryAction, useRoute } from "@/router";
import { readJSON, writeJSON } from "@/stores/core";
import { useGameStatistics } from "@/stores/gameStatistics";
import { libraryLauncher, loadLibrary, useLibraryLaunchers, useLibraryStore } from "@/stores/library";
import { authorizeApplicationTestMode, useTestModeAttempt } from "@/stores/testMode";
import { useLurkingStore } from "@/stores/lurking";
import { useCurrentUser } from "@/stores/user";
import { applicationIconURL, assetURL, relativeTime } from "@/utils";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { LibrarySettings, openLibraryMenu, play } from "./LibraryActions";
import { preorderDate } from "./preorder";
import "./library.css";

const sortKey = "GameLibraryViewStore";
function savedSort(): LibrarySort {
  const sort = readJSON<LibrarySort | null>(sortKey, null);
  return sort && ["name", "platform", "lastPlayed"].includes(sort.column) && typeof sort.descending === "boolean"
    ? sort : { column: "lastPlayed", descending: false };
}

function EmptyLibrary({ query }: { query: string }) {
  const theme = useSyncExternalStore(subscribeAppearance, getEffectiveTheme);
  return <div className="library-empty">
    <div className="library-art" style={{ backgroundImage: `url("${assetURL(theme === "light" ? "28fe27f3657e23ee.svg" : "b584f76d3ff86700.svg")}")` }} />
    <h2>{t("Lw8X2j")}</h2>
    <p>{query ? tx("4Q1TAr", { query }) : t("0Y+0PY")}</p>
  </div>;
}

function GameAction({ entry, launcher, active, pending }: {
  entry: LibraryEntry; launcher?: "running" | "registered"; active: boolean; pending: boolean;
}) {
  if (launcher === "registered") return <Button size="small" variant={active ? "brand" : "secondary"} disabled={pending}
    onClick={() => play(entry)}>{t("359Pbd")}</Button>;
  if (launcher === "running") return <Button size="small" variant="secondary" disabled>{t("3elwAB")}</Button>;
  const { sku } = entry;
  const preorder = sku.preorder_release_at != null || sku.preorder_approximate_release_date != null;
  const date = preorder && preorderDate(sku);
  const tooltip = preorder ? date && t("Aqe2ZC", { date }) : t("QUSQIA");
  const button = <Button size="small" variant="secondary" disabled>{t(preorder ? "xiXyPc" : "nL0WvC")}</Button>;
  return tooltip ? <Tooltip text={tooltip}><span className="library-unavailable" tabIndex={0}>{button}</span></Tooltip> : button;
}

function GameRow({ item, launcher, active, onHover, onActive, pending, linkedRow }: {
  item: LibraryItem; launcher?: "running" | "registered"; active: boolean; onHover(key: string): void; onActive(key: string): void; pending: boolean;
  linkedRow?: RefObject<HTMLDivElement | null>;
}) {
  const { entry, isNew, lastPlayed } = item, { application, flags } = entry;
  const name = libraryName(entry), key = libraryKey(entry);
  const playing = launcher === "running";
  const [brokenIcon, setBrokenIcon] = useState<string>();
  const icon = application.icon && /^[\w-]+$/.test(application.icon) ? applicationIconURL(application.id, application.icon, 32) : undefined;
  function menu(event: MouseEvent) {
    onActive(key);
    openLibraryMenu(event, entry);
  }
  return <div ref={linkedRow} role="row" tabIndex={-1} data-library-key={key} className={cx("library-row", active && "active", !active && !linkedRow && !launcher && "dim", !!linkedRow && "linked")} aria-busy={pending}
    onMouseEnter={() => onHover(key)} onMouseLeave={() => onHover("")} onFocus={() => onActive(key)}
    onContextMenu={menu} onKeyDown={(event) => {
      if (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey)) return;
      event.preventDefault();
      event.currentTarget.querySelector<HTMLButtonElement>(".library-more")?.click();
    }}>
    <div role="cell" className="library-name">
      {icon && brokenIcon !== icon ? <img alt="" src={icon} width={30} height={30} onError={() => setBrokenIcon(icon)} /> : <UnknownGameIcon size="md" />}
      <div className="library-title" title={name}>
        <span className="library-game-name">
          <span>{application.name}</span>
          {name !== application.name && <span>{name.slice(application.name.length)}</span>}
        </span>
        {entry.isTestMode && <small className="library-test-mode">{t("erOqlh")}</small>}
      </div>
      {!!(flags & LibraryFlag.Premium) && <Tooltip text={t("tG2SzG")}><NitroWheelIcon size="refresh_sm" /></Tooltip>}
    </div>
    <div role="cell" className="library-platform">Discord</div>
    <div role="cell" className={cx("library-lastPlayed", isNew && !playing && "new")}>
      {playing ? t("Md326p") : isNew ? t("+F0Tho") : lastPlayed == null ? t("F+l3Jt") : lastPlayed ? relativeTime(lastPlayed) : t("EoWLru")}
    </div>
    <div role="cell" className="library-actions">
      <div className="library-indicators">
        <span>{!!(flags & LibraryFlag.Private) && <Tooltip text={t("NozAop")}><EyeSlashIcon size="refresh_sm" aria-label={t("NozAop")} /></Tooltip>}</span>
        <span>{!!(flags & LibraryFlag.OverlayDisabled) && <Tooltip text={t("Az9eqn")}><ScreenSlashIcon size="refresh_sm" aria-label={t("Az9eqn")} /></Tooltip>}</span>
      </div>
      <GameAction entry={entry} launcher={launcher} active={active} pending={pending} />
      <button type="button" className="library-more" disabled={pending} aria-haspopup="menu" aria-label={`${t("tKobzb")}: ${name}`}
        onClick={menu}><MoreHorizontalIcon size="sm" /></button>
    </div>
  </div>;
}

function useLibraryKeys(items: LibraryItem[], search: RefObject<HTMLInputElement | null>, active: string, setActive: (key: string) => void) {
  const keyboardUntil = useRef(0);
  const menuOpen = useContextMenuOpen();
  useEffect(() => {
    function keyDown(event: KeyboardEvent) {
      const field = search.current;
      if (!field || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey ||
        document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      if (event.target !== field && event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return;
      if (event.key === "Escape") {
        if (document.activeElement === field) field.blur();
        else { setQuery(""); setActive(""); }
      } else if (event.key === "Enter" && active && !event.repeat) {
        if (event.target !== field && event.target !== document.body &&
          (!(event.target instanceof HTMLElement) || event.target.dataset.libraryKey !== active)) return;
        const entry = items.find((item) => libraryKey(item.entry) === active)?.entry;
        const { launchers, pending } = useLibraryStore.getState();
        if (entry && !pending.has(active) && libraryLauncher(entry, launchers) === "registered") {
          event.preventDefault();
          play(entry);
        }
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (!items.length) return;
        event.preventDefault();
        event.stopPropagation();
        const index = items.findIndex(({ entry }) => libraryKey(entry) === active);
        const next = index === -1 ? 0 : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        keyboardUntil.current = performance.now() + 200;
        setActive(libraryKey(items[next].entry));
        const row = document.querySelectorAll<HTMLElement>(".library-row")[next];
        row?.focus({ preventScroll: true });
        row?.scrollIntoView({ block: "nearest" });
      } else if (event.key.length === 1 && event.key !== " " && event.target !== field) {
        field.focus();
      }
    }
    document.addEventListener("keydown", keyDown);
    return () => document.removeEventListener("keydown", keyDown);
  }, [items, search, active, setActive]);
  return (key: string) => {
    if (!menuOpen && performance.now() >= keyboardUntil.current) setActive(key);
  };
}

function useLibraryShortcut(setActive: (key: string) => void) {
  const route = useRoute();
  const action = route.name === "library" ? route.action : undefined;
  const connected = useLurkingStore((s) => s.connected);
  const user = useCurrentUser();
  const ready = useLibraryStore((s) => s.loaded || s.failed);
  const [highlight, setHighlight] = useState<{ entry: LibraryEntry }>();
  const linkedRow = useRef<HTMLDivElement>(null);
  const attempt = useTestModeAttempt();
  useEffect(() => {
    if (!action || !user || !connected) return;
    if (action.type === "test-mode") {
      const signal = attempt.begin();
      queueMicrotask(() => {
        if (signal.aborted || !takeLibraryAction(action)) return;
        setActive("");
        setQuery("");
        setHighlight(undefined);
        void authorizeApplicationTestMode(action.applicationId, undefined, signal);
      });
      return;
    }
    attempt.cancel();
    if (!ready || !takeLibraryAction(action)) return;
    setActive("");
    setQuery("");
    const { loaded, canonicalEntries } = useLibraryStore.getState();
    const entry = loaded && linkedGame(canonicalEntries, action.applicationId, user, useStreamerMode.getState().enabled, Date.now());
    setHighlight(entry ? { entry } : undefined);
  }, [action, connected, ready, user, setActive]);
  useEffect(() => {
    if (!highlight) return;
    linkedRow.current?.scrollIntoView({ block: "nearest" });
    const timer = window.setTimeout(() => setHighlight(undefined), 2000);
    return () => clearTimeout(timer);
  }, [highlight]);
  return { target: highlight?.entry, linkedRow };
}

function setQuery(filter: string) {
  useLibraryStore.setState({ filter });
}

export function ApplicationLibrary({ tab }: { tab: "games" | "settings" }) {
  const state = useLibraryStore(), user = useCurrentUser(), locale = useLocale();
  const connected = useLurkingStore((s) => s.connected);
  const streamer = useStreamerMode((s) => s.enabled);
  const [sort, setSort] = useState(savedSort), [active, setActive] = useState("");
  const query = state.filter;
  const { target, linkedRow } = useLibraryShortcut(setActive);
  const [now, setNow] = useState(Date.now);
  const search = useRef<HTMLInputElement>(null);
  const settings = tab === "settings";
  const nextGrant = useMemo(() => {
    let next = Infinity;
    for (const entry of state.canonicalEntries.values()) next = Math.min(next, nextLibraryBoundary(entry, now));
    return next;
  }, [state.canonicalEntries, state.v, now]);
  useLibraryLaunchers(!settings && state.loaded && state.canonicalEntries.size !== 0, nextGrant);
  useEffect(() => { setActive(""); }, [state.entries, settings, streamer]);
  const history = useGameStatistics(state.entries.size !== 0 && !settings);
  useEffect(() => {
    if (!state.entries.size) return;
    const sync = () => setNow(Date.now());
    const timer = window.setTimeout(sync, Math.max(0, Math.min(60_000, nextGrant - Date.now())));
    window.addEventListener("focus", sync);
    return () => { window.clearTimeout(timer); window.removeEventListener("focus", sync); };
  }, [state.entries.size, now, nextGrant]);
  const items = useMemo(() => user ? libraryItems(state.entries.values(), {
    user, history, hidden: settings, streamer, filter: query, sort, locale, now,
  }) : [], [user, state, history, settings, streamer, query, sort, locale, now]);
  const onHover = useLibraryKeys(items, search, active, setActive);

  function header(column: LibrarySort["column"], title: string) {
    const sorted = sort.column === column;
    const Arrow = sort.descending ? ArrowSmallUpIcon : ArrowSmallDownIcon;
    return <div role="columnheader" className={`library-${column}`} aria-sort={sorted ? sort.descending ? "descending" : "ascending" : "none"}>
      <button type="button" onClick={() => {
        const next = { column, descending: sorted && !sort.descending };
        writeJSON(sortKey, next);
        setSort(next);
      }}>{title}{sorted && <Arrow size="xs" />}</button>
    </div>;
  }
  return <section className="application-library" aria-label={t("cw57ar")}>
    <header>
      <InventoryIcon size="refresh_sm" /><h1>{t("cw57ar")}</h1>
      <TabBar type="top-pill" look="themed" selected={tab} onSelect={(id) => navigate(id === "games" ? "/library" : "/library/settings")}
        aria-label={t("cw57ar")} items={[{ id: "games", label: t("p7ARTB") }, { id: "settings", label: t("3D5yo/") }]} />
      {!settings && <div className="library-filter"><SearchBar inputRef={search} placeholder={t("aSxWSo")} query={query}
        onChange={setQuery} onClear={() => { setQuery(""); setActive(""); search.current?.focus(); }} /></div>}
    </header>
    <Scroller className="library-content">
      {!connected || !user ? <div className="library-status" role="status">{t("Vv0abJ")}</div> :
        state.failed && !state.testEntries.size ? <div className="library-status" role="alert">{t("+XstB0")}<Button onClick={() => void loadLibrary()}>{t("7/ZrpS")}</Button></div> :
        !state.loaded && !state.testEntries.size ? <div className="library-status" role="status"><Spinner aria-label={t("pfChQr")} /></div> :
        settings ? <LibrarySettings items={items} pending={state.pending} /> :
        !items.length ? <EmptyLibrary query={query} /> :
        <div role="table" aria-label={t("p7ARTB")} className="library-table">
          <div role="row" className="library-columns">
            {header("name", t("dBfWfc"))}{header("platform", t("YR4cHH"))}{header("lastPlayed", t("FDDyjS"))}
            <div role="columnheader" className="library-actions" aria-label={t("tKobzb")} />
          </div>
          {items.map((item) => {
            const key = libraryKey(item.entry);
            return <GameRow key={key} item={item} launcher={libraryLauncher(item.entry, state.launchers)}
              linkedRow={item.entry === target ? linkedRow : undefined}
              active={active === key} onHover={onHover} onActive={setActive} pending={state.pending.has(key)} />;
          })}
        </div>}
    </Scroller>
  </section>;
}
