import { ChannelType, type Channel, type Message, type User } from "@/discord/types";
import {
  getChannel, getCurrentUserId, getGuild, getSettings, getUser, hasJoinedThread, hasUnread, isActiveThread,
  isBlockedOrIgnored, isChannelMuted, isChannelOrParentOptedIn, isGuildOrCategoryOrChannelMuted, isJoinedGuild,
  isListedConversation, isOptInEnabled, isPrivateChannel, isThread, isVoiceChannel, mentionsUser, MessageNotifications,
  resolvedMessageNotifications, resolveUnreadSetting, ThreadMemberFlags, threadNotificationSetting, UnreadSetting,
  useNewNotifications, useReadStateStore,
} from "@/stores";
import { canReadHistory } from "@/stores/channelAccess";
import { getRolePreview } from "@/stores/rolePreview";
import { compareIds, idFromTimestamp, snowflake } from "@/utils/snowflake";
import { hasFlag, isHistoryMessage, MessageFlags } from "@/views/chat/constants";
import { messageRestriction } from "@/views/chat/restrictions";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { mentionChannel, type MentionQuery } from "../mentions";

function spammer(user?: User) {
  return (((user?.flags ?? 0) | (user?.public_flags ?? 0)) & (1 << 20)) !== 0;
}

export function readable(channel: Channel, sender?: string) {
  if (!snowflake(channel.id)) return false;
  if (isPrivateChannel(channel)) {
    if (!isListedConversation(channel) || channel.guild_id != null) return false;
    if (channel.type === ChannelType.DM) {
      const recipients = dmRecipientIds(channel);
      if (recipients.size !== 1) return false;
      const [id] = recipients;
      if (!snowflake(id) || isBlockedOrIgnored(id) || spammer(getUser(id))) return false;
      if (sender != null && sender !== id && sender !== getCurrentUserId()) return false;
    }
  } else {
    if (!snowflake(channel.guild_id) || !isJoinedGuild(channel.guild_id) || getRolePreview(channel.guild_id)) return false;
    if (channel.type !== ChannelType.GUILD_TEXT && channel.type !== ChannelType.GUILD_ANNOUNCEMENT &&
        channel.type !== ChannelType.GUILD_APP && !isThread(channel) && !isVoiceChannel(channel)) return false;
  }
  return canReadHistory(channel);
}

export function notificationChannel(message: Message): Channel | undefined {
  const channel = getChannel(message.channel_id);
  if (!channel || channel.id !== message.channel_id || !getCurrentUserId() || !snowflake(message.id) ||
      (message.guild_id != null && message.guild_id !== channel.guild_id)) return;
  const author = message.author;
  if (!snowflake(author?.id) || isBlockedOrIgnored(author.id) || spammer(author) || spammer(getUser(author.id)) ||
      !isHistoryMessage(message) || hasFlag(message.flags, MessageFlags.LOADING) || messageRestriction(message)) return;
  if (readable(channel, author.id)) return channel;
}

export function notifiesAll(channel: Channel): boolean {
  if (!readable(channel)) return false;
  const { id, guild_id: guildId } = channel;
  if (isPrivateChannel(channel)) return !isGuildOrCategoryOrChannelMuted(null, id);
  if (resolveUnreadSetting(channel) === UnreadSetting.ONLY_MENTIONS) return false;
  if (isThread(channel)) {
    if (!isActiveThread(channel) || !hasJoinedThread(channel) || isChannelMuted(guildId, id) ||
        threadNotificationSetting(channel) !== ThreadMemberFlags.ALL_MESSAGES) return false;
    if (((channel.member?.flags ?? 0) & ThreadMemberFlags.ALL_MESSAGES) !== 0) return true;
    const parent = getChannel(channel.parent_id);
    return !!parent && resolveUnreadSetting(parent) !== UnreadSetting.ONLY_MENTIONS;
  }
  if (isGuildOrCategoryOrChannelMuted(guildId, id) || (isOptInEnabled(guildId) && !isChannelOrParentOptedIn(channel))) return false;
  const level = resolvedMessageNotifications(channel);
  return useNewNotifications() ? level !== MessageNotifications.NO_MESSAGES : level === MessageNotifications.ALL_MESSAGES;
}

export function filteredMention(message: Message, channel: Channel, query: MentionQuery, userId: string): boolean {
  const guildId = channel.guild_id;
  if (!guildId || isGuildOrCategoryOrChannelMuted(guildId, channel.id) || !mentionChannel(message, query)) return false;
  const level = resolvedMessageNotifications(channel);
  if (level === MessageNotifications.ALL_MESSAGES) return true;
  const settings = getSettings(guildId);
  return level === MessageNotifications.ONLY_MENTIONS && mentionsUser(message, userId, settings.suppress_everyone, settings.suppress_roles);
}

export function notificationUnread(channel: Channel, id: string): boolean {
  if (!hasUnread(channel.id)) return false;
  const ack = useReadStateStore.getState().states.get(channel.id)?.ackMessageId;
  if (ack != null) return compareIds(id, ack) > 0;
  if (!channel.guild_id) return true;
  const joined = Date.parse(getGuild(channel.guild_id)?.joined_at ?? "");
  return Number.isFinite(joined) && compareIds(id, idFromTimestamp(joined)) > 0;
}
