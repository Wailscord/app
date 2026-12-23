import type { Channel, Message, User } from "@/discord/types";
import { t } from "@/i18n";
import { getChannel, isVoiceChannel } from "@/stores/channel";
import { canReadHistory, channelBarrier } from "@/stores/channelAccess";
import { getGuild, isJoinedGuild } from "@/stores/guild";
import { getMember } from "@/stores/member";
import { can } from "@/stores/permission";
import { isBlockedOrIgnored } from "@/stores/relationship";
import { getCurrentUser, getUser } from "@/stores/user";
import { liveInviteStream } from "@/stores/voiceInvites";
import { displayName } from "@/utils/names";
import { Permissions } from "@/utils/permissions";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { MessageType } from "../../constants";
import { callHistory } from "../presentation";

export function guildNoticeAccount(message: Message, channel: Channel) {
  const guildId = channel.guild_id;
  if (!guildId || message.channel_id !== channel.id || (message.guild_id != null && message.guild_id !== guildId) ||
    message.webhook_id != null || !isJoinedGuild(guildId)) return;
  const account = getCurrentUser()?.id;
  const current = getChannel(channel.id);
  if (!account || !current || current.type !== channel.type || channelBarrier(current, guildId)) return;
  const member = getMember(guildId, account);
  if (member?.pending || (!member && getGuild(guildId)?.owner_id !== account)) return;
  return account;
}

export function voiceSessionChannel(message: Message, channel: Channel) {
  const ref = message.message_reference;
  const guildId = channel.guild_id;
  if (!guildId || !ref?.channel_id || ref.type === 1 || (ref.guild_id != null && ref.guild_id !== guildId)) return;
  if (message.type === MessageType.GUILD_STREAM && (ref.guild_id !== guildId || !canReadHistory(channel))) return;
  const room = getChannel(ref.channel_id);
  if (room && room.guild_id === guildId && isVoiceChannel(room) && !channelBarrier(room, guildId) && can(Permissions.CONNECT, room)) return room;
}

export function guildStreamData(message: Message, channel: Channel) {
  const author = message.author;
  const username = displayName(getUser(author.id) ?? author, getMember(channel.guild_id, author.id) ?? message.member);
  if (message.call?.ended_timestamp == null) return { username };
  const { duration } = callHistory(message, undefined, undefined);
  if (duration != null) return { username, duration };
}

export function voiceSessionData(message: Message, channel: Channel, room: Channel | undefined) {
  const { duration } = callHistory(message, undefined, undefined);
  const author = getUser(message.author.id) ?? message.author;
  const users: User[] = [author];
  const ids = message.call?.participants;
  if (duration != null && Array.isArray(ids) && (room || !message.message_reference) && !hidePersonalInformation(useStreamerMode.getState())) {
    const seen = new Set([author.id]);
    for (const id of ids) {
      if (seen.has(id) || isBlockedOrIgnored(id) || !getMember(channel.guild_id, id)) continue;
      const user = getUser(id);
      if (!user) continue;
      seen.add(id);
      users.push(user);
    }
  }
  const name = (user: User) => displayName(user, getMember(channel.guild_id, user.id) ?? (user === author ? message.member : undefined));
  const values = {
    username: name(author), username2: users[1] && name(users[1]), username3: users[2] && name(users[2]),
    userCount: users.length, otherCount: users.length - 2, duration,
  };
  return { users, values };
}

export function voiceSessionPreview(message: Message, channel: Channel): string | null {
  if (!guildNoticeAccount(message, channel) || isBlockedOrIgnored(message.author.id)) return null;
  if (message.type === MessageType.GUILD_STREAM) {
    const room = voiceSessionChannel(message, channel);
    if (!room?.guild_id || hidePersonalInformation(useStreamerMode.getState())) return null;
    const values = guildStreamData(message, channel);
    if (!values) return null;
    if (values.duration != null) return t("FP7rUI", values);
    return liveInviteStream({ guildId: room.guild_id, channelId: room.id, channelType: room.type, streamUserId: message.author.id })
      ? t("dMmbGk", values) : null;
  }
  const { values } = voiceSessionData(message, channel, voiceSessionChannel(message, channel));
  return t(values.duration == null ? "HzBfIN" : "atbXuX", values);
}
