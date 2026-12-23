import type { ReactNode } from "react";
import { ChannelType, type Channel, type ChannelOverride } from "@/discord/types";
import { t, tx } from "@/i18n";
import {
  ChannelFlags, GuildFlags, MessageNotifications, computePermissions, getChannelTree, getGuild, isMuteActive, isVoiceChannel, setting,
} from "@/stores";
import { canViewGuildContent } from "@/stores/channelAccess";
import { Permissions } from "@/utils/permissions";
import { browseGroups } from "@/views/guilds/browseChannels";

export const NOTIFY_HIGHLIGHTS_DISABLED = 1;
export const NOTIFY_HIGHLIGHTS_ENABLED = 2;

export interface NotificationLevel {
  setting: number;
  label: () => ReactNode;
  allUnreads?: boolean;
}

export const GUILD_LEVELS: NotificationLevel[] = [
  { setting: MessageNotifications.ALL_MESSAGES, label: () => t("n/bTaY") },
  { setting: MessageNotifications.ONLY_MENTIONS, label: () => tx("L2hmYy") },
  { setting: MessageNotifications.NO_MESSAGES, label: () => t("CtVGyQ") },
];
const hybrid = { setting: MessageNotifications.ONLY_MENTIONS, label: () => t("JzbSEY"), allUnreads: true };
const modernLevels = [GUILD_LEVELS[0], hybrid, GUILD_LEVELS[1], GUILD_LEVELS[2]];

export function notificationLevels(modern: boolean): NotificationLevel[] {
  return modern ? modernLevels : GUILD_LEVELS;
}

export function selectedLevel(level: number, modern: boolean, allUnreads: boolean) {
  if (modern && level === MessageNotifications.ONLY_MENTIONS && allUnreads) return hybrid;
  return GUILD_LEVELS.find((item) => item.setting === level);
}

export function levelPatch(flags: number, level: Pick<NotificationLevel, "setting" | "allUnreads">, modern: boolean, channel: boolean) {
  const patch: Pick<ChannelOverride, "message_notifications" | "flags"> = { message_notifications: level.setting };
  if (modern) {
    const { UNREADS_ALL_MESSAGES: all, UNREADS_ONLY_MENTIONS: mentions } = channel ? ChannelFlags : GuildFlags;
    patch.flags = flags & ~(all | mentions);
    if (level.setting !== MessageNotifications.NULL) {
      patch.flags |= level.allUnreads || level.setting === MessageNotifications.ALL_MESSAGES ? all : mentions;
    }
  }
  return patch;
}

export function hasOverride(override: ChannelOverride | undefined, modern: boolean) {
  if (!override) return false;
  return override.message_notifications !== MessageNotifications.NULL || isMuteActive(override) ||
    (modern && ((override.flags ?? 0) & (ChannelFlags.UNREADS_ALL_MESSAGES | ChannelFlags.UNREADS_ONLY_MENTIONS)) !== 0);
}

export interface OverrideTarget {
  channel: Channel;
  category?: string | null;
  count?: number;
}

export function overrideTargets(guildId: string): OverrideTarget[] {
  if (!canViewGuildContent(guildId)) return [];
  const targets: OverrideTarget[] = [];
  for (const { category, channels } of browseGroups(guildId, getChannelTree(guildId), "")) {
    if (category) targets.push({ channel: category, count: channels.length });
    for (const channel of channels) {
      if (!isVoiceChannel(channel)) targets.push({ channel, category: category?.name });
    }
  }
  return targets;
}

export function supportsHybrid(channel: Channel) {
  return channel.type === ChannelType.GUILD_TEXT || channel.type === ChannelType.GUILD_CATEGORY ||
    channel.type === ChannelType.GUILD_ANNOUNCEMENT || channel.type === ChannelType.GUILD_FORUM;
}

const activityPermissions = Permissions.BAN_MEMBERS | Permissions.KICK_MEMBERS | Permissions.MODERATE_MEMBERS | Permissions.MANAGE_GUILD;

export function canSetActivityAlerts(guildId: string): boolean {
  const guild = getGuild(guildId);
  return !!guild && canViewGuildContent(guildId) && (computePermissions(guild) & activityPermissions) !== 0n;
}

export type AlertFlag = "disableRaidAlertNag" | "disableRaidAlertPush";

export function activityPatch(guildId: string, key: AlertFlag, enabled: boolean) {
  if (!canSetActivityAlerts(guildId)) throw new Error(t("RW4lJz"));
  const all = setting("guilds", "guilds") as Record<string, object> | undefined;
  return { guilds: { guilds: { ...all, [guildId]: { ...all?.[guildId], [key]: !enabled } } } };
}
