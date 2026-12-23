import { useLayoutEffect, useState } from "react";
import { Button, Heading, Spinner, Text, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { ArrowLargeLeftIcon, LinkExternalSmallIcon, MagicWandIcon, PinUprightIcon, PinUprightSlashIcon } from "@/icons";
import { navigate } from "@/router";
import type { ProjectRoute } from "@/router/projectLinks";
import { useGuild } from "@/stores/guild";
import { fullTimestamp, relativeTime } from "@/utils/dates";
import { hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { ProjectActions, projectContext } from "./ProjectActions";
import { ProjectHome } from "./ProjectHome";
import { ProjectIcon, ProjectSidebar } from "./ProjectList";
import { projectTime } from "./projectSummary";
import {
  canPinApp, isCurrentProject, openDiscordProject, openProject, openProjectHome, projectGuild, projectPath,
  safeName, setAppPinned, useAppPinned, useProjectAccess, useProjects, useProjectSessionKey, type Project,
} from "./projects";
import "./workspace.css";

function Summary({ project, app }: { project: Project; app: boolean }) {
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const pinned = useAppPinned(project.id);
  const guildId = projectGuild(project), guild = useGuild(guildId);
  useStreamerMode(hideInstantInvites);
  const name = safeName(project.name);
  const updated = projectTime(project);
  const pin = t(pinned ? "fQk4Zq" : "ACVCM1");
  async function launch() {
    if (busy || !isCurrentProject(project)) return;
    setBusy(true);
    try {
      await openDiscordProject(project, guildId, app);
      setFailed(false);
    } catch { if (isCurrentProject(project)) setFailed(true); }
    finally { setBusy(false); }
  }
  return <>
    <header className="cjNavBar">
      <Tooltip text={t("rzxnQ8")}><Button variant="icon-only" size="small" icon={ArrowLargeLeftIcon}
        aria-label={t("rzxnQ8")} onClick={() => openProjectHome(guildId)} /></Tooltip>
      <ProjectIcon project={project} size={24} />
      <Heading variant="heading-md/semibold" level={1} lineClamp={1}><bdi>{name}</bdi></Heading>
      {canPinApp(project) && <Tooltip text={pin}><Button variant="icon-only" size="small" aria-label={pin}
        icon={pinned ? PinUprightSlashIcon : PinUprightIcon} onClick={() => setAppPinned(project, !pinned)} /></Tooltip>}
      <ProjectActions project={project} />
    </header>
    <div className="cjProjectBody">
      <div className="cjProjectCard" onContextMenu={event => projectContext(event, project)}>
        <ProjectIcon project={project} size={64} />
        <Text variant="body-sm/medium" color="text-muted"><bdi>{guild ? safeName(guild.name) : t("FVmAxT")}</bdi>{!project.owned && ` (${t("dOfCq0")})`}</Text>
        <Heading variant="heading-xl/semibold"><bdi>{name}</bdi></Heading>
        <Text variant="body-sm/medium" color="text-muted">
          {project.running ? t("Y8pS+n") : <time dateTime={new Date(updated).toISOString()} title={fullTimestamp(updated)}>{t("c2b5Fe", { time: relativeTime(updated) })}</time>}
        </Text>
        <Text color="text-default">{t(app ? "CONJURE_APP" : "CONJURE_EDIT")}</Text>
        {failed && <Text role="alert" color="text-feedback-critical">{t("CONJURE_OPEN_FAILED")}</Text>}
        <div className="cjProjectButtons">
          <Button icon={LinkExternalSmallIcon} submitting={busy} onClick={() => void launch()}>{t("8L5bZG")}</Button>
          {app && <Button variant="secondary" onClick={() => openProject(project)}>{t("jMMrDM")}</Button>}
        </div>
      </div>
    </div>
  </>;
}

function ProjectDetail({ route }: { route: ProjectRoute }) {
  const { rows, status, retry } = useProjects(route.guildId ?? undefined);
  const p = rows.find(row => row.id === route.projectId);
  const app = !!route.pinned && !!p && canPinApp(p);
  const canonical = p && projectPath(p, app);
  const redirect = p && (projectGuild(p) !== (route.guildId ?? undefined) || !!route.pinned !== app);
  useLayoutEffect(() => {
    if (redirect && p && canonical && isCurrentProject(p)) navigate(canonical, { replace: true });
  }, [redirect, canonical, p]);
  if (status === "loading" || redirect) return <div className="cjProjectBody"><Spinner aria-label={t("pfChQr")} /></div>;
  if (p) return <Summary key={p.id} project={p} app={app} />;
  return <div className="cjProjectBody"><div className="cjProjectCard">
    <MagicWandIcon size="lg" />
    <Heading variant="heading-lg/semibold">{t(status === "error" ? "DJAPMO" : "Y2sGrh")}</Heading>
    <div className="cjProjectButtons">
      <Button variant="secondary" onClick={() => openProjectHome(route.guildId ?? undefined)}>{t("rzxnQ8")}</Button>
      <Button onClick={retry}>{t("HOuQ9H")}</Button>
    </div>
  </div></div>;
}

export function ProjectNavigation({ projectId }: { projectId?: string }) {
  const session = useProjectSessionKey();
  return useProjectAccess() ? <ProjectSidebar key={session} projectId={projectId} /> : null;
}

export function ProjectPage({ route }: { route: ProjectRoute }) {
  const session = useProjectSessionKey();
  if (!useProjectAccess(route.guildId ?? undefined)) return null;
  if (!route.projectId) return <ProjectHome key={session} guildId={route.guildId ?? undefined} />;
  return <section className="cjProject" key={session} aria-label={t("uk6jhJ")}><ProjectDetail route={route} /></section>;
}
