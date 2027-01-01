import { publicApplications, type InstalledApplication } from "@/stores/actions/guildIntegrations";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { applicationIconURL } from "@/utils/cdn";
import { parsePermissions, Permissions, type PermissionName } from "@/utils/permissions";
import type { ProjectPatch } from "./projectMutation";
import { isCurrentProject, type Project } from "./projects";

const publicFlag = 2;
export type Sharing = "collaborators" | "link" | "public";

interface ProjectStatus {
  share_links_enabled?: boolean | null;
  approvable_bot_permissions?: string | null;
  approved_bot_permissions?: string | null;
}

export interface ProjectDetails {
  application?: InstalledApplication;
  icon?: string;
  shareLinks: boolean;
  requested?: bigint;
  approved?: bigint;
}

export interface ProjectDraft {
  name: string;
  description: string;
  icon?: string;
  sharing: Sharing;
  approved?: bigint;
}

export async function loadProjectSettings(p: Project, mounted: () => boolean): Promise<ProjectDetails> {
  const session = privatePanelSession(() => mounted() && isCurrentProject(p));
  const id = p.preview_application_id ?? p.application_id;
  const [status, applications] = await Promise.all([
    session.request<ProjectStatus>("GET", `/conjure/projects/${p.id}`),
    id ? publicApplications(session, [id]) : undefined,
  ]);
  session.assertCurrent();
  const application = id ? applications?.get(id) : undefined, { approvable_bot_permissions: requested, approved_bot_permissions: approved } = status;
  return {
    application, icon: application?.icon ? applicationIconURL(application.id, application.icon, 160) : undefined, shareLinks: status.share_links_enabled === true,
    ...(p.install_scope === "guild" && requested != null && approved != null && { requested: parsePermissions(requested), approved: parsePermissions(approved) }),
  };
}

const sharingOf = (p: Project, details: ProjectDetails): Sharing => p.flags & publicFlag ? "public" : details.shareLinks ? "link" : "collaborators";

export function projectDraft(p: Project, details: ProjectDetails): ProjectDraft {
  return { name: p.name, description: details.application?.description ?? "", sharing: sharingOf(p, details), approved: details.approved };
}

export function projectPatch(p: Project, details: ProjectDetails, draft: ProjectDraft): ProjectPatch | undefined {
  const saved = projectDraft(p, details), name = draft.name.trim(), description = draft.description.trim(), { icon, sharing, approved } = draft;
  const patch: ProjectPatch = {};
  if (name !== saved.name) patch.name = name;
  if (description !== saved.description.trim()) patch.description = description;
  if (icon) patch.icon = icon;
  if (approved !== undefined && approved !== saved.approved) patch.approved_bot_permissions = approved.toString();
  if (sharing !== saved.sharing) {
    const flags = sharing === "public" ? p.flags | publicFlag : p.flags & ~publicFlag;
    if (flags !== p.flags) patch.flags = flags;
    if (sharing !== "public" && details.shareLinks !== (sharing === "link")) patch.share_links_enabled = sharing === "link";
  }
  return Object.keys(patch).length ? patch : undefined;
}

export function projectPermissions({ requested = 0n, approved = 0n }: ProjectDetails): PermissionName[] {
  const all = requested | approved;
  return Object.entries(Permissions).filter(([, bit]) => (all & bit) !== 0n).map(([name]) => name as PermissionName);
}
