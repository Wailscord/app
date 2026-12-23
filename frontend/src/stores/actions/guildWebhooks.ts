import { ChannelType, type Channel, type User } from "@/discord/types";
import { Permissions as P } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { getChannel, getGuildChannels, isModeratorReportChannel } from "../channel";
import { canViewGuildContent, channelBarrier } from "../channelAccess";
import { getGuild, isJoinedGuild, isLurkingGuild } from "../guild";
import { can } from "../permission";
import { canUnlink } from "./guildIntegrations";
import { DiscordAPIError } from "./messages";
import { privatePanelSession } from "./privatePanelSession";

export interface GuildWebhook {
  id: string;
  guild_id: string;
  channel_id: string;
  type: 1 | 2 | 3;
  name: string;
  avatar: string | null;
  application_id?: string | null;
  user?: Pick<User, "username" | "discriminator">;
  source_channel?: { id: string; name: string };
  source_guild?: { id: string; name: string };
}

export interface WebhookFields {
  name: string;
  channel_id: string;
  avatar?: string | null;
}

export interface WebhookGroups {
  custom: GuildWebhook[];
  followed: GuildWebhook[];
  applications: Map<string, GuildWebhook[]>;
}

export interface WebhookActions {
  save(fields: WebhookFields, row: GuildWebhook | undefined, active: () => boolean): Promise<GuildWebhook | undefined>;
  remove(row: GuildWebhook, active: () => boolean): Promise<GuildWebhook | undefined>;
  canCopy(row: GuildWebhook): boolean;
  copy(row: GuildWebhook): Promise<void>;
}

type Response = GuildWebhook & { token?: string };
const targets = new Set<number>([ChannelType.GUILD_TEXT, ChannelType.GUILD_ANNOUNCEMENT, ChannelType.GUILD_FORUM,
  ChannelType.GUILD_MEDIA, ChannelType.GUILD_VOICE, ChannelType.GUILD_STAGE_VOICE, ChannelType.GUILD_APP]);

export function canManageGuildWebhooks(guildId: string) {
  return canViewGuildContent(guildId) && !isLurkingGuild(guildId) && can(P.MANAGE_WEBHOOKS, getGuild(guildId));
}

function destination(channel: Channel | undefined, guildId: string, follower: boolean) {
  return channel?.guild_id === guildId && (follower ? channel.type === ChannelType.GUILD_TEXT : targets.has(channel.type)) &&
    !isModeratorReportChannel(channel) && !channelBarrier(channel, guildId) && can(P.MANAGE_WEBHOOKS, channel);
}

export function canManageChannelIntegrations(channel: Channel): boolean {
  const live = getChannel(channel.id);
  if (!live?.guild_id || live.guild_id !== channel.guild_id || live.type !== channel.type ||
    !targets.has(live.type) || isModeratorReportChannel(live)) return false;
  return canUnlink(live) || canManageChannelWebhooks(live.guild_id, live.id);
}

export function canManageChannelWebhooks(guildId: string, channelId: string) {
  return isJoinedGuild(guildId) && destination(getChannel(channelId), guildId, false);
}

export function webhookChannels(guildId: string, channelId?: string) {
  const allowed = channelId === undefined ? canManageGuildWebhooks(guildId) : canManageChannelWebhooks(guildId, channelId);
  return allowed ? getGuildChannels(guildId).filter((channel) => destination(channel, guildId, false)) : [];
}

export function groupWebhooks(rows: readonly GuildWebhook[], channels: readonly Channel[], applicationIds: ReadonlySet<string>): WebhookGroups {
  const custom: GuildWebhook[] = [], followed: GuildWebhook[] = [];
  const applications = new Map<string, GuildWebhook[]>();
  const available = new Map(channels.map((c) => [c.id, c]));
  for (const row of rows) {
    const channel = available.get(row.channel_id);
    if (!channel || row.guild_id !== channel.guild_id) continue;
    if (row.application_id && applicationIds.has(row.application_id)) {
      const existing = applications.get(row.application_id);
      if (existing) existing.push(row);
      else applications.set(row.application_id, [row]);
    } else if (row.type === 2) followed.push(row);
    else custom.push(row);
  }
  return { custom, followed, applications };
}

function invalid(): never {
  throw new DiscordAPIError(400, { code: 50035 });
}

function project(row: Response, guildId: string): GuildWebhook {
  if (!row || row.guild_id !== guildId || !snowflake(row.id) || !snowflake(row.channel_id) ||
    ![1, 2, 3].includes(row.type) || typeof row.name !== "string" ||
    (row.application_id != null && !snowflake(row.application_id)) ||
    (row.avatar != null && (typeof row.avatar !== "string" || !/^[\w-]+$/.test(row.avatar)))) invalid();
  return {
    id: row.id, type: row.type, guild_id: guildId, channel_id: row.channel_id, name: row.name,
    avatar: row.avatar ?? null, application_id: row.application_id,
    user: row.user && { username: row.user.username, discriminator: row.user.discriminator },
    source_channel: row.source_channel && { id: row.source_channel.id, name: row.source_channel.name },
    source_guild: row.source_guild && { id: row.source_guild.id, name: row.source_guild.name },
  };
}

