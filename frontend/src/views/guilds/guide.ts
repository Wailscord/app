import { ChannelType, type Channel } from "@/discord/types";
import { getCurrentUserId, getGuild, isUnavailable } from "@/stores";
import { api, DiscordAPIError } from "@/stores/actions";
import type { GuideResource } from "@/stores/actions/serverOnboardingGuide";
import { browsableChannel } from "./browseChannels";

interface GuideItem extends Pick<GuideResource, "channel_id" | "title" | "icon" | "emoji"> {
  description?: string | null;
  action_type?: number;
}

export interface ServerGuide {
  guild_id: string;
  enabled: boolean;
  welcome_message?: { author_ids: string[]; message: string } | null;
  new_member_actions?: GuideItem[] | null;
  resource_channels?: GuideItem[] | null;
}

export function guideGuild(guildId: string, accountId: string | null) {
  if (!accountId || getCurrentUserId() !== accountId || isUnavailable(guildId)) return;
  const guild = getGuild(guildId);
  return guild?.features.includes("COMMUNITY") ? guild : undefined;
}

export async function fetchGuide(guildId: string, accountId: string): Promise<ServerGuide | null> {
  if (!guideGuild(guildId, accountId)) return null;
  try {
    const guide = await api<ServerGuide | null>("GET", `/guilds/${guildId}/new-member-welcome`);
    if (!guide?.enabled || guide.guild_id !== guildId || !guideGuild(guildId, accountId)) return null;
    return guide;
  } catch (error) {
    if (error instanceof DiscordAPIError && error.status === 404) return null;
    throw error;
  }
}

export function guideChannel(guildId: string, channelId: string) {
  const channel = browsableChannel(guildId, channelId);
  return channel?.type === ChannelType.GUILD_CATEGORY ? undefined : channel;
}

export interface GuideRow {
  item: GuideItem;
  channel: Channel;
  selected: boolean;
}

export function guideItems({ guild_id, new_member_actions, resource_channels }: ServerGuide, itemId?: string, newcomer = true) {
  let found = false;
  function visible(items: GuideItem[] | null | undefined) {
    const rows: GuideRow[] = [];
    for (const item of items ?? []) {
      const channel = guideChannel(guild_id, item.channel_id);
      if (!channel) continue;
      const selected = !found && itemId === channel.id;
      found ||= selected;
      rows.push({ item, channel, selected });
    }
    return rows;
  }
  const tasks = newcomer ? visible(new_member_actions) : [];
  const resources = visible(resource_channels);
  return { tasks, resources, found };
}
