import { memo, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { Button, Popout, Scroller, SearchBar, Spinner, Text, Tooltip, cx, useFocusLock } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import {
  AppsIcon, ChevronSmallDownIcon, ChevronSmallRightIcon, FileUpIcon, MagicWandIcon, MaximizeIcon, PencilIcon,
  PinUprightIcon, PlusLargeIcon, PlusMediumIcon, PlusSmallIcon, UserIcon,
} from "@/icons";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";
import { useAccess } from "@/stores/channelAccess";
import { useGuild } from "@/stores/guild";
import { useMember } from "@/stores/member";
import { useUser } from "@/stores/user";
import { setting, useUserSetting } from "@/stores/userSettings";
import { applicationIconURL, displayAvatarURL, guildIconURL } from "@/utils/cdn";
import { userName } from "@/utils/names";
import { guildAcronym } from "@/views/guilds/ordering";
import { UserPopout } from "@/views/profile/UserPopout";
import { ProjectActions, projectContext } from "./ProjectActions";
import { useActiveProjectIds, useProjectGroup, useProjectGroups, useProjectScroll, useProjectText } from "./projectListState";
import {
  canCreateProject, isCurrentProject, openProject, openProjectHome, openProjectImport, projectGuild, setConjurePinned,
  useConjurePinned, useProjects, type Project,
} from "./projects";
import "./projectList.css";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function ProjectIcon({ project, size = 24 }: { project: Project; size?: number }) {
  const id = project.preview_application_id ?? project.application_id;
  const icon = useApplications(() => id ? getApplication(id)?.icon : undefined);
  const text = useProjectText();
  const [failed, setFailed] = useState<string>();
  const tile = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = tile.current;
    if (!node || !id || getApplication(id) || failed === id) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      if (isCurrentProject(project)) void loadApplication(id).catch(() => setFailed(id));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [project, id, failed]);
  const frame = { width: size, height: size, borderRadius: size / 4 };
  const src = id && icon ? applicationIconURL(id, icon, size) : undefined;
  if (src && src !== failed) {
    return <img className="conjure-project-icon" style={frame} src={src} alt="" onError={() => setFailed(src)} />;
  }
  const seed = project.application_id ?? id ?? project.id;
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  const name = text(project.name).replace(/^[\s\p{Cf}]+/u, "");
  const initial = graphemes.segment(name).containing(0)?.segment.toLocaleUpperCase();
  const glyph = Math.round(size * .6);
  return <span ref={tile} aria-hidden className="conjure-project-icon" data-tile={hash % 9} style={{ ...frame, fontSize: size / 2 }}>
    {initial && !/^\p{M}/u.test(initial) ? initial : <AppsIcon size="custom" width={glyph} height={glyph} color="currentColor" />}
  </span>;
}

function ServerIcon({ guild, size }: { guild: Guild; size: 16 | 20 }) {
  const text = useProjectText();
  const url = guildIconURL(guild, size);
  const frame = { width: size, height: size, borderRadius: size === 16 ? 4 : 6 };
  if (url) return <img className="conjure-server-icon" src={url} style={frame} alt="" />;
  const initials = guildAcronym(text(guild.name));
  const sizes = size === 16 ? [10, 10, 8, 6, 6] : [12, 12, 10, 10, 8, 6];
  return <span className="conjure-server-icon" aria-hidden style={{ ...frame, fontSize: sizes[initials.length] ?? 4 }}>{initials}</span>;
}

function projectAge(updatedAt: string | undefined) {
  if (!updatedAt) return null;
  const seconds = (Date.now() - Date.parse(updatedAt)) / 1000;
  if (!Number.isFinite(seconds)) return null;
  if (seconds < 3600) return t("GqQ/Y9", { minutes: Math.max(1, Math.floor(seconds / 60)) });
  if (seconds < 86400) return t("c5zfWZ", { hours: Math.floor(seconds / 3600) });
  if (seconds < 604800) return t("amjnaI", { days: Math.floor(seconds / 86400) });
  if (seconds < 2592000) return t("ArVv/D", { weeks: Math.floor(seconds / 604800) });
  if (seconds < 31104000) return t("SoON3V", { months: Math.floor(seconds / 2592000) });
  return t("12B3Re", { years: Math.floor(seconds / 31104000) });
}