interface WebhookEntry {
  row: GuildWebhook;
  token?: string;
}

function entry(row: GuildWebhook, token?: string): WebhookEntry {
  return { row, token: row.type === 1 && typeof token === "string" && /^[\w.-]+$/.test(token) ? token : undefined };
}

function readEntries(result: Response[], guildId: string, channelId?: string) {
  if (!Array.isArray(result)) invalid();
  const next = new Map<string, WebhookEntry>();
  for (const item of result) {
    const row = project(item, guildId);
    if ((channelId !== undefined && channelId !== row.channel_id) || next.has(row.id)) invalid();
    if (destination(getChannel(row.channel_id), guildId, false)) next.set(row.id, entry(row, item.token));
  }
  return next;
}

export function openGuildWebhooks(guildId: string, mounted: () => boolean, channelId?: string) {
  const panel = privatePanelSession(() => mounted() && (channelId === undefined
    ? canManageGuildWebhooks(guildId) : canManageChannelWebhooks(guildId, channelId)));
  const path = channelId === undefined ? `/guilds/${guildId}/webhooks` : `/channels/${channelId}/webhooks`;
  let entries = new Map<string, WebhookEntry>();
  let revision = 0;
  let writing = false;
  const snapshot = () => Array.from(entries.values(), ({ row }) => row);
  const inScope = (id: string) => channelId === undefined || channelId === id;
  const current = (row: GuildWebhook) => entries.get(row.id)?.row === row && inScope(row.channel_id) &&
    destination(getChannel(row.channel_id), guildId, false);

  async function list() {
    const read = ++revision;
    let result: Response[];
    try {
      result = await panel.request<Response[]>("GET", path);
    } catch (error) {
      if (read === revision && error instanceof DiscordAPIError && [401, 403, 404].includes(error.status)) entries.clear();
      throw error;
    }
    panel.assertCurrent();
    if (read !== revision || writing) throw new DOMException("Superseded webhook list", "AbortError");
    entries = readEntries(result, guildId, channelId);
    return snapshot();
  }

  async function change(active: () => boolean, row: GuildWebhook | undefined, fields?: WebhookFields) {
    if (writing) invalid();
    const name = fields?.name.trim(), targetId = fields?.channel_id;
    if (fields && (!targetId || !name || name.length > 80 || (fields.avatar !== undefined && (!row || row.type === 2)))) invalid();
    const assertWrite = () => {
      panel.assertCurrent();
      if (!active() || (row && !current(row))) throw new DOMException("Webhook access changed", "AbortError");
      if (targetId === undefined) return;
      const movingFollower = row?.type === 2 && row.channel_id !== targetId;
      if ((!row && !inScope(targetId)) || !destination(getChannel(targetId), guildId, movingFollower)) {
        throw new DOMException("Webhook destination unavailable", "AbortError");
      }
    };
    revision++;
    writing = true;
    try {
      if (!fields) {
        if (!row) invalid();
        const result = await panel.request<unknown>("DELETE", `/webhooks/${row.id}`, undefined, undefined, assertWrite);
        assertWrite();
        if (result != null) invalid();
        entries.delete(row.id);
        return;
      }
      const response = row
        ? await panel.request<Response>("PATCH", `/webhooks/${row.id}`, { name, channel_id: targetId,
          ...(fields.avatar !== undefined && { avatar: fields.avatar }) }, undefined, assertWrite)
        : await panel.request<Response>("POST", `/channels/${targetId}/webhooks`, { name }, undefined, assertWrite);
      assertWrite();
      const saved = project(response, guildId);
      if (saved.channel_id !== targetId || (row ? saved.id !== row.id || saved.type !== row.type ||
        (saved.application_id ?? null) !== (row.application_id ?? null) : entries.has(saved.id) || saved.type !== 1 || saved.application_id != null)) invalid();
      if (inScope(saved.channel_id)) entries.set(saved.id, entry(saved, response.token));
      else entries.delete(saved.id);
      return saved;
    } finally { writing = false; }
  }

  return {
    list, snapshot,
    save: (fields: WebhookFields, row?: GuildWebhook, active = mounted) => change(active, row, fields),
    remove: (row: GuildWebhook, active = mounted) => change(active, row),
    canCopy: (row: GuildWebhook) => current(row) && !!entries.get(row.id)?.token,
    async copy(row: GuildWebhook) {
      panel.assertCurrent();
      const token = entries.get(row.id)?.token;
      if (!token || !current(row) || writing) throw new DOMException("Unavailable webhook URL", "AbortError");
      await navigator.clipboard.writeText(`https://discord.com/api/webhooks/${row.id}/${token}`);
      panel.assertCurrent();
    },
  };
}
