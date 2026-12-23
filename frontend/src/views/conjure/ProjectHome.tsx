import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Avatar, Popout, Scroller, SearchBar, Spinner, Text, Tooltip, cx } from "@/components/common";
import { Button } from "@/components/common/Button";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import {
  AppsIcon, ArrowLargeDownIcon, ArrowLargeUpIcon, GameControllerIcon, GridSquareIcon, ListViewIcon,
  PencilIcon, RobotIcon, ShieldIcon, WidgetsIcon,
} from "@/icons";
import { isMock, proxied } from "@/platform/native";
import { useAccess } from "@/stores/channelAccess";
import { readJSON, writeJSON } from "@/stores/core";
import { useGuildStore } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { userAvatarURL } from "@/utils/cdn";
import { UserPopout } from "@/views/profile/UserPopout";
import { hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { HomeComposer, type PromptWriter } from "./HomeComposer";
import { ProjectActions, projectContext } from "./ProjectActions";
import { ProjectIcon } from "./ProjectList";
import {
  canCreateProject, canUseProjects, isCurrentProject, openProject, openProjectHome, projectGuild, useProjects, type Project,
} from "./projects";
import "./projectHome.css";

const featured = [
  ["server-calendar", AppsIcon, "Zx7B6B", "qbaf5O", "vo1ZBs"],
  ["cowboy-chat-bot", RobotIcon, "dLyihE", "i0y7Ld", "Hddwvt"],
  ["library-voice-channel", GameControllerIcon, "e8Jbz3", "vYjIS6", "4pASEG"],
  ["flappy-discord", GameControllerIcon, "Tbag5k", "gtX7tS", "Sfa50+"],
  ["no-yelling", ShieldIcon, "5XJ55E", "H8fuGK", "XuiHpi"],
  ["what-should-we-play", AppsIcon, "7KvZ91", "tZv5cM", "qd87yI"],
  ["squad-finder", AppsIcon, "L+nlQC", "Y/453A", "nHQ0Ve"],
  ["quote-bot", RobotIcon, "62+EII", "7Bmvti", "gVkSzs"],
  ["link-guard", ShieldIcon, "M+358g", "Nj8nah", "vMA5Ft"],
  ["game-shelf", WidgetsIcon, "9hOKkm", "a7XuBF", "XjxQh4"],
] as const;

const serverIdeas = [
  ["raid-calendar", AppsIcon, "mOE912", "OfEy3v", "xsTuCw", "0da80174cfb077d1"],
  ["living-room", GameControllerIcon, "UfzXr8", "EZpPEJ", "f0YB6D", "223526fa2aba438e"],
  ["trade-board", AppsIcon, "SxwHc1", "qlejzt", "BpkAF+", "5376689c2c66db14"],
  ["whiteboard", AppsIcon, "GFRkzJ", "58LkUN", "uck/aT", "0bdd7f26e3f4aaee"],
  ["trivia-night", GameControllerIcon, "ByPV+N", "3UWUhJ", "rrVzne", "1d5ba0c176f722a6"],
  ["welcome-bot", RobotIcon, "v4tL2t", "jECaHi", "wceBjN", "d0fbea9967acbe81"],
] as const;
const profileIdeas = [
  ["aram-stats", WidgetsIcon, "XGQDYL", "OBVYt5", "ulVD6M", "117acaa3d70dbb9b"],
  ["now-playing", WidgetsIcon, "RYM9QN", "noKieE", "gWrGNN", "646ee385ee6f2531"],
  ["game-shelf", WidgetsIcon, "Iuyc6n", "f37V39", "04ZHMv", "2e342380accdf348"],
  ["pixel-pet", WidgetsIcon, "uz+ATH", "kIXS3t", "w8rxXq", "c992f9ed52d6632b"],
  ["countdown", WidgetsIcon, "W+Cygn", "N3kq6h", "YGLACB", "d2e8eff3436bb13f"],
  ["about-me", WidgetsIcon, "Pn5qu8", "oaXmIL", "s00jt/", "21730c60a9ff2770"],
] as const;

function Cover({ seed, started = true, children }: { seed: string; started?: boolean; children?: ReactNode }) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) hash = Math.imul(hash ^ seed.charCodeAt(i), 0x1000193);
  return <div className="cjHomeCover" data-tint={started ? hash & 7 : undefined} data-pattern={(hash >>> 3) & 3}>{children}</div>;
}

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  const id = useId();
  return <section className="cjHomeSection" aria-labelledby={id}>
    <h2 className="body-sm/medium" id={id} aria-label={count == null ? undefined : t("HVQMYw", { title, count })}>
      {count == null ? title : t("zwEdDv", { title, count })}
    </h2>
    {children}
  </section>;
}

