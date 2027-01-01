import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { Button, ContextMenu, Scroller, SearchBar, Text, TextBadge, Tooltip, openContextMenu } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import type { DirectoryApplication } from "@/discord/appDirectory";
import { mainActivitySupported } from "@/discord/mainActivity";
import { getLocale, t } from "@/i18n";
import { openContentLink } from "@/markdown/links";
import { launcherActivityLabel, useLauncherCatalog, useLauncherSearch, type LauncherItem, type LauncherSection } from "@/stores/launcherCatalog";
import { getCurrentUser } from "@/stores/user";
import { isDeveloperMode } from "@/stores/userSettings";
import { MakeYourOwn } from "@/views/conjure/ContextComposer";
import { AppBanner } from "@/views/discoverApps/AppBanner";
import { AppIcon } from "@/views/discoverApps/AppCard";
import { managementItems } from "@/views/menus/manageApp";
import { closeAppLauncher } from "./appLauncher";
import { copyText } from "@/views/menus/shared";
import type { SlashCommand } from "./autocomplete/commands";
import { builtinId, launcherSearch, type LauncherData } from "./launcherData";
import { BackButton } from "./LauncherHeader";
import { GhostSections, GhostTiles } from "./LauncherSkeletons";

const playable = (app: DirectoryApplication) => mainActivitySupported(app, getCurrentUser()?.nsfw_allowed);
type Open = (app: DirectoryApplication) => void;
type Section = LauncherSection & { icons?: boolean; listTitle?: string };

function context(event: MouseEvent, data: LauncherData) {
  const id = (event.target as Element).closest<HTMLElement>(".launchTile[data-application-id]")?.dataset.applicationId;
  if (!id || id === builtinId) return;
  const items = managementItems(data.groups.get(id), data.access?.channel.guild_id, data.revision, closeAppLauncher);
  if (isDeveloperMode()) items.push({ type: "item", id: "copy-id", label: t("+NP/b2"), action: () => copyText(id, t("eNjAah")) });
  if (items.length) openContextMenu(event, (close) => <ContextMenu onClose={close} aria-label={t("WkcHT9")} items={items} />);
}

function DevelopmentBadge() {
  return <Tooltip text={t("CfTySQ")}><span className="launchDevBadge" role="img">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M7.39 5.33h9.22l2.06 2.06v9.22l-2.06 2.06H7.39l-2.06-2.06V7.39Zm3.66 3H9.2a2.76 2.76 0 0 1-2.76 2.75v1.84a2.76 2.76 0 0 1 2.76 2.77h1.85A4.6 4.6 0 0 0 9.18 12a4.6 4.6 0 0 0 1.87-3.67Zm1.9 0A4.6 4.6 0 0 0 14.82 12a4.6 4.6 0 0 0-1.87 3.69h1.84a2.76 2.76 0 0 1 2.77-2.77v-1.84a2.76 2.76 0 0 1-2.77-2.75Z" />
    </svg>
  </span></Tooltip>;
}

function Tile({ item, look, open }: { item: LauncherItem; look: Section["look"] | "icon"; open: Open }) {
  const { app, image, teamCover, promoted, inDevelopment } = item;
  const [focused, setFocused] = useState(false);
  const banner = look === "large" || look === "medium";
  const activity = banner ? launcherActivityLabel(app, Date.now()) : undefined;
  useDeadline(activity?.next ?? Infinity);
  const label = activity?.key && t(activity.key);
  const promotion = promoted && look !== "icon" && t("/eVltv");
  const development = banner && inDevelopment && t("CfTySQ");
  const description = promotion || development || label ? [promotion, development, label].filter(Boolean).join(", ") : undefined;
  const button = <button type="button" className={`launchTile wc-focus-ring ${look}`} data-application-id={app.id}
    aria-label={t("zLhr9+", { applicationName: app.name, applicationDescription: app.description ?? "" }).trim()}
    onFocus={look === "large" ? () => setFocused(true) : undefined} onBlur={() => setFocused(false)}
    aria-description={description} onClick={() => open(app)}>
    {banner && (image ? <img className="apps-banner" src={image} alt="" /> :
      <AppBanner app={app} mode={look} focused={focused} teamCover={teamCover} />)}
    {banner && description && <span className="launchBannerBadges">
      {promotion && <TextBadge expressive>{promotion}</TextBadge>}
      {development && <DevelopmentBadge />}
      {label && <TextBadge>{label}</TextBadge>}
    </span>}
    {look === "icon" ? <AppIcon app={app} size={48} /> : <span className="launchTileDetails">
      <AppIcon app={app} size={banner ? 38 : 40} />
      <span className="launchTileText">
        <span><Text variant="heading-sm/semibold" color="text-strong" lineClamp={1}>{app.name}</Text>
          {!banner && promotion && <TextBadge expressive>{promotion}</TextBadge>}</span>
        <Text variant="body-sm/normal" color="text-subtle" lineClamp={1}>{app.description}</Text>
      </span>
    </span>}
  </button>;
  return look === "icon" ? <Tooltip text={app.name} labelChild={false}>{button}</Tooltip> : button;
}

