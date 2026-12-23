import type { CreatorIntegration } from "@/discord/connections";
import type { ApplicationRecord } from "@/discord/games";
import type { AppRoleField } from "@/discord/roleLinkFields";
import type { Channel, User } from "@/discord/types";
import { fuzzy } from "@/utils/fuzzy";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { rememberProjectApplications } from "../applications";
import { getChannel, isThread } from "../channel";
import { canViewGuildContent, channelBarrier } from "../channelAccess";
import { emit } from "../dispatcher";
import { getGuildExperimentBucket, getUserExperimentBucket } from "../experiments";
import { getGuild, getRoles, isJoinedGuild } from "../guild";
import { getMember } from "../member";
import { can } from "../permission";
import { getCurrentUserId } from "../user";
import { canEditTarget } from "./overwritePolicy";
import { privatePanelSession, type PrivatePanelSession } from "./privatePanelSession";

export interface InstalledApplication {
  id: string;
  name: string;
  icon?: string | null;
  description?: string | null;
  bot?: User | null;
  conjure_project_id?: string | null;
  embedded_surfaces?: ApplicationRecord["embedded_surfaces"];
  content_classification?: ApplicationRecord["content_classification"];
  role_connections_verification_url?: string | null;
}

export interface AppIntegration {
  id: string;
  type: "discord";
  application: InstalledApplication;
  role_connections_metadata?: AppRoleField[] | null;
  scopes?: string[];
  user?: User | null;
}

export interface GuildIntegrations {
  apps: Map<string, AppIntegration>;
  creators: CreatorIntegration[];
}

export function splitIntegrations(rows: (AppIntegration | CreatorIntegration)[]): GuildIntegrations {
  const apps = new Map<string, AppIntegration>(), creators: CreatorIntegration[] = [];
  for (const row of rows) {
    if (!snowflake(row?.id)) continue;
    if (row.type === "discord") {
      const app = row.application;
      if (snowflake(app?.id) && app.name && (!app.bot || snowflake(app.bot.id))) apps.set(app.id, row);
    } else if (row.type === "twitch" || row.type === "youtube") creators.push(row);
  }
  return { apps, creators };
}

export function filterIntegrations(apps: Iterable<AppIntegration>, query: string) {
  const text = query.trim().toLowerCase();
  const result: AppIntegration[] = [];
  for (const row of apps) {
    const app = row.application;
    if (!text || app.id === text || fuzzy(text, app.name.toLowerCase()) || (app.bot?.username && fuzzy(text, app.bot.username.toLowerCase()))) result.push(row);
  }
  return result;
}

export function canManageIntegrations(guildId: string) {
  return isJoinedGuild(guildId) && canViewGuildContent(guildId) && can(Permissions.MANAGE_GUILD, getGuild(guildId));
}

const serverProjects = murmurhash3("2026-07-vibegrations-guild");
const userProjects = murmurhash3("2026-07-vibegrations-user");

export function serverWidgetsEnabled(guildId: string) {
  const bucket = getGuildExperimentBucket(guildId, serverProjects);
  return bucket === 1 || bucket === 2;
}

export function showConjureApps(guildId: string) {
  const bucket = getGuildExperimentBucket(guildId, serverProjects);
  return bucket === 1 || (bucket === 2 && getUserExperimentBucket(userProjects) === 1);
}

export async function publicApplications(session: PrivatePanelSession, ids: string[]) {
  const result = new Map<string, InstalledApplication>();
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    const apps = await session.request<InstalledApplication[]>("GET", "/applications/public", undefined, { application_ids: batch });
    session.assertCurrent();
    for (const app of apps) {
      if (!batch.includes(app.id) || !app.name || (app.bot && !snowflake(app.bot.id))) continue;
      if (result.has(app.id)) throw new Error("Ambiguous application metadata");
      result.set(app.id, app);
    }
  }
  rememberProjectApplications(result.values());
  return result;
}

export async function fetchGuildIntegrations(guildId: string, mounted: () => boolean) {
  const session = privatePanelSession(() => mounted() && canManageIntegrations(guildId));
  const rows = await session.request<(AppIntegration | CreatorIntegration)[]>("GET", `/guilds/${guildId}/integrations`, undefined,
    { include_applications: ["true"], include_role_connections_metadata: ["true"] });
  session.assertCurrent();
  const result = splitIntegrations(rows);
  if (showConjureApps(guildId)) {
    const metadata = await publicApplications(session, [...result.apps.keys()]);
    session.assertCurrent();
    for (const [id, row] of result.apps) {
      const projectId = metadata.get(id)?.conjure_project_id;
      if (projectId != null) result.apps.set(id, { ...row, application: { ...row.application, conjure_project_id: projectId } });
    }
  }
  return result;
}

export function canManageApp(guildId: string, app: InstalledApplication) {
  const guild = getGuild(guildId), actor = getCurrentUserId();
  if (!guild || !actor || !canManageIntegrations(guildId)) return false;
  if (!app.bot) return true;
  const id = app.bot.id;
  if (actor === guild.owner_id) return actor !== id;
  return canEditTarget(guild, getRoles(guildId), actor, getMember(guildId, actor), { id, type: 1 }, getMember(guildId, id));
}

export function canRemoveApp(guildId: string, app: InstalledApplication) {
  return app.conjure_project_id == null && canManageApp(guildId, app);
}

export async function removeGuildApp(guildId: string, row: AppIntegration, current: () => boolean) {
  const session = privatePanelSession(() => current() && snowflake(row.id) && canRemoveApp(guildId, row.application));
  await session.request("DELETE", `/guilds/${guildId}/integrations/${row.id}`);
  session.assertCurrent();
  emit("INTEGRATION_DELETE", { guild_id: guildId, id: row.id, application_id: row.application.id });
}

export type LinkedChannel = Channel & { guild_id: string; linked_lobby: { application_id: string; linked_at?: string; linked_by?: string } };
const unlinkPermissions = Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES | Permissions.MANAGE_CHANNELS;

export function canUnlink(channel: Channel): channel is LinkedChannel {
  const guildId = channel.guild_id;
  return !!guildId && !isThread(channel) && snowflake(channel.linked_lobby?.application_id) && isJoinedGuild(guildId) &&
    !channelBarrier(channel, guildId) && can(unlinkPermissions, channel);
}

export async function unlinkChannel(channel: LinkedChannel, current: () => boolean) {
  const link = channel.linked_lobby;
  const sameLink = () => {
    const live = getChannel(channel.id);
    return !!live && live.guild_id === channel.guild_id && live.linked_lobby?.application_id === link.application_id &&
      live.linked_lobby.linked_at === link.linked_at && live.linked_lobby.linked_by === link.linked_by && canUnlink(live);
  };
  const session = privatePanelSession(current);
  await session.request("DELETE", `/channels/${channel.id}/linked-lobby`, undefined, undefined, () => {
    if (!sameLink()) throw new DOMException("Channel link changed", "AbortError");
  });
  session.assertCurrent();
  if (sameLink()) emit("CHANNEL_UPDATE", { id: channel.id, linked_lobby: null });
}
