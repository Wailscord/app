import { ChannelType, type Guild } from "@/discord/types";
import { getRoute, navigate } from "@/router";
import { conjurePath } from "@/router/projectLinks";
import { canRemoveProjectApp } from "@/stores/actions/conjureRemoval";
import { canManageApp } from "@/stores/actions/guildIntegrations";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { getGuildChannels } from "@/stores/channel";
import { channelBarrier } from "@/stores/channelAccess";
import { getGuild } from "@/stores/guild";
import { getMember } from "@/stores/member";
import { can } from "@/stores/permission";
import { getCurrentUserId, getUser } from "@/stores/user";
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

export interface ProjectPatch {
  name?: string;
  description?: string;
  icon?: string;
  flags?: number;
  share_links_enabled?: boolean;
  approved_bot_permissions?: string;
}

export function canChangePermissions(p: Project): boolean {
  const guild = getGuild(projectGuild(p));
  return !!guild && isCurrentProject(p) && can(Permissions.MANAGE_GUILD | Permissions.MANAGE_ROLES, guild) &&
    canManageApp(guild.id, { id: p.application_id ?? p.id, name: p.name, bot: getUser(p.application_id) });
}

export const canUnpublish = (p: Project) => canEditProject(p) && (p.install_scope === "guild" || p.supported_surfaces.length > 0);

export function canRemoveFromServer(p: Project): boolean {
  const guildId = projectGuild(p), { application_id: id } = p;
  if (p.owned || !guildId || !id || !p.supported_surfaces.length || !isCurrentProject(p)) return false;
  const installed = getMember(guildId, id) || getGuildChannels(guildId).some((channel) => channel.type === ChannelType.GUILD_APP && channel.application_id === id);
  return !!installed && canRemoveProjectApp(guildId, id);
}

export type ProjectChange =
  | { kind: "settings"; patch: ProjectPatch }
  | { kind: "unpublish" }
  | { kind: "move"; review: RemovalReview; target: Pick<Guild, "id" | "name"> | null }
  | { kind: "delete"; review: RemovalReview };

export function sameRemovalReview(p: Project, review: RemovalReview): boolean {
  const current = removalReview(p);
  return current != null && current.server === review.server && current.channels.length === review.channels.length &&
    current.channels.every(({ id, name }, i) => id === review.channels[i].id && name === review.channels[i].name);
}

const validName = (name: string) => name === name.trim() && name.length >= 2 && name.length <= 128;

function canSaveSettings(p: Project, { approved_bot_permissions: approved, ...general }: ProjectPatch) {
  if (approved !== undefined && !canChangePermissions(p)) return false;
  if (!Object.keys(general).length) return true;
  const { name } = general;
  return canEditProject(p) && (name === undefined || validName(name) &&
    !(hideInstantInvites(useStreamerMode.getState()) && (containsInvite(p.name) || containsInvite(name))));
}

function authorized(p: Project, change: ProjectChange) {
  if (change.kind === "settings") return canSaveSettings(p, change.patch);
  if (!canEditProject(p)) return false;
  if (change.kind === "unpublish") return canUnpublish(p);
  if (!sameRemovalReview(p, change.review)) return false;
  if (change.kind === "delete") return true;
  if (!change.target) return p.install_scope === "guild" && canCreateProject();
  const guild = getGuild(change.target.id);
  return !!guild && guild.name === change.target.name && canMoveTo(p, guild);
}

type Send = (method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown) => Promise<unknown>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function confirmed(value: unknown, expected: Record<string, unknown>) {
  if (!isRecord(value) || Object.entries(expected).some(([key, entry]) => value[key] !== entry)) throw new Error("Project change not confirmed");
}

async function apply(p: Project, change: ProjectChange, send: Send) {
  const path = `/conjure/projects/${p.id}`;
  switch (change.kind) {
    case "delete": await send("DELETE", path); return;
    case "unpublish": await send("POST", `${path}/unpublish`, p.install_scope === "guild" ? { also_remove_preview_bot: false } : {}); return;
    case "settings": {
      const { approved_bot_permissions, ...general } = change.patch;
      if (approved_bot_permissions !== undefined) await send("PATCH", path, { approved_bot_permissions });
      if (Object.keys(general).length) confirmed(await send("PATCH", path, general), { id: p.id, ...(general.name !== undefined && { name: general.name }) });
      return;
    }
    case "move": {
      const id = change.target?.id;
      if (id) confirmed(await send("PATCH", path, { guild_id: id, preview_guild_id: id }), { id: p.id, guild_id: id, preview_guild_id: id });
      else {
        const result = await send("DELETE", `${path}/server`);
        confirmed(isRecord(result) ? result.project : undefined, { id: p.id, install_scope: "user" });
      }
    }
  }
}

export async function changeProject(p: Project, change: ProjectChange, mounted: () => boolean) {
  const session = privatePanelSession(mounted);
  await apply(p, change, (method, path, body) => session.request(method, path, body, undefined, () => {
    if (!authorized(p, change)) throw new DOMException("The project changed", "AbortError");
  }));
  session.assertCurrent();
  const route = getRoute();
  if (!isCurrentProject(p)) throw new DOMException("Project access changed", "AbortError");
  projectChanged(p, change.kind === "delete");
  if (route.name === "conjure" && route.projectId === p.id && (change.kind === "delete" || change.kind === "move")) {
    const destination = change.kind === "delete" ? { guildId: route.guildId } : { guildId: change.target?.id ?? null, projectId: p.id };
    navigate(conjurePath(destination), { replace: true });
  }
}