function ProjectCaption({ project, showServer }: { project: Project; showServer: boolean }) {
  const guildId = projectGuild(project);
  const guild = useGuild(showServer ? guildId : null);
  const owner = useUser(project.owned && !guildId ? null : project.owner_user_id);
  const member = useMember(project.guild_id, owner?.id);
  const text = useProjectText();
  const age = projectAge(project.updated_at);
  const name = text(userName(owner));
  if (!age && !owner && !(showServer && guildId)) return null;
  return <div className="conjure-project-caption body-xs/normal">
    {age && <time dateTime={project.updated_at}>{age}</time>}
    {owner && <>
      {age && <span className="conjure-caption-dot" />}
      <Popout position="right" renderPopout={({ closePopout }) => <UserPopout userId={owner.id} guildId={project.guild_id} onClose={closePopout} />}>
        <button type="button" className="conjure-project-owner wc-focus-ring body-xs/normal" aria-label={t("8yRya1", { name })}>
          <img width={16} height={16} src={displayAvatarURL(owner, member, project.guild_id, false, 16)} alt="" />
          <span className="lineClamp1">{name}</span>
        </button>
      </Popout>
    </>}
    {showServer && guildId && <>
      {(age || owner) && <span className="conjure-caption-dot" />}
      {guild && <ServerIcon guild={guild} size={16} />}
      <span className="conjure-caption-server lineClamp1">{guild ? text(guild.name) : t("6bhivN")}</span>
    </>}
  </div>;
}

const ProjectRow = memo(function ProjectRow({ project, selected, showServer, close }: {
  project: Project; selected: boolean; showServer: boolean; close?: () => void;
}) {
  const text = useProjectText();
  const caption = useId();
  const { running } = project;
  const unread = useUserSetting(() => project.unread && setting("conjure", "projects", project.id, "muted") !== true);
  const activity = running ? t("Y8pS+n") : unread ? t("N+3Pzk") : null;
  function select() {
    openProject(project);
    close?.();
  }
  return <li className={cx("conjure-project-row", selected && "is-selected", unread && "is-unread")}>
    <span className={cx("conjure-project-plate", activity && "has-status")}><ProjectIcon project={project} size={40} /></span>
    <div className="conjure-project-body">
      <button type="button" className="conjure-project-open" aria-current={selected ? "page" : undefined}
        aria-describedby={running ? undefined : caption} data-list-item-id={close ? `conjure-title-bar-popover-${project.id}` : undefined}
        onClick={select} onContextMenu={(event) => projectContext(event, project)}>
        <span className={cx("lineClamp1 body-md/medium", running && "conjure-working")}>{text(project.name)}</span>
        {!running && !project.supported_surfaces.length && <span className="conjure-draft body-xs/medium">
          <PencilIcon size="xxs" color="currentColor" />{t("CSAaT0")}
        </span>}
        {activity && <Tooltip text={activity} labelChild={false}>
          <span aria-hidden className="conjure-project-status"><span className={running ? "conjure-progress" : "conjure-unread"} /></span>
        </Tooltip>}
        {(running || unread) && <span className="hiddenVisually">{running && t("Y8pS+n")}{running && unread && ", "}{unread && t("N+3Pzk")}</span>}
      </button>
      {running ? <span className="conjure-working body-xs/normal" aria-hidden>{t("Y8pS+n")}</span>
        : <div id={caption} className="conjure-caption-slot"><ProjectCaption project={project} showServer={showServer} /></div>}
    </div>
    <div className="conjure-row-actions"><ProjectActions project={project} /></div>
  </li>;
});

const PAGE_SIZE = 5;
interface ListProps {
  projects: readonly Project[];
  projectId?: string;
  close?: () => void;
}

