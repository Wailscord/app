import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { AnnouncementsIcon, AnnouncementsLockIcon, AnnouncementsSpoilerIcon, AnnouncementsWarningIcon, AppsIcon, AppsLockIcon, AppsSpoilerIcon, AppsWarningIcon, BookCheckIcon, ForumIcon, ForumLockIcon, ForumSpoilerIcon, ForumWarningIcon, GroupIcon, HubIcon, ImageIcon, ImageLockIcon, ImageWarningIcon, StageIcon, StageLockIcon, StageSpoilerIcon, StageWarningIcon, TextIcon, TextLockIcon, TextSpoilerIcon, TextWarningIcon, ThreadIcon, ThreadLockIcon, ThreadWarningIcon, VoiceLockIcon, VoiceNormalIcon, VoiceNormalSpoilerIcon, VoiceWarningIcon } from "@/icons";
import { ChatIcon, ClipsIcon, ExperimentalLfgIcon, ExperimentalLfgLockIcon, FlagIcon, TagIcon, TextControllerIcon } from "@/icons";
import type { IconProps } from "@/icons/icon";
import { getForumParent, isAgeRestrictedChannel, isModeratorReportChannel, isSpoilerChannel, isThread } from "@/stores/channel";
import { GAME_INVITES } from "@/stores/forum";
import { getGuild } from "@/stores/guild";
import { Permissions } from "@/utils";
import type { ComponentType } from "react";

const variants: Record<number, readonly [ComponentType<IconProps>, ComponentType<IconProps>, ComponentType<IconProps>, ComponentType<IconProps>]> = {
  [ChannelType.GUILD_TEXT]: [TextIcon, TextLockIcon, TextWarningIcon, TextSpoilerIcon],
  [ChannelType.GUILD_VOICE]: [VoiceNormalIcon, VoiceLockIcon, VoiceWarningIcon, VoiceNormalSpoilerIcon],
  [ChannelType.GUILD_ANNOUNCEMENT]: [AnnouncementsIcon, AnnouncementsLockIcon, AnnouncementsWarningIcon, AnnouncementsSpoilerIcon],
  [ChannelType.GUILD_FORUM]: [ForumIcon, ForumLockIcon, ForumWarningIcon, ForumSpoilerIcon],
  [ChannelType.GUILD_MEDIA]: [ImageIcon, ImageLockIcon, ImageWarningIcon, ForumSpoilerIcon],
  [ChannelType.GUILD_APP]: [AppsIcon, AppsLockIcon, AppsWarningIcon, AppsSpoilerIcon],
  [ChannelType.GUILD_STAGE_VOICE]: [StageIcon, StageLockIcon, StageWarningIcon, StageSpoilerIcon],
};

export function hasPrivateOverwrite(channel: Channel) {
  return channel.permission_overwrites?.some((o) => o.id === channel.guild_id && (BigInt(o.deny) & Permissions.VIEW_CHANNEL) !== 0n) ?? false;
}

function threadIcon(thread: Channel) {
  if (thread.type === ChannelType.PRIVATE_THREAD) return ThreadLockIcon;
  if (thread.type === ChannelType.MEDIA_THREAD) return ClipsIcon;
  if (isAgeRestrictedChannel(thread)) return ThreadWarningIcon;
  return getForumParent(thread) ? ChatIcon : ThreadIcon;
}

export function channelTypeIcon(channel: Channel, guild = getGuild(channel.guild_id)): ComponentType<IconProps> {
  if (isModeratorReportChannel(channel)) return FlagIcon;
  if (channel.id === guild?.rules_channel_id) return BookCheckIcon;
  if (isThread(channel)) return threadIcon(channel);
  if (channel.type === ChannelType.GUILD_STORE) return TagIcon;
  if (channel.type === ChannelType.GUILD_DIRECTORY) return HubIcon;
  if (channel.type === ChannelType.GROUP_DM) return GroupIcon;
  if (channel.type === ChannelType.GUILD_TEXT && channel.linked_lobby != null) return TextControllerIcon;
  const privateChannel = hasPrivateOverwrite(channel);
  const variant = isAgeRestrictedChannel(channel) ? 2 : isSpoilerChannel(channel) ? 3 : privateChannel ? 1 : 0;
  if (channel.type === ChannelType.GUILD_FORUM && (channel.flags ?? 0) & GAME_INVITES && variant < 2) {
    return privateChannel ? ExperimentalLfgLockIcon : ExperimentalLfgIcon;
  }
  return (variants[channel.type] ?? variants[ChannelType.GUILD_TEXT])[variant];
}

export function ChannelIcon({ channel, guild, className, label }: { channel: Channel; guild?: Guild; className?: string; label?: string | null }) {
  const Icon = channelTypeIcon(channel, guild);
  return <Icon size="refresh_sm" className={className} aria-label={label ?? undefined} />;
}
