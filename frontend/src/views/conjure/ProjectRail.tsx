import { useEffect, useState, type MouseEvent } from "react";
import { Clickable, ContextMenu, MenuGroup, MenuItem, Tooltip, cx, openContextMenu } from "@/components/common";
import { t } from "@/i18n";
import { MagicWandIcon } from "@/icons";
import { useRoute } from "@/router";
import { GuildPill, RailIcon } from "@/views/guilds/RailIcon";
import { hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { ProjectIcon } from "./ProjectList";
import {
  canPinApp, canUseProjects, openProject, openProjectHome, openProjectImport, prunePins, safeName, setAppPinned,
  setConjurePinned, useAppPinned, useConjurePinned, useCurrentProject, useProjectAccess, useProjectPins, useProjects,
  useProjectSessionKey, type Project,
} from "./projects";
import "./workspace.css";

function FolderMenu({ close, session }: { close(): void; session: string }) {
  const pinned = useConjurePinned();
  const current = useProjectSessionKey() === session;
  const enabled = useProjectAccess();
  useEffect(() => { if (!current || !enabled) close(); }, [current, enabled, close]);
  if (!current || !enabled) return null;
  return <ContextMenu onClose={close} aria-label={t("uk6jhJ")}>
    <MenuGroup>
      <MenuItem id="new-project" label={t("34+ZcS")} action={() => openProjectHome(undefined, true)} />
      <MenuItem id="import" label={t("tx8Azx")} action={() => openProjectImport()} />
    </MenuGroup>
    <MenuGroup><MenuItem id={pinned ? "unpin" : "pin"} label={t(pinned ? "dFMslg" : "DE7U+m")} action={() => setConjurePinned(!pinned)} /></MenuGroup>
  </ContextMenu>;
}

function AppMenu({ project, close }: { project: Project; close(): void }) {
  const current = useCurrentProject(project);
  const pinned = useAppPinned(project.id);
  useEffect(() => { if (!current) close(); }, [current, close]);
  if (!current) return null;
  return <ContextMenu onClose={close} aria-label={t("uk6jhJ")}>
    <MenuItem id="edit-app" label={t("jMMrDM")} action={() => openProject(project)} />
    <MenuGroup><MenuItem id="pin-app" label={t(pinned ? "fQk4Zq" : "ACVCM1")} action={() => setAppPinned(project, !pinned)} /></MenuGroup>
  </ContextMenu>;
}

function Item({ project, selected }: { project?: Project; selected: boolean }) {
  const [hover, setHover] = useState(false);
  const session = useProjectSessionKey();
  useStreamerMode(hideInstantInvites);
  const label = project ? safeName(project.name) : t("uk6jhJ");
  const id = project ? `conjure-app-${project.id}` : "conjure";
  function menu(event: MouseEvent) {
    if (!canUseProjects()) return;
    openContextMenu(event, close => project ? <AppMenu project={project} close={close} /> : <FolderMenu session={session} close={close} />);
  }
  return <div className="gli_listItem">
    <GuildPill selected={selected} hovered={hover} unread={project?.unread} />
    <Tooltip text={label} position="right" spacing={12}><div className="gliw_listItemWrapper">
      <RailIcon><Clickable id={`guildsnav___${id}`} data-rail-id={id} data-project-rail role="treeitem"
        aria-label={label} aria-selected={selected} className={cx("gic_wrapper cjRail", selected && "gic_selected")}
        onClick={() => project ? openProject(project, true) : openProjectHome()} onContextMenu={menu}
        onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
        <div className="gic_childWrapper">{project ? <ProjectIcon project={project} size={40} /> : <MagicWandIcon size="md" />}</div>
      </Clickable></RailIcon>
    </div></Tooltip>
  </div>;
}

function PinnedApps({ ids, current }: { ids: readonly string[]; current?: string }) {
  const { rows, status } = useProjects();
  useEffect(() => { if (status === "success" && ids.length) prunePins(rows); }, [status, rows, ids]);
  if (status !== "success") return null;
  const visible = current && !ids.includes(current) ? [...ids, current] : ids;
  return <>{visible.map(id => {
    const p = rows.find(row => row.id === id);
    return p && canPinApp(p) ? <Item key={id} project={p} selected={id === current} /> : null;
  })}</>;
}

export function ProjectRail() {
  const allowed = useProjectAccess();
  const route = useRoute();
  const { pinned, apps } = useProjectPins();
  if (!allowed) return null;
  const selected = route.name === "conjure" && !route.guildId && !route.pinned;
  const app = route.name === "conjure" && route.pinned ? route.projectId : undefined;
  return <>
    {(selected || pinned) && <Item selected={selected} />}
    {(apps.length > 0 || app) && <PinnedApps ids={apps} current={app} />}
  </>;
}