export function Featured({ columns, fill, target }: { columns: number; fill?: (text: string) => void; target?: "server" | "profile" }) {
  const ideas = target === "server" ? serverIdeas : target === "profile" ? profileIdeas : featured;
  const section = <Section title={t(target === "server" ? "vmpPbl" : target === "profile" ? "ITrkmL" : "sJEboV")}>
      <ul className="cjHomeGrid">
        {ideas.slice(0, columns * 2).map(([id, Icon, name, short, prompt, art]) => (
          <li key={id} className="cjHomeTile">
            <Cover seed={id}>
              {art && !isMock && <img alt="" draggable={false} src={proxied(`https://discord.com/assets/${art}.svg`)}
                onError={event => { event.currentTarget.hidden = true; }} />}
              {fill && <div className="cjHomeCopy"><Button size="small" onClick={() => fill(t(prompt))}>{t("6CQjTy")}</Button></div>}
            </Cover>
            <div className="cjHomeDetails">
              <span className="cjHomeCategory"><Icon size="md" /></span>
              <div className="cjHomeBody">
                <Text variant="body-md/medium" lineClamp={1}>{t(name)}</Text>
                <Text variant="body-xs/normal" color="text-subtle" lineClamp={2}>{t(short)}</Text>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </Section>;
  return target ? section : <div className="cjHomeCard cjHomeFeatured">{section}</div>;
}

function updatedLabel(updated?: string) {
  if (!updated) return null;
  const seconds = (Date.now() - Date.parse(updated)) / 1000;
  if (!Number.isFinite(seconds)) return null;
  if (seconds < 3600) return t("GqQ/Y9", { minutes: Math.max(1, Math.floor(seconds / 60)) });
  if (seconds < 86400) return t("c5zfWZ", { hours: Math.floor(seconds / 3600) });
  if (seconds < 604800) return t("amjnaI", { days: Math.floor(seconds / 86400) });
  if (seconds < 2592000) return t("ArVv/D", { weeks: Math.floor(seconds / 604800) });
  if (seconds < 31104000) return t("SoON3V", { months: Math.floor(seconds / 2592000) });
  return t("12B3Re", { years: Math.floor(seconds / 31104000) });
}

function Caption({ project, guildId }: { project: Project; guildId?: string }) {
  const owner = useUserStore(s => guildId && !project.running ? s.users.get(project.owner_user_id) : undefined);
  const hide = useStreamerMode(hideInstantInvites);
  if (project.running) return <div className="body-xs/normal">{t("Y8pS+n")}</div>;
  const time = updatedLabel(project.updated_at);
  const display = owner?.global_name ?? owner?.username ?? "";
  const name = hide ? redactInvites(display) : display;
  if (!owner && !time) return null;
  return <div className="cjHomeCaption body-xs/normal">
    {time && <time dateTime={project.updated_at}>{time}</time>}
    {owner && <Popout position="right" renderPopout={({ closePopout }) => <UserPopout userId={owner.id} guildId={guildId} onClose={closePopout} />}>
      <button className="cjHomeOwner" type="button" aria-label={t("8yRya1", { name })}>
        <Avatar size={16} src={userAvatarURL(owner, false, 32)} aria-hidden />
        <span className="cjHomeEllipsis">{name}</span>
      </button>
    </Popout>}
  </div>;
}

type View = "grid" | "list";
interface Layout {
  guildId?: string;
  view: View;
  columns: number;
}

function ProjectCard({ project, view, guildId }: Pick<Layout, "view" | "guildId"> & { project: Project }) {
  const hide = useStreamerMode(hideInstantInvites);
  const name = hide ? redactInvites(project.name) : project.name;
  const draft = project.supported_surfaces.length === 0 && !project.running && (
    <span className="cjHomeDraft body-xs/medium"><PencilIcon size="xxs" />{t("CSAaT0")}</span>
  );
  return <li className="cjHomeTile cjHomeProject" data-unread={project.unread} onContextMenu={event => projectContext(event, project)}>
    {view === "grid" && <Cover seed={project.id} started={!!(project.supported_surfaces.length || project.preview_supported_surfaces.length)}>{draft}</Cover>}
    <div className="cjHomeDetails">
      <div className="cjHomeIcon">
        <ProjectIcon project={project} size={40} />
        {project.running ? <Spinner type="spinningCircle" className="cjHomeRunning" aria-label={t("Y8pS+n")} /> :
          project.unread && <span className="cjHomeUnread" role="img" title={t("N+3Pzk")} aria-label={t("N+3Pzk")} />}
      </div>
      <div className="cjHomeBody">
        <button type="button" className="cjHomeSelect body-md/medium" onClick={() => { if (isCurrentProject(project)) openProject(project); }}>
          <span className="cjHomeEllipsis">{name}</span>{view === "list" && draft}
        </button>
        <Caption project={project} guildId={guildId} />
      </div>
      <div className="cjHomeAction"><ProjectActions project={project} /></div>
    </div>
  </li>;
}

function Group({ title, rows, view, columns, guildId, search }: Layout & { title: string; rows: Project[]; search?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);
  const grid = view === "grid";
  const limit = grid ? 2 * columns : 5;
  const more = !search && rows.length > limit;
  const collapsed = more && !expanded;
  useLayoutEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    if (expanded) list.current?.children[limit]?.querySelector<HTMLButtonElement>(".cjHomeSelect")?.focus();
    else toggle.current?.focus();
  }, [expanded, limit]);
  if (!rows.length) return null;
  const Arrow = expanded ? ArrowLargeUpIcon : ArrowLargeDownIcon;
  return <Section title={title} count={rows.length}>
    <ul className={grid ? "cjHomeGrid" : "cjHomeList"} ref={list}>
      {(collapsed ? rows.slice(0, limit) : rows).map(project => <ProjectCard key={project.id} project={project} view={view} guildId={guildId} />)}
    </ul>
    {more && <div className={cx("cjHomeMore", collapsed && grid && "cjHomePeek")}>
      {collapsed && grid && <div className="cjHomeGrid" aria-hidden="true">
        {rows.slice(limit, limit + columns).map(p => <div key={p.id} className="cjHomeTile"><Cover seed={p.id} started={!!(p.supported_surfaces.length || p.preview_supported_surfaces.length)} /></div>)}
      </div>}
      <button type="button" className="cjHomeExpand body-sm/medium" ref={toggle} aria-expanded={expanded} onClick={() => {
        moveFocus.current = true;
        setExpanded(!expanded);
      }}>
        <span><Arrow size="refresh_sm" /></span>{expanded ? t("K9LBt7") : t("RnfkKs")}
      </button>
    </div>}
  </Section>;
}

interface Space {
  account: string;
  guildId?: string;
  server: string;
  columns: number;
}

const viewsKey = "conjureHomeProjectViews";
type Views = Record<string, Record<string, View>>;

function Library({ account, guildId, server, columns }: Space) {
  const { rows, status, retry } = useProjects(guildId);
  const scope = guildId ?? "@me";
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>(() => readJSON<Views>(viewsKey, {})?.[account]?.[scope] === "list" ? "list" : "grid");
  const hide = useStreamerMode(hideInstantInvites);
  const { participating, shared } = useMemo(() => {
    const participating: Project[] = [];
    const shared: Project[] = [];
    for (const project of rows) {
      if (guildId) {
        if (projectGuild(project) === guildId) (project.owned || project.participating ? participating : shared).push(project);
      } else if (project.owned && !projectGuild(project)) participating.push(project);
    }
    return { participating, shared };
  }, [guildId, rows]);
  if (!participating.length && !shared.length) {
    if (status === "success") return null;
    return <div className="cjHomeCard cjHomeFetch" role="status">
      {status === "loading" ? <Spinner /> : <>
        <Text variant="body-sm/normal" color="text-muted">{t("DJAPMO")}</Text>
        <Button size="small" variant="secondary" onClick={retry}>{t("WFJ/vb")}</Button>
      </>}
    </div>;
  }
  function select(next: View) {
    if (view === next || getCurrentUserId() !== account) return;
    setView(next);
    const views = readJSON<Views>(viewsKey, {}) ?? {};
    writeJSON(viewsKey, { ...views, [account]: { ...views[account], [scope]: next } });
  }
  const layout = { view, columns, guildId };
  const title = !guildId ? t("w9wAEy") : server ? t("VwhCK/", { server }) : t("edgGBJ");
  const needle = query.trim().toLocaleLowerCase();
  const results = needle ? [...participating, ...shared].filter(p => (hide ? redactInvites(p.name) : p.name).toLocaleLowerCase().includes(needle)) : null;
  return <div className="cjHomeCard cjHomeLibrary" data-view={view}>
    <div className="cjHomeToolbar">
      <div className="cjHomeSearch">
        <SearchBar query={query} onChange={value => setQuery(hide ? redactInvites(value) : value)} size="md" placeholder={t("2y8sUh")} aria-label={t("3o+t2r")} />
      </div>
      <div className="cjHomeViews" role="group" aria-label={t("nKIWDQ")}>
        <Tooltip text={t("jHWBqa")}><button type="button" aria-label={t("jHWBqa")} aria-pressed={view === "grid"} onClick={() => select("grid")}><GridSquareIcon size="refresh_sm" /></button></Tooltip>
        <Tooltip text={t("iGLR7p")}><button type="button" aria-label={t("iGLR7p")} aria-pressed={view === "list"} onClick={() => select("list")}><ListViewIcon size="refresh_sm" /></button></Tooltip>
      </div>
    </div>
    {results ? results.length ? <Group {...layout} title={t("wzcPrM")} rows={results} search /> :
      <Text role="status" variant="body-sm/normal" color="text-subtle" className="cjHomeInset">{t("X37fkR")}</Text> : <div className="cjHomeSections">
      <Group {...layout} title={title} rows={participating} />
      {!!participating.length && !!shared.length && <div className="cjHomeDivider" />}
      <Group {...layout} title={t("0A2hXa")} rows={shared} />
    </div>}
  </div>;
}

function Home({ guildId, account, server }: Omit<Space, "columns">) {
  const main = useRef<HTMLElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const prompt = useRef<PromptWriter>(null);
  const reduced = useReducedMotion();
  const create = useAccess(() => canCreateProject(guildId));
  const [columns, setColumns] = useState(4);
  useLayoutEffect(() => {
    const node = main.current;
    if (!node) return;
    function resize(width: number) {
      setColumns(width >= 1600 ? 5 : width >= 1200 ? 4 : width >= 900 ? 3 : width >= 560 ? 2 : 1);
    }
    resize(node.clientWidth);
    const observer = new ResizeObserver(([entry]) => resize(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  function fill(text: string) {
    if (getCurrentUserId() !== account || !canCreateProject(guildId)) return;
    prompt.current?.fill(text);
    scroll.current?.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  }
  return <main className="cjHome" ref={main} style={{ "--cj-columns": columns } as CSSProperties}
    onDragOver={event => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
    onDrop={event => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      event.stopPropagation();
      prompt.current?.drop();
    }}>
    <Scroller ref={scroll} className="cjHomeScroll">
      <div className="cjHomeContent">
        <header className="cjHomeNarrow cjHomeInset cjHomeHeader">
          <h1 className="nitro-md">{guildId ? <>{t("t5Ls6/")} <span>{server}</span></> : t("ykCgos")}</h1>
          <Text color="text-strong" variant="body-md/normal">{guildId ? t("pSeyOn") : t("uCQOro")}</Text>
        </header>
        {create ? <HomeComposer ref={prompt} account={account} guildId={guildId} reduced={reduced} /> : guildId && <div className="cjHomeNarrow cjHomeInset cjHomeComposer">
          <Text>{t("+aodaP")}</Text>
          {canCreateProject() && <Button onClick={() => openProjectHome(undefined, true)}>{t("q5uYqG")}</Button>}
        </div>}
        <Library account={account} guildId={guildId} server={server} columns={columns} />
        <Featured columns={columns} fill={create ? fill : undefined} />
      </div>
    </Scroller>
  </main>;
}

export function ProjectHome({ guildId }: { guildId?: string }) {
  const account = useUserStore(s => s.currentUserId);
  const generation = useLurkingStore(s => s.generation);
  const server = useGuildStore(s => guildId ? s.guilds.get(guildId)?.name ?? "" : "");
  const hide = useStreamerMode(hideInstantInvites);
  if (!account || !canUseProjects(guildId)) return null;
  return <Home key={`${account}:${generation}:${guildId ?? "@me"}:${hide}`} account={account} guildId={guildId} server={hide ? redactInvites(server) : server} />;
}