function ProjectRows({ projects, projectId, close, showServer = false }: ListProps & { showServer?: boolean }) {
  const list = useRef<HTMLUListElement>(null);
  const [all, setAll] = useState(false);
  const more = close && !all && projects.length > PAGE_SIZE;
  useLayoutEffect(() => {
    if (!all) return;
    const next = list.current?.children[PAGE_SIZE]?.querySelector<HTMLButtonElement>(".conjure-project-open");
    if (!next) return;
    next.focus();
    const frame = requestAnimationFrame(() => {
      if (next.isConnected && document.activeElement === document.body) next.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [all]);
  if (!projects.length) return null;
  return <>
    <ul className="conjure-project-rows" ref={list}>
      {(more ? projects.slice(0, PAGE_SIZE) : projects).map((project) => <ProjectRow key={project.id} project={project}
        selected={project.id === projectId} close={close} showServer={showServer} />)}
    </ul>
    {more && <button className="conjure-nav-row conjure-show-all body-md/medium wc-focus-ring" type="button" aria-expanded={false} onClick={() => setAll(true)}>
      <ChevronSmallDownIcon size="sm" color="currentColor" />{t("RnfkKs")}
    </button>}
  </>;
}

function GroupAdd({ guild, title, close }: { guild?: Guild; title: string; close: () => void }) {
  const allowed = useAccess(() => canCreateProject(guild?.id));
  if (!allowed) return null;
  const label = guild ? t("xHB9JN", { name: title }) : t("34+ZcS");
  return <Tooltip text={label}>
    <button type="button" className="conjure-group-add wc-focus-ring" aria-label={label}
      onClick={() => { close(); openProjectHome(guild?.id, true); }}>
      <PlusLargeIcon size="xs" color="currentColor" />
    </button>
  </Tooltip>;
}

interface GroupProps extends ListProps {
  groupKey: string;
  searching: boolean;
  collaborating?: readonly Project[];
}

function ProjectGroup({ groupKey, searching, projects, collaborating, close, projectId }: GroupProps) {
  const id = useId();
  const personal = groupKey === "personal", nested = groupKey === "collaborating";
  const guild = useGuild(personal || nested ? null : groupKey);
  const text = useProjectText();
  const title = personal ? t("FVmAxT") : nested ? t("dOfCq0") : guild ? text(guild.name) : t("6bhivN");
  const { collapsed, toggle } = useProjectGroup(groupKey, searching);
  const Chevron = collapsed ? ChevronSmallRightIcon : ChevronSmallDownIcon;
  const peek = collapsed && projectId ? projects.find((project) => project.id === projectId) : undefined;
  const activity = useUserSetting(() => {
    if (!collapsed) return null;
    let unread = false;
    for (const project of projects) {
      if ((!project.running && !project.unread) || setting("conjure", "projects", project.id, "muted") === true) continue;
      if (project.running) return "working";
      unread = true;
    }
    return unread ? "unread" : null;
  });
  return <section className={cx("conjure-project-group", nested && "conjure-collaborating")} aria-label={title}>
    <div className="conjure-group-header">
      <h3><button type="button" className="conjure-group-toggle body-sm/medium wc-focus-ring" aria-expanded={!collapsed} aria-controls={id} onClick={toggle}>
        {personal && close && <span className="conjure-group-icon"><UserIcon size="xs" color="currentColor" /></span>}
        {guild && <ServerIcon guild={guild} size={20} />}
        <span className="lineClamp1">{title}</span><Chevron size="xs" color="currentColor" />
      </button></h3>
      {activity && <span className="conjure-group-status" role="img" aria-label={activity === "working" ? t("Y8pS+n") : t("N+3Pzk")}>
        <span className={activity === "working" ? "conjure-progress" : "conjure-unread"} />
      </span>}
      {close && (personal || guild) && <GroupAdd guild={guild} title={title} close={close} />}
    </div>
    <div id={id} className="conjure-group-body" hidden={collapsed && !peek}>
      {collapsed ? peek && <ProjectRows projects={[peek]} projectId={projectId} /> : <>
        <ProjectRows projects={projects} projectId={projectId} close={close} />
        {!!collaborating?.length && <ProjectGroup groupKey="collaborating" searching={searching} projects={collaborating} close={close} />}
      </>}
    </div>
  </section>;
}

interface SectionProps {
  rows: readonly Project[];
  status: "loading" | "success" | "error";
  retry: () => void;
  query: string;
  projectId?: string;
  close?: () => void;
  activeIds?: ReadonlySet<string>;
}

function ProjectSections({ rows, status, retry, query, projectId, close, activeIds }: SectionProps) {
  const { active, personal, collaborating, servers, searching } = useProjectGroups(rows, query, activeIds);
  const hasPersonal = personal.length + collaborating.length > 0;
  if (!active.length && !hasPersonal && !servers.length) {
    if (rows.length || (close && searching && status === "success")) {
      return <Text className="conjure-no-matches" role="status" variant="body-sm/normal" color="text-subtle">{t("X37fkR")}</Text>;
    }
    if (status === "success") return null;
    return <div className="conjure-list-state" role="status">
      {status === "loading" ? <Spinner aria-label={t("pfChQr")} /> : <>
        <Text variant="body-sm/normal" color="text-muted">{t("DJAPMO")}</Text>
        <Button size="small" variant="secondary" onClick={retry}>{t("WFJ/vb")}</Button>
      </>}
    </div>;
  }
  return <>
    {!!active.length && <section aria-label={t("iKycVJ")}>
      <div className="conjure-group-header"><h3 className="body-sm/medium">
        <span className="conjure-group-icon"><MagicWandIcon size="xs" color="currentColor" /></span>{t("iKycVJ")}
      </h3></div>
      <div className="conjure-group-body"><ProjectRows projects={active} close={close} showServer /></div>
    </section>}
    {hasPersonal && <ProjectGroup groupKey="personal" searching={searching} projects={personal} collaborating={collaborating} close={close} projectId={projectId} />}
    {hasPersonal && !!servers.length && <div className="conjure-group-divider" />}
    {servers.map(([id, projects]) => <ProjectGroup key={id} groupKey={id} searching={searching} projects={projects} projectId={projectId} close={close} />)}
  </>;
}

function ProjectSearch({ query, change, input }: { query: string; change: (value: string) => void; input: RefObject<HTMLInputElement | null> }) {
  return <div className="conjure-project-search">
    <SearchBar size="sm" query={query} onChange={change} onClear={() => { change(""); input.current?.focus(); }}
      inputRef={input} placeholder={t("2y8sUh")} aria-label={t("u0kEN9")} />
  </div>;
}

export function ProjectSidebar({ projectId }: { projectId?: string }) {
  const [query, setQuery] = useState("");
  const projects = useProjects();
  const scroller = useProjectScroll(projects.status === "success");
  const pinned = useConjurePinned();
  const create = canCreateProject();
  const input = useRef<HTMLInputElement>(null);
  return <nav className="conjure-project-sidebar" aria-label={t("uk6jhJ")}>
    <header>
      <Text tag="h2" lineClamp={1} variant="body-md/semibold" color="text-strong">{t("uk6jhJ")}</Text>
      {!pinned && <Tooltip text={t("DE7U+m")} position="bottom">
        <Button size="small" icon={PinUprightIcon} variant="icon-only" aria-label={t("DE7U+m")} onClick={() => setConjurePinned(true)} />
      </Tooltip>}
      <Tooltip text={t("tx8Azx")} position="bottom">
        <Button size="small" icon={FileUpIcon} variant="icon-only" aria-label={t("tx8Azx")} disabled={!create} onClick={() => openProjectImport()} />
      </Tooltip>
    </header>
    <Scroller fade ref={scroller} className="conjure-sidebar-list">
      <ProjectSearch query={query} change={setQuery} input={input} />
      <button type="button" className="conjure-nav-row conjure-new-project body-md/medium wc-focus-ring" disabled={!create}
        aria-current={projectId == null ? "page" : undefined} onClick={() => openProjectHome(undefined, true)}>
        <PlusMediumIcon size="md" color="currentColor" />{t("34+ZcS")}
      </button>
      <ProjectSections {...projects} projectId={projectId} query={query} />
    </Scroller>
    {projects.status === "success" && !projects.rows.length && <div className="conjure-sidebar-empty" role="status">
      <MagicWandIcon size="md" color="var(--icon-muted)" />
      <Text variant="body-sm/normal" color="text-muted">{t("j3/Aai")}</Text>
    </div>}
  </nav>;
}

export function ProjectFinder({ close }: { close: () => void }) {
  const [query, setQuery] = useState("");
  const projects = useProjects();
  const activeIds = useActiveProjectIds(projects.rows);
  const dialog = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useFocusLock(dialog);
  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
    const origin = event.target as HTMLElement;
    if (!event.currentTarget.contains(origin)) return;
    event.preventDefault();
    event.stopPropagation();
    const forward = event.key === "ArrowDown";
    const direction = forward ? Node.DOCUMENT_POSITION_FOLLOWING : Node.DOCUMENT_POSITION_PRECEDING;
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-list-item-id]");
    for (let i = forward ? 0 : buttons.length - 1; i >= 0 && i < buttons.length; i += forward ? 1 : -1) {
      if (origin.compareDocumentPosition(buttons[i]) & direction) {
        buttons[i].focus();
        return;
      }
    }
    if (!forward) input.current?.focus();
  }
  return <div role="dialog" aria-modal aria-label={t("uk6jhJ")} tabIndex={-1} ref={dialog} className="conjure-project-finder" onKeyDown={navigate}>
    <header>
      <Text tag="h2" variant="nitro-xs">{t("ykCgos")}</Text>
      <div className="conjure-finder-controls">
        <ProjectSearch query={query} change={setQuery} input={input} />
        <Button size="small" icon={PlusSmallIcon} disabled={!canCreateProject()} onClick={() => { close(); openProjectHome(undefined, true); }}>{t("zfRFcL")}</Button>
      </div>
    </header>
    <div className="conjure-finder-expand"><Tooltip text={t("ODwQZP")} position="bottom">
      <Button size="small" icon={MaximizeIcon} variant="icon-only" aria-label={t("ODwQZP")} onClick={() => { close(); openProjectHome(); }} />
    </Tooltip></div>
    <Scroller fade className="conjure-finder-list">
      <ProjectSections {...projects} query={query} close={close} activeIds={activeIds} />
    </Scroller>
  </div>;
}
