import { ChannelType } from "@/discord/types";
import { channelPath, splitThreadPath } from "@/router";
import { getChannel, getForumParent, isListedConversation } from "./channel";
import { channelBarrier } from "./channelAccess";
import { getGuild, isUnavailable } from "./guild";
import { can } from "./permission";
import { Permissions } from "@/utils/permissions";

export function channelLink(id: string, guildId: string | null) {
  const channel = getChannel(id);
  if (!channel || (channel.guild_id ?? null) !== guildId) return;
  if (!guildId) {
    if (!isListedConversation(channel)) return;
  } else if (channel.type === ChannelType.GUILD_CATEGORY) {
    if (isUnavailable(guildId) || !can(Permissions.VIEW_CHANNEL, channel)) return;
  } else if (channelBarrier(channel, guildId) === "denied") return;
  const parent = getForumParent(channel);
  if (guildId && parent?.type === ChannelType.GUILD_MEDIA) {
    const guild = getGuild(guildId);
    if (guild?.features.some((f) => f === "CREATOR_MONETIZABLE" || f === "CREATOR_MONETIZABLE_PROVISIONAL")) {
      return `https://discord.com${splitThreadPath(guildId, parent.id, id, id)}`;
    }
  }
  return `https://discord.com${channelPath(guildId, id)}`;
}
