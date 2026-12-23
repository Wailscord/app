import { updateUserSettings } from "@/stores/actions/misc";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { setting } from "@/stores/userSettings";
import { snowflake } from "@/utils/snowflake";
import { isCurrentProject, type Project } from "./projects";

interface ProjectPreference {
  muted?: boolean;
  sidebarDismissedAt?: string;
}

async function editPreference(project: Project, change: ProjectPreference, mounted?: () => boolean) {
  const session = privatePanelSession(() => snowflake(project.id) && isCurrentProject(project) && (mounted?.() ?? true));
  session.assertCurrent();
  await updateUserSettings(() => {
    session.assertCurrent();
    const projects = { ...setting("conjure", "projects") as Record<string, ProjectPreference> | undefined };
    const next = { ...projects[project.id], ...change };
    if (next.muted || Number(next.sidebarDismissedAt) > 0) projects[project.id] = next;
    else delete projects[project.id];
    return { conjure: { projects } };
  });
}

export function setProjectMuted(project: Project, muted: boolean): Promise<void> {
  return editPreference(project, { muted });
}

export function dismissProject(project: Project, mounted?: () => boolean): Promise<void> {
  return editPreference(project, { sidebarDismissedAt: String(Date.now()) }, mounted);
}
