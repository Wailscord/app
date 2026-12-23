import type { ApplicationRecord } from "@/discord/games";
import { ChannelType, type Channel } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { getChannel } from "../channel";
import { canEditChannel, canViewGuildContent } from "../channelAccess";
import { getGuildExperimentBucket } from "../experiments";
import { getGuild, isJoinedGuild } from "../guild";
import { can } from "../permission";
import { MANAGE_CHANNEL } from "./channelSettings";
import { privatePanelSession, type PrivatePanelSession } from "./privatePanelSession";

export const appChannelExperiment = murmurhash3("2026-07-app-channels");
export const appChannelPermissions = ["MANAGE_CHANNELS", "MANAGE_ROLES", "VIEW_CHANNEL", "SEND_MESSAGES", "EMBED_LINKS",
  "ATTACH_FILES", "READ_MESSAGE_HISTORY", "ADD_REACTIONS", "USE_EXTERNAL_EMOJIS"] as const;
const assignmentMask = appChannelPermissions.reduce((mask, key) => mask | Permissions[key], 0n);

export interface AppChannelTarget {
  guildId: string;
  channelId: string | null;
  editing: boolean;
}

interface AppRow {
  application: Pick<ApplicationRecord, "id" | "name" | "icon">;
  status: { supported: boolean; reason?: number };
}
export interface ChannelAppOption {
  id: string;
  name: string;
  icon?: string | null;
  reason?: MessageKey;
}
export interface ChannelAppSelection {
  app: ChannelAppOption;
  target: AppChannelTarget;
  previous: string | null;
  session: PrivatePanelSession;
}

export function canConfigureAppChannel({ guildId, channelId, editing }: AppChannelTarget) {
  if (!snowflake(guildId) || !isJoinedGuild(guildId) || !canViewGuildContent(guildId)) return false;
  const channel = getChannel(channelId);
  if (channelId != null && (!snowflake(channelId) || channel?.guild_id !== guildId)) return false;
  if (editing) return channel?.type === ChannelType.GUILD_APP && canEditChannel(channel) && can(assignmentMask, channel);
  return getGuildExperimentBucket(guildId, appChannelExperiment) === 1 && (!channel || channel.type === ChannelType.GUILD_CATEGORY) &&
    can(MANAGE_CHANNEL, channel ?? getGuild(guildId));
}

async function choices(session: PrivatePanelSession, { guildId, channelId }: AppChannelTarget) {
  const { items } = await session.request<{ items: AppRow[] }>("GET", `/guilds/${guildId}/embedded-applications`, undefined,
    { surface: ["1"], ...(channelId && { channel_id: [channelId] }) });
  session.assertCurrent();
  const options = new Map<string, ChannelAppOption>();
  for (const { application, status } of items) {
    const { id, name, icon } = application;
    if (!snowflake(id) || typeof name !== "string" || !name.trim() || options.has(id) || (icon != null && typeof icon !== "string")) {
      throw new Error(t("Sd9D/R"));
    }
    const reason = status?.supported === true && !status.reason ? undefined : status?.reason === 1 ? "V4y5nG" : status?.reason === 2 ? "iUWcU/" : "GZa4J0";
    options.set(id, { id, name, icon, reason });
  }
  return options;
}

export async function loadChannelApps(target: AppChannelTarget, mounted: () => boolean) {
  const session = privatePanelSession(() => mounted() && canConfigureAppChannel(target));
  const options = await choices(session, target);
  const rows = [...options.values()].sort((a, b) => Number(!!a.reason) - Number(!!b.reason) || a.name.localeCompare(b.name));
  return { rows, select(id: string): ChannelAppSelection | undefined {
    const app = options.get(id);
    if (!app || app.reason) return;
    return { app, target, previous: target.editing ? getChannel(target.channelId)?.application_id ?? null : null, session };
  } };
}

export async function writeAppChannel(selection: ChannelAppSelection, target: AppChannelTarget, body: Partial<Channel>, assertWritable?: () => void) {
  const { app, previous, session } = selection;
  const { guildId, editing, channelId } = target;
  if (selection.target.guildId !== guildId || selection.target.channelId !== channelId || selection.target.editing !== editing ||
    app.reason || !canConfigureAppChannel(target)) throw new Error(t("RW4lJz"));
  const current = () => !editing || (getChannel(channelId)?.application_id ?? null) === previous;
  const beforeWrite = () => {
    assertWritable?.();
    if (!current() || (body.permission_overwrites?.length && !can(Permissions.MANAGE_ROLES, getChannel(channelId) ?? getGuild(guildId)))) {
      throw new DOMException(t("4P+Xgt"), "AbortError");
    }
  };
  beforeWrite();
  const fresh = (await choices(session, target)).get(app.id);
  if (!fresh || fresh.name !== app.name || fresh.reason) throw new Error(t(fresh?.reason ?? "GZa4J0"));
  const result = await session.request<Channel>(editing ? "PATCH" : "POST", editing ? `/channels/${channelId}` : `/guilds/${guildId}/channels`,
    { ...body, application_id: app.id }, undefined, beforeWrite, undefined, editing ? undefined : 201);
  session.assertCurrent();
  if (!snowflake(result.id) || result.guild_id !== guildId || result.type !== ChannelType.GUILD_APP || result.application_id !== app.id ||
    (editing ? result.id !== channelId || !current() && getChannel(channelId)?.application_id !== app.id : (result.parent_id ?? null) !== channelId)) {
    throw new Error(t("4P+Xgt"));
  }
  return result;
}
