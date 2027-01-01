import { lazy, Suspense, useEffect, useRef, useState, type UIEvent } from "react";
import { useRoute } from "@/router";
import { useTabScroller } from "@/router/tabScroll";
import { useChannelTabs } from "@/router/channelTabs";
import { useGamesDiscoveryEnabled } from "@/stores/discovery";
import { Button, Heading, Scroller, Select, Spinner, Text } from "@/components/common";
import { t, tx, useLocale } from "@/i18n";
import { HubIcon } from "@/icons";
import { useGuilds } from "@/stores/guild";
import { ALL_SERVERS, STUDENT_HUBS, discoveryPage, filterServerSearch, loadDiscoveryCategories, loadDiscoveryServers, serverFacets, useServerDiscovery } from "@/stores/discoverServers";
import { StudentHubModal } from "@/views/guilds/StudentHubModal";
import locales from "@/views/settings/locales.json";
import { DiscoveryCard } from "./DiscoveryCard";
import { DiscoveryHeader, DiscoveryMenu, serverTabs } from "./DiscoveryHeader";
import "./discovery.css";

function StudentHubs({ loadId }: { loadId: string }) {
  const hubs = useGuilds().filter((guild) => guild.features.includes("HUB"));
  const [joining, setJoining] = useState(false);
  return <>
    {hubs.length > 0 && <Heading level={2} variant="heading-lg/semibold">{t("2DfZIQ")}</Heading>}
    <div className="discovery-grid">
      {hubs.map((guild) => <DiscoveryCard key={guild.id} guild={guild} loadId={loadId} hub />)}
      <div className="discovery-addHub">
        <div><HubIcon size="md" /></div>
        <Text variant="body-lg/semibold" color="text-strong">{t(hubs.length ? "hsSHh8" : "Wf6iij")}</Text>
        <Text variant="body-sm/normal">{t(hubs.length ? "FZ2J3Y" : "TvHcv6")}</Text>
        <Button fullWidth variant={hubs.length ? "secondary" : "success"} onClick={() => setJoining(true)}>{t(hubs.length ? "IyjHD9" : "KU/aN4")}</Button>
      </div>
    </div>
    <div className="discovery-hubDisclaimer">
      <Text variant="body-sm/medium">{t("O1k9XX")}</Text><Text variant="body-sm/medium">{t("FV5dvh")}</Text>
    </div>
    {joining && <StudentHubModal onClose={() => setJoining(false)} />}
  </>;
}

function categoryName(id: number, names?: Map<number, string>) {
  if (id === ALL_SERVERS) return t("Omu0fS");
  const tab = serverTabs.find((item) => item.id === id);
  return names?.get(id) ?? (tab && t(tab.label));
}

const languages = locales.filter(({ code }) => code !== "en-GB");
function SearchFilters() {
  const state = useServerDiscovery();
  const locale = useLocale();
  const { search, language, categories } = state;
  if (!search) return null;
  const options = [];
  for (const [id, count] of serverFacets(state)) {
    const name = categoryName(id, categories?.names);
    if (name) options.push({ id, name, count });
  }
  return <aside className="discovery-filters">
    <Select aria-label={t("Ng5cTK")} value={language ?? (locale === "en-GB" ? "en-US" : locale)}
      options={languages.map(({ code, name }) => ({ value: code, label: code === "en-US" ? t("LQLMGP") : name }))}
      onChange={(code) => filterServerSearch(search.category, code)} />
    <div className="discovery-categories">
      {options.map(({ id, name, count }) => <button key={id} aria-pressed={search.category === id} onClick={() => filterServerSearch(id)}>
        <Text tag="span" variant="body-sm/medium">{name}</Text><Text tag="span" variant="body-sm/normal" color="text-muted">{count.toLocaleString(locale)}</Text>
      </button>)}
    </div>
    <div className="discovery-categorySelect"><Text variant="body-sm/medium" color="text-subtle">{t("f09BQJ")}</Text>
      <DiscoveryMenu items={options} selected={search.category} onSelect={filterServerSearch} filterLabel={t("te+uYx")} />
    </div>
  </aside>;
}

function NoResults() {
  const { search, categories } = useServerDiscovery();
  const all = !search || search.category === ALL_SERVERS;
  return <div className="discovery-empty" role="status">
    <Heading variant="heading-xl/semibold">{all ? t("Ivw1Is") : t("+1WAFb", { categoryName: categoryName(search.category, categories?.names) })}</Heading>
    <Text variant="body-md/normal">{all ? t("aXvEjd") : tx("XLioqn", {
      $link: (children, key) => <button key={key} className="discovery-all" onClick={() => filterServerSearch(ALL_SERVERS)}>{children}</button>,
    })}</Text>
  </div>;
}

