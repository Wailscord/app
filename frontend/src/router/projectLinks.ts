import { snowflake } from "@/utils/snowflake";

export interface ProjectRoute {
  name: "conjure";
  guildId: string | null;
  projectId?: string;
  pinned?: true;
}

export function conjurePath({ guildId, projectId, pinned }: Omit<ProjectRoute, "name">) {
  if (guildId) return `/channels/${guildId}/${projectId ? `conjure/${projectId}` : "conjuring"}`;
  return projectId ? `/conjure/${pinned ? "app/" : ""}${projectId}` : "/conjure";
}

export function projectRoute(path: string): ProjectRoute | undefined {
  const personal = /^\/conjure(?:\/(app\/)?(\d{1,20}))?\/?(?:[?#]|$)/.exec(path);
  if (personal) {
    const [, pinned, projectId] = personal;
    if (!projectId) return { name: "conjure", guildId: null };
    if (snowflake(projectId)) return { name: "conjure", guildId: null, projectId, ...(pinned && { pinned: true }) };
    return;
  }
  const guild = /^\/channels\/(\d{1,20})\/(conjuring|conjure)(?:\/(\d{1,20}))?\/?(?:[?#]|$)/.exec(path);
  if (!guild || !snowflake(guild[1])) return;
  const [, guildId, section, projectId] = guild;
  if (snowflake(projectId)) return { name: "conjure", guildId, projectId };
  if (!projectId && section === "conjuring") return { name: "conjure", guildId };
}
