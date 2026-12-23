import { ChannelType, type Guild } from "@/discord/types";
import { getRoute, navigate } from "@/router";
import { conjurePath } from "@/router/projectLinks";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { getGuildChannels } from "@/stores/channel";
import { channelBarrier } from "@/stores/channelAccess";
import { getGuild } from "@/stores/guild";
import { can } from "@/stores/permission";
import { getCurrentUserId } from "@/stores/user";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { containsInvite, hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { canCreateProject, isCurrentProject, projectChanged, projectGuild, type Project } from "./projects";

export function canEditProject(p: Project): boolean {
  const source = projectGuild(p);
  return isCurrentProject(p) && p.owned && p.owner_user_id === getCurrentUserId() && snowflake(p.id) &&
    (p.install_scope === "user" || source != null) && canCreateProject(source) &&
    (!p.guild_id || p.guild_id === source || canCreateProject(p.guild_id)) &&
    (!p.preview_guild_id || p.preview_guild_id === source || canCreateProject(p.preview_guild_id));
}

export function canMoveTo(p: Project, guild: Guild): boolean {
  const source = projectGuild(p);
  if (guild.id === source || !canCreateProject(guild.id)) return false;
  return !source || getGuild(source)?.features.includes("INTERNAL_EMPLOYEE_ONLY") === guild.features.includes("INTERNAL_EMPLOYEE_ONLY");
}

export interface RemovalReview {
  server?: string;
  channels: { id: string; name: string }[];
}

export function removalReview(p: Project): RemovalReview | null {
  const guildId = projectGuild(p);
  if (!guildId) return { channels: [] };
  const server = getGuild(guildId)?.name;
  if (!server || p.preview_guild_id && p.preview_guild_id !== guildId) return null;
  const channels: RemovalReview["channels"] = [];
  for (const channel of getGuildChannels(guildId)) {
    if (channel.type !== ChannelType.GUILD_APP || !channel.application_id ||
      (channel.application_id !== p.application_id && channel.application_id !== p.preview_application_id)) continue;
    if (!channel.name || channelBarrier(channel, guildId) || !can(Permissions.MANAGE_CHANNELS, channel)) return null;
    channels.push({ id: channel.id, name: channel.name });
  }
  return { server, channels };
}

export type ProjectChange =
  | { kind: "rename"; name: string }
  | { kind: "move"; review: RemovalReview; target: Pick<Guild, "id" | "name"> | null }
  | { kind: "delete"; review: RemovalReview };

export function sameRemovalReview(p: Project, review: RemovalReview): boolean {
  const current = removalReview(p);
  return current != null && current.server === review.server && current.channels.length === review.channels.length &&
    current.channels.every(({ id, name }, i) => id === review.channels[i].id && name === review.channels[i].name);
}

function authorized(p: Project, change: ProjectChange) {
  if (!canEditProject(p)) return false;
  if (change.kind === "rename") {
    const { name } = change;
    return name === name.trim() && name !== p.name && name.length >= 2 && name.length <= 128 &&
      !(hideInstantInvites(useStreamerMode.getState()) && (containsInvite(p.name) || containsInvite(name)));
  }
  if (!sameRemovalReview(p, change.review)) return false;
  if (change.kind === "delete") return true;
  if (!change.target) return p.install_scope === "guild" && canCreateProject();
  const guild = getGuild(change.target.id);
  return !!guild && guild.name === change.target.name && canMoveTo(p, guild);
}

export async function changeProject(p: Project, change: ProjectChange, mounted: () => boolean) {
  const session = privatePanelSession(mounted);
  const beforeWrite = () => {
    if (!authorized(p, change)) throw new DOMException("The project changed", "AbortError");
  };
  const path = `/conjure/projects/${p.id}`;
  if (change.kind === "delete") {
    await session.request("DELETE", path, undefined, undefined, beforeWrite);
  } else if (change.kind === "rename") {
    const saved = await session.request<Project>("PATCH", path, { name: change.name }, undefined, beforeWrite);
    if (saved?.id !== p.id || saved.name !== change.name) throw new Error("Project rename not confirmed");
  } else if (change.target) {
    const id = change.target.id;
    const saved = await session.request<Project>("PATCH", path, { guild_id: id, preview_guild_id: id }, undefined, beforeWrite);
    if (saved?.id !== p.id || saved.guild_id !== id || saved.preview_guild_id !== id) throw new Error("Project move not confirmed");
  } else {
    const { project } = await session.request<{ project: Project }>("DELETE", `${path}/server`, undefined, undefined, beforeWrite);
    if (project?.id !== p.id || project.install_scope !== "user") throw new Error("Project move not confirmed");
  }
  session.assertCurrent();
  const route = getRoute();
  if (!isCurrentProject(p)) throw new DOMException("Project access changed", "AbortError");
  projectChanged(p, change.kind === "delete");
  if (route.name === "conjure" && route.projectId === p.id && change.kind !== "rename") {
    const destination = change.kind === "delete" ? { guildId: route.guildId } : { guildId: change.target?.id ?? null, projectId: p.id };
    navigate(conjurePath(destination), { replace: true });
  }
}