function Results({ loadId }: { loadId: string }) {
  const state = useServerDiscovery();
  const { search, tab, language, featured } = state;
  const page = discoveryPage(state);
  const more = !!search && page?.status === "ready" && page.offset < page.total;
  const next = useRef<HTMLDivElement>(null);
  useEffect(() => { void loadDiscoveryServers(); }, [tab, search, language, featured]);
  useEffect(() => {
    if (!more || !next.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) void loadDiscoveryServers("more");
    }, { root: next.current.closest(".discovery-scroller"), rootMargin: "0px 0px 240px" });
    observer.observe(next.current);
    return () => observer.disconnect();
  }, [more, page?.offset]);
  const loading = !page || page.status === "loading";
  return <>
    <div className="discovery-grid" aria-busy={loading} aria-label={loading ? t("pfChQr") : undefined}>
      {loading && !search ? Array.from({ length: 30 }, (_, i) => <div key={i} className="discovery-loadingCard" aria-hidden />)
        : page && Array.from(page.guilds.values(), (guild) => <DiscoveryCard key={guild.id} guild={guild} loadId={loadId} />)}
    </div>
    <div className="discovery-status" aria-live="polite" ref={next}>
      {loading && search && <Spinner aria-label={t("pfChQr")} />}
      {page?.status === "error" && <><Text color="text-feedback-critical" role="alert">{t("+XstB0")}</Text>
        <Button variant="secondary" onClick={() => void loadDiscoveryServers("retry")}>{t("hxmQ/e")}</Button></>}
      {page?.status === "ready" && !page.guilds.size && <NoResults />}
      {more && <Button variant="secondary" onClick={() => void loadDiscoveryServers("more")}>{t("ZDRyuq")}</Button>}
    </div>
  </>;
}

function restoreDiscoveryScroll(node: HTMLDivElement | null) {
  if (!node) return;
  node.parentElement?.style.removeProperty("--discovery-scroll");
  const state = useServerDiscovery.getState();
  if (state.search) node.scrollTop = discoveryPage(state)?.scrollTop ?? 0;
}

function trackDiscoveryScroll({ currentTarget }: UIEvent<HTMLDivElement>) {
  const state = useServerDiscovery.getState();
  if (state.search) {
    const page = discoveryPage(state);
    if (page) page.scrollTop = currentTarget.scrollTop;
  } else {
    currentTarget.parentElement?.style.setProperty("--discovery-scroll", String(Math.min(1, currentTarget.scrollTop / 100)));
  }
}

export function DiscoveryPage() {
  const route = useRoute();
  const enabled = useGamesDiscoveryEnabled();
  return <section className="shell-discover">
    <Suspense fallback={<Spinner />}>
      {route.name === "guild-discovery" && route.tab === "apps" ? <DiscoverApps view={route.view} />
        : enabled && route.name === "guild-discovery" && route.tab === "games" ? <DiscoverGames /> : <DiscoverServers />}
    </Suspense>
  </section>;
}

const DiscoverApps = lazy(() => import("@/views/discoverApps"));
const DiscoverGames = lazy(() => import("@/views/discoverGames"));

function DiscoverServers() {
  const { tab, search, language, featured, resetKey } = useServerDiscovery();
  const scroller = useTabScroller(search ? null : `${resetKey}:${tab}`);
  const tabbed = useChannelTabs((s) => !!s.treatment);
  const locale = useLocale();
  const [loadId] = useState(() => crypto.randomUUID().replaceAll("-", ""));
  const selected = serverTabs.find((item) => item.id === tab) ?? serverTabs[0];
  useEffect(() => { void loadDiscoveryCategories(locale); }, [locale, featured]);
  return <>
    <DiscoveryHeader key={`${resetKey}:${search?.query ?? ""}`} tab={tab} submitted={search?.query} />
    <Scroller key={search ? `${search.query}:${search.category}:${language}` : `${resetKey}:${tab}`} type="auto" className="discovery-scroller"
      onScroll={trackDiscoveryScroll} ref={!tabbed || search ? restoreDiscoveryScroll : scroller}>
      {search ? <div className="discovery-searchLayout"><SearchFilters /><div><Results loadId={loadId} /></div></div> : <>
        <div className="discovery-hero"><div>
          <h1 className="display-lg">{t(selected.title)}</h1>
          <Text variant="body-md/medium" color="text-muted">{t(selected.description)}</Text>
        </div></div>
        <div className="discovery-content">
          {tab === STUDENT_HUBS ? <StudentHubs loadId={loadId} /> : <>
            <h2>{t(selected.section)}</h2><Results loadId={loadId} />
          </>}
        </div>
      </>}
    </Scroller>
  </>;
}
