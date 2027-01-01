import { ChannelType, type Channel } from "@/discord/types";
import { getChannel, isArchivedThread, isThread } from "@/stores/channel";
import { channelBarrier, historyBarrier } from "@/stores/channelAccess";
import { guildVerification } from "@/stores/guildVerification";
import { can } from "@/stores/permission";
import { channelPath, getRoute, navigate, threadPath } from "@/router";
import { Permissions } from "@/utils/permissions";
import { compareIds } from "@/utils/snowflake";

export function threadCreationRights(parent: Channel, fromMessage = false) {
  const channel = getChannel(parent.id);
  if (!channel?.guild_id || channel.guild_id !== parent.guild_id ||
    (channel.type !== ChannelType.GUILD_TEXT && channel.type !== ChannelType.GUILD_ANNOUNCEMENT) ||
    channelBarrier(channel, channel.guild_id) || guildVerification(channel.guild_id)) return;
  const allowPublic = can(Permissions.CREATE_PUBLIC_THREADS | Permissions.READ_MESSAGE_HISTORY, channel);
  const allowPrivate = !fromMessage && channel.type === ChannelType.GUILD_TEXT && can(Permissions.CREATE_PRIVATE_THREADS, channel);
  if (allowPublic) return allowPrivate ? "both" : "public";
  if (allowPrivate) return "private";
}

export const threadDraft = (channelId: string) => `new-thread:${channelId}`;

export function visibleThread(thread: Channel | undefined, guildId: string, parentId: string): thread is Channel {
  if (!thread || !isThread(thread) || thread.guild_id !== guildId || thread.parent_id !== parentId) return false;
  const barrier = isArchivedThread(thread) ? historyBarrier(thread, guildId) : channelBarrier(thread, guildId);
  return !barrier || barrier === "spoiler";
}

export function openListedThread(guildId: string, parentId: string, id: string, shift: boolean) {
  const route = getRoute();
  const split = shift && route.name === "channel" && !route.threadId;
  navigate(split ? threadPath(guildId, parentId, id) : channelPath(guildId, id));
}

export function latestActivity(a: Channel, b: Channel) {
  return compareIds(b.last_message_id ?? b.id, a.last_message_id ?? a.id) || compareIds(b.id, a.id);
}
