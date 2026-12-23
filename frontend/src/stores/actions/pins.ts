import { ChannelType, type Channel } from "@/discord/types";
import { Permissions } from "@/utils/permissions";
import { getChannel, isListedConversation, isPrivateChannel, isThread } from "../channel";
import { getGuild, isUnavailable } from "../guild";
import { can } from "../permission";
import { ChannelFlags, isPinned } from "../userGuildSettings";
import { updateChannelOverrideSettings } from "./channels";

export function canPinChannel(channel: Channel): boolean {
  if (isPrivateChannel(channel)) return isListedConversation(channel);
  const guild = getGuild(channel.guild_id);
  return guild != null && !guild.geo_restricted && !isUnavailable(guild.id) &&
    channel.type !== ChannelType.GUILD_CATEGORY && channel.type !== ChannelType.GUILD_DIRECTORY &&
    !isThread(channel) && can(Permissions.VIEW_CHANNEL, channel);
}

export async function setChannelPinned(id: string, pinned: boolean): Promise<void> {
  const channel = getChannel(id);
  if (!channel || !canPinChannel(channel) || isPinned(channel) === pinned) return;
  const guildId = channel.guild_id ?? null;
  const bits = ChannelFlags.FAVORITED | (guildId == null ? 0 : ChannelFlags.OPT_IN_ENABLED);
  await updateChannelOverrideSettings(guildId, id, (flags) => ({
    flags: pinned ? flags | bits : flags & ~ChannelFlags.FAVORITED,
  }));
}
