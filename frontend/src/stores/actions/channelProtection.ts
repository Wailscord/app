import { t } from "@/i18n";
import { Permissions } from "@/utils/permissions";
import { getChannel, isThread } from "../channel";
import { getGuild, isUnavailable } from "../guild";
import { can } from "../permission";
import { privatePanelSession } from "./privatePanelSession";
import { loadGuideDraft } from "./serverOnboardingGuide";

export async function guideChannelBlock(guildId: string, channelId: string) {
  const guild = getGuild(guildId);
  if (!guild || isUnavailable(guildId)) throw new Error(t("RW4lJz"));
  if (!guild.features.includes("COMMUNITY") || !guild.features.includes("GUILD_ONBOARDING") ||
    !guild.features.includes("GUILD_SERVER_GUIDE")) return;
  const session = privatePanelSession(() => {
    const channel = getChannel(channelId);
    return channel?.guild_id === guildId && !isUnavailable(guildId) && can(Permissions.VIEW_CHANNEL, channel) &&
      (can(Permissions.MANAGE_CHANNELS, channel) || can(Permissions.MANAGE_ROLES, channel));
  });
  const guide = await loadGuideDraft(guild, session);
  if (guide.new_member_actions.some(row => row.channel_id === channelId)) return "todo" as const;
  if (guide.resource_channels.some(row => row.channel_id === channelId)) return "resource" as const;
}

export function communityUpdatesChannel(guildId: string, channelId: string) {
  const guild = getGuild(guildId);
  return guild?.public_updates_channel_id === channelId && guild.features.includes("COMMUNITY");
}

export async function deletionBlock(channelId: string) {
  const channel = getChannel(channelId);
  if (!channel?.guild_id || isThread(channel)) return;
  if (communityUpdatesChannel(channel.guild_id, channelId)) return "updates" as const;
  return guideChannelBlock(channel.guild_id, channelId);
}