function Heading({ title, expand, expanded }: { title: string; expand?: () => void; expanded?: boolean }) {
  return <div className="launchHeading"><Text variant="body-md/medium" color="text-strong">{title}</Text>
    {expand && <button type="button" className="wc-focus-ring body-md/medium" onClick={expand} aria-expanded={expanded} aria-label={t("bj/2kV", { title })}>
      {t(expanded ? "nPGLFQ" : "gVw57p")}
    </button>}
  </div>;
}

function Tiles({ section, open, limit }: { section: Section; open: Open; limit?: number }) {
  const look = section.icons && limit != null ? "icon" : section.look;
  const items = limit == null ? section.items : section.items.slice(0, limit);
  return <div className={`launchTiles ${look}`}>{items.map((item) => <Tile key={item.app.id} item={item} look={look} open={open} />)}</div>;
}

function Shelf({ section, open, expand, loading }: { section: Section; open: Open; expand(): void; loading: boolean }) {
  if (loading) return <section><Heading title={section.title} /><GhostTiles look={section.look} /></section>;
  if (!section.items.length) return null;
  const limit = section.icons ? 8 : section.look === "row" ? 4 : 6;
  return <section><Heading title={section.title} expand={section.items.length > limit ? expand : undefined} />
    <Tiles section={section} open={open} limit={limit} />
  </section>;
}

function SearchRow({ app, command, onClick }: { app: DirectoryApplication; command?: SlashCommand; onClick(): void }) {
  return <button type="button" className="launchTile row launchTileDetails wc-focus-ring" onClick={onClick} data-application-id={app.id}>
    <AppIcon app={app} size={40} />
    <span className="launchTileText">
      <Text variant="heading-sm/semibold" color="text-strong" lineClamp={1}>{command?.displayName ?? app.name}</Text>
      <Text variant="body-sm/normal" color="text-subtle" lineClamp={1}>{command?.description ?? app.description}</Text>
    </span>
    {command && <Text variant="body-sm/normal" color="text-subtle" className="launchTileSource">{app.name}</Text>}
  </button>;
}

function SearchGhosts({ voice }: { voice?: boolean }) {
  return <>
    {!voice && <section className="launchFound"><Heading title={t("0hKkS+")} /><GhostTiles look="row" count={6} /></section>}
    <section className="launchFound"><Heading title={t(voice ? "shUONg" : "PHjkRE")} /><GhostTiles look={voice ? "large" : "row"} count={6} /></section>
  </>;
}

function SearchResults({ results, loading, searching, voice, open, select }: {
  voice?: boolean;
  results: ReturnType<typeof launcherSearch>; loading: boolean; searching: boolean; open: Open; select(command: SlashCommand): void;
}) {
  const { apps, commands } = results;
  const count = commands.length + apps.length;
  const [expanded, setExpanded] = useState(false);
  if (loading) return <SearchGhosts voice={voice} />;
  if (!count && !searching) return <Status>{t(voice ? "Clu7Qh" : "LSNOYf")}</Status>;
  return <>
    {!!count && <span className="launchAnnouncement" role="status">{t("ZGVL3g", { count })}</span>}
    {!!commands.length && <section className="launchFound"><Heading title={t("0hKkS+")} expand={commands.length > 4 ? () => setExpanded(!expanded) : undefined} expanded={expanded} />
      <div className="launchTiles row">{(expanded ? commands : commands.slice(0, 4)).map(({ app, command }) =>
        <SearchRow key={`${command.root.id}:${command.name}`} app={app} command={command} onClick={() => select(command)} />)}</div>
    </section>}
    {(!!apps.length || searching) && <section className="launchFound"><Heading title={t(voice ? "shUONg" : "PHjkRE")} />
      {voice ? <Tiles section={{ id: "search", title: "", look: "large", items: apps.map((app) => ({ app })) }} open={open} /> :
        !!apps.length && <div className="launchTiles row">{apps.map((app) => <SearchRow key={app.id} app={app} onClick={() => open(app)} />)}</div>}
      {searching && <GhostTiles look={voice ? "large" : "row"} />}
    </section>}
  </>;
}

function Status({ children }: { children: string }) {
  return <Text className="launchStatus" role="status" variant="body-md/medium" color="text-muted">{children}</Text>;
}

