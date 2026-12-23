import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ContextMenu, Popout, TabBar, Text, TextInput } from "@/components/common";
import { t, useLocale } from "@/i18n";
import { AppsIcon, ArrowLargeLeftIcon, ChevronSmallDownIcon, CircleCheckIcon, GameControllerIcon, MagnifyingGlassIcon, ServerIcon, XSmallIcon } from "@/icons";
import { navigate, openApps, useRoute } from "@/router";
import { useGamesDiscoveryEnabled } from "@/stores/discovery";
import { resetGamesSearch } from "@/views/discoverGames/search";
import { ALL_SERVERS, STUDENT_HUBS, resetServerDiscovery, selectServerTab, submitServerSearch, useServerDraft } from "@/stores/discoverServers";

export const serverTabs = [
  { id: ALL_SERVERS, label: "RU+DCe", title: "OlDfzP", description: "SdMhrk", section: "crt84X" },
  { id: 1, label: "CD/USA", title: "CD/USA", description: "AAJ5ov", section: "fWbIpf" },
  { id: 2, label: "nt9PL+", title: "nt9PL+", description: "SOio+D", section: "nfgDzz" },
  { id: 3, label: "gSbmdt", title: "gSbmdt", description: "R09vf0", section: "k1CYxv" },
  { id: 5, label: "0A0By5", title: "0A0By5", description: "Ew4d56", section: "4dawps" },
  { id: 6, label: "Gy9woq", title: "Gy9woq", description: "sasIWU", section: "uexPgT" },
  { id: STUDENT_HUBS, label: "q469/Z", title: "X5xPlb", description: "F/IQCI", section: "2DfZIQ" },
] as const;

export function DiscoverySidebar() {
  const route = useRoute();
  const enabled = useGamesDiscoveryEnabled();
  const games = enabled && route.name === "guild-discovery" && route.tab === "games";
  const apps = route.name === "guild-discovery" && route.tab === "apps";
  const servers = !apps && !games;
  function focusTab(event: KeyboardEvent<HTMLElement>) {
    const tabs = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    const index = Array.prototype.indexOf.call(tabs, event.target);
    if (index < 0) return;
    let next;
    switch (event.key) {
      case "Home": next = 0; break;
      case "End": next = tabs.length - 1; break;
      case "ArrowUp": next = (index + tabs.length - 1) % tabs.length; break;
      case "ArrowDown": next = (index + 1) % tabs.length; break;
      default: return;
    }
    event.preventDefault();
    tabs[next].focus();
  }
  return <section className="discovery-sidebar">
    <Text className="discovery-sidebarTitle" variant="body-lg/semibold" color="text-strong">{t("1KqYnl")}</Text>
    <nav role="tablist" aria-label={t("1KqYnl")} aria-orientation="vertical" onKeyDown={focusTab}>
      <button role="tab" aria-selected={apps} tabIndex={apps ? 0 : -1} onClick={() => openApps(apps ? { type: "home" } : undefined)}>
        <AppsIcon size="md" />{t("bGwCoR")}
      </button>
      <button role="tab" aria-selected={servers} tabIndex={servers ? 0 : -1} onClick={() => servers ? resetServerDiscovery() : navigate("/discovery/servers")}>
        <ServerIcon size="md" />{t("+Anbp9")}
      </button>
      {enabled && <button role="tab" aria-selected={games} tabIndex={games ? 0 : -1} onClick={() => games ? resetGamesSearch() : navigate("/discovery/games")}>
        <GameControllerIcon size="md" />{t("NTv8WZ")}
      </button>}
    </nav>
  </section>;
}

export function useTabLayout(hubs: boolean, searching: boolean, tabCount: number = serverTabs.length) {
  const measure = useRef<HTMLDivElement>(null);
  const locale = useLocale();
  const [layout, setLayout] = useState({ visible: tabCount, collapsed: false });
  useLayoutEffect(() => {
    const row = measure.current;
    if (!row || searching) return;
    function update() {
      if (!row) return;
      const widths = Array.from(row.children, (node) => node.getBoundingClientRect().width);
      const more = widths.pop() ?? 0;
      const available = row.clientWidth - 44;
      const total = widths.reduce((a, b) => a + b + 20, -20);
      const collapsed = !hubs && Math.round(available - 260 - total) < 20;
      const space = Math.round(available - (hubs ? 0 : collapsed ? 44 : 260));
      let visible = 0, used = 0;
      for (const width of widths) {
        const reserve = visible + 1 < widths.length ? more + 20 : 0;
        if (Math.round(used + width + reserve) >= space) break;
        used += width + 20;
        visible++;
      }
      setLayout((old) => old.visible === visible && old.collapsed === collapsed ? old : { visible, collapsed });
    }
    update();
    const observer = new ResizeObserver(update);
    observer.observe(row);
    for (const child of row.children) observer.observe(child);
    return () => observer.disconnect();
  }, [hubs, searching, locale, tabCount]);
  return { measure, ...layout };
}

