import { useLayoutEffect, useMemo, useState } from "react";
import { Clickable, Tooltip, cx } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { MagicWandIcon, XSmallIcon } from "@/icons";
import { getRoute, useRoute } from "@/router";
import { defineStore, touch } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { setting, useUserSetting } from "@/stores/userSettings";
import { projectContext } from "./ProjectActions";
import { ProjectIcon } from "./ProjectList";
import { useActiveProjectIds, useProjectText } from "./projectListState";
import { acknowledgeProject } from "./projectIndex";
import { dismissProject } from "./projectPreferences";
import { isCurrentProject, openProject, openProjectHome, useProjectAccess, useProjects, useProjectSessionKey, type Project } from "./projects";

const useVisits = defineStore(() => ({ v: 0, times: new Map<string, { opened: number; closed?: number }>() }));
on(["READY", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => useVisits.setState({ times: new Map() }));
const lifetime = 30 * 60 * 1000;

function useRecent(rows: readonly Project[], current?: string) {
  const selected = rows.find(p => p.id === current)?.id;
  const times = useVisits(s => s.times);
  const revision = useVisits(s => s.v);
  const [now, clock] = useState(Date.now);
  const settings = useUserSetting(() => setting("conjure", "projects") as Record<string, { sidebarDismissedAt?: string }> | undefined);
  const participating = useMemo(() => rows.filter(p => p.owned || p.participating), [rows]);
  const active = useActiveProjectIds(participating);
  useLayoutEffect(() => {
    if (!selected) return;
    const visit = { opened: Date.now() };
    times.set(selected, visit);
    touch(useVisits);
    return () => {
      times.set(selected, { ...visit, closed: Date.now() });
      touch(useVisits);
    };
  }, [selected, times]);
  const result = useMemo(() => {
    let next = Infinity;
    const visible = rows.filter(p => {
      if (p.id === selected) return true;
      const visit = times.get(p.id);
      const dismissed = Number(settings?.[p.id]?.sidebarDismissedAt) || 0;
      if (visit && visit.opened > dismissed && visit.closed != null && visit.closed + lifetime > now) {
        next = Math.min(next, visit.closed + lifetime);
        return true;
      }
      return active.has(p.id) && (!dismissed || p.unread);
    });
    return { visible, next };
  }, [rows, selected, active, times, revision, now, settings]);
  useLayoutEffect(() => {
    if (result.next === Infinity) return;
    const timer = window.setTimeout(() => clock(Date.now()), Math.max(0, result.next - Date.now()));
    return () => clearTimeout(timer);
  }, [result.next]);
  return result.visible;
}

function Recent({ project, selected }: { project: Project; selected: boolean }) {
  const [busy, setBusy] = useState(false);
  const name = useProjectText()(project.name);
  const muted = useUserSetting(() => setting("conjure", "projects", project.id, "muted") === true);
  const unread = project.unread && !selected && !muted;
  const state = project.running ? t("Y8pS+n") : unread ? t("N+3Pzk") : "";
  async function dismiss() {
    if (!isCurrentProject(project) || busy) return;
    setBusy(true);
    try {
      await dismissProject(project);
      if (isCurrentProject(project)) await acknowledgeProject(project);
      const route = getRoute();
      if (route.name === "conjure" && route.projectId === project.id && route.guildId) openProjectHome(route.guildId);
    } catch {
      if (isCurrentProject(project)) showToast(t("9JPr8h"), { kind: "error" });
    } finally { setBusy(false); }
  }
  return <li className="cjRecentRow" onContextMenu={event => projectContext(event, project)}>
    <div className={cx("cjRecentItem", selected && "cjCurrent", unread && "cjUnread")}>
      <button className="cjRecentName wc-focus-ring" role="treeitem" aria-selected={selected} aria-label={state ? `${name}, ${state}` : name}
        onClick={() => openProject(project)}>
        <ProjectIcon project={project} size={20} /><bdi className="lineClamp1">{name}</bdi>
        {project.running && <span className="conjure-progress" />}
      </button>
      <Tooltip text={t("bWzWw9")} position="right"><button type="button" className="cjDismiss wc-focus-ring"
        disabled={busy} aria-label={t("bWzWw9")} onClick={() => void dismiss()}><XSmallIcon size="xs" /></button></Tooltip>
    </div>
  </li>;
}

function Section({ guildId }: { guildId: string }) {
  const route = useRoute();
  const selected = route.name === "conjure" && route.guildId === guildId;
  const { rows } = useProjects(guildId);
  const current = selected ? route.projectId : undefined;
  const visible = useRecent(rows, current);
  return <li className="vc_containerDefault guilds-action">
    <div className={cx("ch_wrapper", selected && !current && "ch_modeSelected")}>
      <Clickable id={`conjure-${guildId}`} className="ch_link" role="treeitem" aria-selected={selected && !current}
        aria-current={selected && !current ? "page" : undefined} onClick={() => openProjectHome(guildId)}>
        <div className="ch_linkTop"><MagicWandIcon className="ch_icon" size="md" /><div className="ch_name">{t("uk6jhJ")}</div></div>
      </Clickable>
    </div>
    {!!visible.length && <ul className="cjRecent" role="group" aria-label={t("e81UDK")}>
      {visible.map(p => <Recent key={p.id} project={p} selected={p.id === current} />)}
    </ul>}
  </li>;
}

export function GuildProjects({ guildId }: { guildId: string }) {
  const session = useProjectSessionKey();
  return useProjectAccess(guildId) ? <Section key={session} guildId={guildId} /> : null;
}
