import { ChannelType, type Channel } from "@/discord/types";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { getChannel, getGuildChannels } from "../channel";
import { canViewGuildContent, channelBarrier } from "../channelAccess";
import { getGuild, isJoinedGuild } from "../guild";
import { getMember, getMembers } from "../member";
import { can } from "../permission";
import { getUser } from "../user";
import { getChannelDeletion } from "./channels";
import { canManageApp, canManageIntegrations, publicApplications, splitIntegrations, type AppIntegration, type InstalledApplication } from "./guildIntegrations";
import { privatePanelSession, type PrivatePanelSession } from "./privatePanelSession";

export type RemovalSource =
  | { kind: "integration"; row: AppIntegration; apps: ReadonlyMap<string, AppIntegration> }
  | { kind: "channel"; channel: Channel }
  | { kind: "kick"; botId: string; canKick(): boolean }
  | { kind: "project"; applicationId: string };

export interface ProjectRemoval {
  guildName: string;
  appName: string;
  isPreview: boolean;
  preview?: { name: string; removable: boolean };
  channels: Channel[];
  kept: Channel[];
  canRemoveRest: boolean;
  submit(options: { channels: boolean; preview: boolean; rest: boolean }): Promise<void>;
}

const previewSuffix = " (Preview)";
export function canRemoveProjectApp(guildId: string, applicationId: string): boolean {
  const guild = getGuild(guildId);
  return !!guild && (can(Permissions.MANAGE_GUILD, guild) ||
    can(Permissions.KICK_MEMBERS, guild) && canManageApp(guildId, { id: applicationId, name: "", bot: getUser(applicationId) }));
}

const stale = () => new DOMException("The installation changed", "AbortError");

function authorized(guildId: string, source: RemovalSource) {
  if (!isJoinedGuild(guildId) || !canViewGuildContent(guildId)) return false;
  switch (source.kind) {
    case "integration": return source.apps.get(source.row.application.id) === source.row && snowflake(source.row.id) && canManageApp(guildId, source.row.application);
    case "project": return canRemoveProjectApp(guildId, source.applicationId);
    case "kick": return getUser(source.botId)?.bot && source.canKick();
    case "channel": {
      const channel = getChannel(source.channel.id);
      return channel?.type === ChannelType.GUILD_APP && channel.guild_id === guildId && channel.application_id === source.channel.application_id &&
        channel.name === source.channel.name && !channelBarrier(channel, guildId) && getChannelDeletion(channel.id) === "channel";
    }
  }
}

function appChannels(guildId: string, appId?: string) {
  return getGuildChannels(guildId).filter((channel) => channel.type === ChannelType.GUILD_APP && (!appId || channel.application_id === appId));
}

async function installed(session: PrivatePanelSession, guildId: string) {
  if (!canManageIntegrations(guildId)) return new Map<string, AppIntegration>();
  const rows = await session.request<AppIntegration[]>("GET", `/guilds/${guildId}/integrations`, undefined, { include_applications: ["true"] });
  session.assertCurrent();
  if (!canManageIntegrations(guildId)) throw stale();
  return splitIntegrations(rows).apps;
}

async function relatedApps(session: PrivatePanelSession, guildId: string, app: InstalledApplication, apps: ReadonlyMap<string, AppIntegration>) {
  const ids = new Set<string>();
  const prefix = app.name.replace(/ \(Preview\)$/, "").toLowerCase();
  for (const channel of appChannels(guildId)) if (snowflake(channel.application_id)) ids.add(channel.application_id);
  for (const { application } of apps.values()) {
    if (application.conjure_project_id === app.conjure_project_id || application.name.toLowerCase().startsWith(prefix)) ids.add(application.id);
  }
  for (const member of getMembers(guildId)) {
    const user = getUser(member.user_id);
    if (user?.bot && user.username.toLowerCase().startsWith(prefix)) ids.add(user.id);
  }
  ids.delete(app.id);
  const records = await publicApplications(session, [...ids]);
  const group = [app];
  for (const row of records.values()) {
    if (row.conjure_project_id !== app.conjure_project_id) continue;
    const bot = apps.get(row.id)?.application.bot ?? row.bot;
    if (bot && row.bot && bot.id !== row.bot.id) throw stale();
    if (apps.has(row.id) || getMember(guildId, bot?.id ?? row.id) || appChannels(guildId, row.id).length) group.push({ ...row, bot });
  }
  if (group.length > 2) throw stale();
  return group;
}