function Help() {
  const url = `https://support-apps.discord.com/hc/${getLocale().toLowerCase()}/articles/26592957841303-How-to-Discover-and-Add-Apps`;
  return <div className="launchHelp">
    <div>
      <Text variant="heading-lg/semibold" color="text-strong">{t("kw8/Ec")}</Text>
      <Text variant="body-xs/normal">{t("GZoV1O")}</Text>
    </div>
    <Button aria-label={t("xx5Sug", { sectionTitle: t("kw8/Ec"), sectionBody: t("GZoV1O") })} onClick={() => openContentLink(url)}>{t("Ye51oT")}</Button>
  </div>;
}

export function LauncherHome({ data, voice, open, select, hidden }: { data: LauncherData; voice?: boolean; open: Open; select(command: SlashCommand): void; hidden: boolean }) {
  const guildId = data.access?.channel.guild_id;
  const { sections, activities, loading } = useLauncherCatalog(guildId, data.testMode, data.developers);
  const [query, setQuery] = useState("");
  const [delayed, setDelayed] = useState("");
  const [more, setMore] = useState<string>();
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const term = query.replace(/^\//, "");
  useEffect(() => {
    if (!term) { setDelayed(""); return; }
    const timer = setTimeout(() => setDelayed(term), 200);
    return () => clearTimeout(timer);
  }, [term]);
  const remote = useLauncherSearch(delayed === term ? term : "", guildId);
  const results = useMemo(() => {
    if (!query) return;
    const found = launcherSearch(data, term, activities, remote.apps);
    return voice ? { commands: [], apps: found.apps.filter(playable) } : found;
  }, [data, query, term, activities, remote.apps, voice]);
  const shelves = useMemo(() => {
    if (voice) return [
      { id: "recent", title: t("s+UQpc"), listTitle: t("2pFD8L"), look: "large", icons: true, items: data.recent.filter(playable).map((app) => ({ app })) },
      { id: "activities", title: t("shUONg"), look: "large", items: activities.map((app) => ({ app })) },
    ] satisfies Section[];
    const rows: Section[] = [{ id: "recent", title: t("s+UQpc"), look: "row", icons: true, items: data.recent.map((app) => ({ app })) }];
    if (guildId) rows.push({ id: "guild", title: t("KfkuGc"), look: "row", items: data.server.map((app) => ({ app })) });
    return rows.concat(sections);
  }, [data.recent, data.server, guildId, sections, voice, activities]);
  const bare = !loading && !data.loading && !shelves.some((section) => section.items.length);
  const list = more && shelves.find((section) => section.id === more && section.items.length);
  useEffect(() => { if (!hidden && !list) input.current?.focus(); }, [hidden, !!list]);
  function search(text: string) {
    setQuery(text);
    scroller.current?.scrollTo(0, 0);
  }
  return <>
    <div className="launchHome" hidden={hidden || !!list} onContextMenu={(event) => context(event, data)}>
      <div className="launchSearch">
        <SearchBar inputRef={input} query={query} onChange={search} placeholder={t(voice ? "pw+r5b" : "ziyFv2")} size="md" />
        {guildId && !hidden && !list && <MakeYourOwn guildId={guildId} closeSurface={closeAppLauncher} />}
      </div>
      <Scroller type="thin" fade ref={scroller} className="launchScroll" onScroll={(e) => {
        const node = e.currentTarget;
        if (remote.more && !remote.loading && node.scrollHeight - (node.clientHeight + node.scrollTop) < 340) remote.loadMore();
      }}>
        {results ? <SearchResults key={query} results={results} loading={data.loading} searching={delayed !== term || remote.loading}
          voice={voice} open={open} select={select} /> : <>
          {voice && data.developers && <Text className="launchShelfNote" variant="body-sm/normal">{t("tZ3FNs")}</Text>}
          {shelves.map((section) => <Shelf key={section.id} section={section} open={open} loading={data.loading && section.id === "guild"} expand={() => setMore(section.id)} />)}
          {loading && !voice && <GhostSections />}
          {data.developerError && <Text className="launchStatus" role="alert" variant="body-sm/normal" color="text-feedback-critical">{t("AlJyI+")}</Text>}
          {bare ? <Status>{t(voice ? "RL7Ncg" : "iKZctW")}</Status> : !voice && <Help />}
        </>}
      </Scroller>
    </div>
    {list && <section className="launchHome launchEnter" aria-label={t("iobNIB", { sectionTitle: list.listTitle ?? list.title })} hidden={hidden} onContextMenu={(event) => context(event, data)}>
      <div className="launchListHeading"><BackButton back={() => setMore(undefined)} /><Text variant="heading-sm/medium" color="text-strong">{list.listTitle ?? list.title}</Text></div>
      <Scroller type="thin" className="launchScroll launchList"><Tiles section={list} open={open} /></Scroller>
    </section>}
  </>;
}
