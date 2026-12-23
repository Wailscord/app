import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { t } from "@/i18n";
import { Permissions } from "@/utils/permissions";
import { getChannel, getChannelTree } from "../channel";
import { readJSON, writeJSON } from "../core";
import { getGuilds, isUnavailable } from "../guild";
import { can } from "../permission";
import { getCurrentUserId } from "../user";
import { api } from "./messages";

export interface FollowDestination {
  guildId: string;
  channelId: string;
}

const destinationKey = (userId: string) => `ChannelFollowingDestination:${userId}`;

export function lastFollowDestination(userId: string) {
  return readJSON<FollowDestination | null>(destinationKey(userId), null);
}

function canReceive(channel: Channel, guildId: string) {
  return channel.guild_id === guildId && channel.type === ChannelType.GUILD_TEXT &&
    can(Permissions.VIEW_CHANNEL | Permissions.MANAGE_WEBHOOKS, channel);
}

export function getFollowDestinations() {
  const destinations = new Map<string, { guild: Guild; channels: Channel[] }>();
  for (const guild of getGuilds()) {
    if (isUnavailable(guild.id)) continue;
    const channels: Channel[] = [];
    for (const group of getChannelTree(guild.id)) {
      for (const channel of group.channels) if (canReceive(channel, guild.id)) channels.push(channel);
    }
    if (channels.length) destinations.set(guild.id, { guild, channels });
  }
  return destinations;
}

export async function followChannel(userId: string, sourceId: string, { guildId, channelId }: FollowDestination): Promise<void> {
  const source = getChannel(sourceId);
  const target = getChannel(channelId);
  if (getCurrentUserId() !== userId || source?.type !== ChannelType.GUILD_ANNOUNCEMENT || !source.guild_id ||
    isUnavailable(source.guild_id) || !can(Permissions.VIEW_CHANNEL, source) ||
    !target || isUnavailable(guildId) || !canReceive(target, guildId)) {
    throw new Error(t("RW4lJz"));
  }
  const result = await api<{ channel_id: string; webhook_id: string }>("POST", `/channels/${source.id}/followers`, {
    webhook_channel_id: target.id,
  });
  if (result?.channel_id !== sourceId || typeof result.webhook_id !== "string" || !result.webhook_id) {
    throw new Error(t("LgwhuN"));
  }
  writeJSON(destinationKey(userId), { guildId, channelId });
}