function channelDisposition(channel: Channel, guildId: string) {
  if (channelBarrier(channel, guildId)) return "hidden";
  return can(Permissions.MANAGE_CHANNELS, channel) ? "delete" : "keep";
}

export async function prepareAppRemoval(guildId: string, source: RemovalSource, current: () => boolean): Promise<ProjectRemoval | null> {
  let valid = () => true;
  const session = privatePanelSession(() => current() && !!authorized(guildId, source) && valid());
  session.assertCurrent();
  const guildName = getGuild(guildId)?.name;
  if (!guildName) throw stale();
  const apps = source.kind === "integration" ? source.apps : await installed(session, guildId);
  let id: string | undefined;
  if (source.kind === "integration") id = source.row.application.id;
  else if (source.kind === "channel") id = source.channel.application_id;
  else if (source.kind === "project") id = source.applicationId;
  else {
    id = source.botId;
    for (const { application } of apps.values()) if (application.bot?.id === source.botId) id = application.id;
  }
  if (!snowflake(id)) throw stale();
  const target = apps.get(id)?.application;
  const row = (await publicApplications(session, [id])).get(id);
  session.assertCurrent();
  if (!row || (target?.bot && row.bot && target.bot.id !== row.bot.id) ||
    (target?.conjure_project_id != null && target.conjure_project_id !== row.conjure_project_id)) throw stale();
  const project = row.conjure_project_id;
  if (project == null) return null;
  if (typeof project !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(project)) throw stale();
  const app = { ...row, bot: target?.bot ?? row.bot };
  const group = await relatedApps(session, guildId, app, apps);
  session.assertCurrent();
  const anchors = group.filter((entry) => appChannels(guildId, entry.id).length > 0);
  if (anchors.length > 1) throw stale();
  const isPreview = anchors.length ? anchors[0].id !== id : app.name.endsWith(previewSuffix);
  const other = isPreview ? undefined : group[1];
  const preview = other && { name: other.name, removable: canManageApp(guildId, other) };
  const all = appChannels(guildId, id);
  const disposition = all.map((channel) => channelDisposition(channel, guildId));
  const channels = disposition.includes("hidden") ? [] : all.filter((_, i) => disposition[i] === "delete");
  const kept = all.filter((_, i) => disposition[i] === "keep");
  const managed = canManageApp(guildId, app);
  const canRemoveRest = source.kind === "channel" && apps.has(id) && preview?.removable !== false && channels.length === all.length && managed;
  if (source.kind === "integration" && !managed) throw stale();
  valid = () => {
    if (getGuild(guildId)?.name !== guildName || canManageApp(guildId, app) !== managed ||
      (other && canManageApp(guildId, other) !== preview?.removable)) return false;
    const anchored = group.filter((entry) => appChannels(guildId, entry.id).length > 0);
    if (anchored.length !== anchors.length || anchored[0]?.id !== anchors[0]?.id) return false;
    const live = appChannels(guildId, id);
    return live.length === all.length && live.every((channel, i) => channel.id === all[i].id && channel.name === all[i].name &&
      channelDisposition(channel, guildId) === disposition[i]);
  };
  return { guildName, appName: app.name, isPreview, preview, channels, kept, canRemoveRest,
    async submit(options) {
      session.assertCurrent();
      if (source.kind === "channel") {
        if (!options.rest) return session.request("DELETE", `/channels/${source.channel.id}`);
        if (!canRemoveRest) throw stale();
        return session.request("POST", `/conjure/projects/${project}/unpublish`, { guild_id: guildId, also_remove_preview_bot: true });
      }
      if (isPreview) {
        if (source.kind === "project") throw stale();
        const path = source.kind === "kick" ? `members/${source.botId}` : `integrations/${source.row.id}`;
        return session.request("DELETE", `/guilds/${guildId}/${path}`);
      }
      if ((options.preview && !preview?.removable) || (options.channels && !channels.length)) throw stale();
      return session.request("POST", `/conjure/projects/${project}/unpublish`, {
        guild_id: guildId, delete_channels: options.channels, also_remove_preview_bot: options.preview,
      });
    },
  };
}