export function DiscoveryHeader({ tab, submitted }: { tab: number; submitted?: string }) {
  const query = useServerDraft((s) => s.query);
  const reset = () => selectServerTab(tab);
  return <Header icon={<ServerIcon size="md" />} label={t("+Anbp9")} tab={tab}
    tabs={serverTabs.map((item) => ({ id: item.id, name: t(item.label) }))} hideSearch={tab === STUDENT_HUBS}
    query={query} setQuery={(value) => useServerDraft.setState({ query: value })} title={submitted && t("zHdzqW", { query: submitted })}
    onBack={reset} onClear={reset} onSelect={selectServerTab} onSubmit={submitServerSearch} />;
}

interface DiscoveryMenuProps<T extends string | number> {
  items: { id: T; name: string; count?: number }[];
  selected: T;
  onSelect: (id: T) => void;
  filterLabel?: string;
}

export function DiscoveryMenu<T extends string | number>({ items, selected, onSelect, filterLabel }: DiscoveryMenuProps<T>) {
  const locale = useLocale();
  const current = items.find((item) => item.id === selected);
  const label = filterLabel ?? t("riPnr0");
  return <Popout align="left" renderPopout={({ closePopout }) => <ContextMenu inline aria-label={label} onClose={closePopout}
    className={filterLabel ? "discovery-filterMenu" : undefined}
    items={items.map(({ id, name, count }) => ({ type: "item", id: String(id), label: name, subtext: count?.toLocaleString(locale),
      icon: id === selected ? CircleCheckIcon : undefined, action: () => onSelect(id) }))} />}>
    <button className={filterLabel ? "discovery-filterButton" : "discovery-more"} aria-haspopup="menu"
      aria-label={filterLabel} aria-description={filterLabel ? current?.name : undefined} data-selected={!!current}>
      {filterLabel ? <Text color="interactive-text-default" variant="body-sm/medium" lineClamp={1}>{current?.name}</Text> : t("UKOtz+")}
      <ChevronSmallDownIcon size="xs" />
    </button>
  </Popout>;
}

interface DirectoryHeaderProps {
  icon: ReactNode;
  label: string;
  tab: number;
  tabs: { id: number; name: string }[];
  hideSearch?: boolean;
  title?: string;
  onBack: () => void;
  onClear?: () => void;
  onSelect: (id: number) => void;
  onSubmit: (query: string) => void;
}

export function DirectoryHeader({ submitted, ...props }: DirectoryHeaderProps & { submitted?: string }) {
  const [query, setQuery] = useState(submitted ?? "");
  return <Header {...props} query={query} setQuery={setQuery} />;
}

function Header({ icon, label, tab, tabs, hideSearch = false, query, setQuery, title,
  onBack, onClear, onSelect, onSubmit }: DirectoryHeaderProps & { query: string; setQuery: (value: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const { measure, visible, collapsed } = useTabLayout(hideSearch, !!title, tabs.length);
  const floating = !title && collapsed;
  const showFloating = floating && (expanded || !!query.trim());
  const overflow = tabs.slice(visible);
  const clear = () => { setQuery(""); setExpanded(false); onClear?.(); };
  return <header className="discovery-header" data-search={!!title}>
    {title ? <>
      <button className="discovery-back" aria-label={t("13/7kX")} onClick={onBack}><ArrowLargeLeftIcon size="sm" /></button>
      <Text variant="heading-lg/semibold" color="text-strong" lineClamp={1}>{title}</Text>
    </> : <>
      {icon}
      <div className="discovery-measure" aria-hidden ref={measure}>
        {tabs.map((item) => <span key={item.id}>{item.name}</span>)}
        <span>{t("UKOtz+")}<ChevronSmallDownIcon size="xs" /></span>
      </div>
      <div className="discovery-tabs" inert={showFloating}>
        {visible > 0 && <TabBar aria-label={label} selected={String(tab)} onSelect={(id) => onSelect(Number(id))}
          items={tabs.slice(0, visible).map((item) => ({ id: String(item.id), label: item.name }))} />}
        {!!overflow.length && <DiscoveryMenu items={overflow} selected={tab} onSelect={onSelect} />}
      </div>
    </>}
    {!hideSearch && (floating && !showFloating ? <button className="discovery-magnifier" aria-label={t("5h0QOP")} onClick={() => setExpanded(true)}><MagnifyingGlassIcon size="sm" /></button> :
      <form role="search" data-floating={floating} onSubmit={(event) => { event.preventDefault(); onSubmit(query); }}
        onBlur={(event) => { if (!query.trim() && !event.currentTarget.contains(event.relatedTarget)) setExpanded(false); }}>
        <TextInput role="searchbox" value={query} size="sm" onChange={setQuery} autoFocus={floating} autoComplete="off"
          placeholder={t("5h0QOP")} aria-label={t("5h0QOP")} prefix={<MagnifyingGlassIcon size="sm" />}
          trailing={query ? <button type="button" className="discovery-clear wc-focus-ring" aria-label={t("VkKicb")} onClick={clear}>
            <XSmallIcon size="sm" />
          </button> : undefined} />
      </form>)}
  </header>;
}
