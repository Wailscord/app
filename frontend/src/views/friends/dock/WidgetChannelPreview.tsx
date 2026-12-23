import type { ComponentType, ReactNode } from "react";
import type { Channel, Message, User } from "@/discord/types";
import { t, tx, type MessageKey } from "@/i18n";
import { AttachmentIcon, ImageIcon, LinkIcon, MusicIcon, PhoneCallIcon, PhoneHangUpIcon, StickerIcon, VideoIcon, type IconProps } from "@/icons";
import {
  getChannel, getCurrentUserId, getMember, getMessage, getRelationship, getThreadPreview, getUser,
  getVoiceStatesForChannel, isForumPost, isThread, useMessageStore, useVoiceStateStore,
} from "@/stores";
import { canReadHistory } from "@/stores/channelAccess";
import { displayName, messageStickers, snowflake, timestampFromId } from "@/utils";
import { AttachmentFlags, hasFlag, isHistoryMessage, MessageFlags, MessageType, previewEmbed, sensitiveMedia, showsEmbeds } from "@/views/chat/constants";
import { voiceSessionPreview } from "@/views/chat/message/system/voiceSessionCopy";
import { messageRestriction } from "@/views/chat/restrictions";
import { PreviewText } from "@/views/inbox/center/NotificationPreview";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { guildRoomAllowed, roomText, visiblePeer, type WidgetRoom } from "./widgetChannelAccess";
import { useRoomMessage } from "./widgetRoomMessages";

const joins: MessageKey[] = ["0cuj7l", "MuW+CN", "osqpHX", "5ToSh2", "JEB8ps", "pkOV5T", "kRb1J+", "EmKLY+", "rPtBnb", "5B/ekS", "ESNC3Y", "Iw6d8w", "WecSZ/"];
const ordinary = new Set<number>([MessageType.DEFAULT, MessageType.CHANGELOG, MessageType.REPLY, MessageType.CHAT_INPUT_COMMAND,
  MessageType.CONTEXT_MENU_COMMAND, MessageType.POLL_RESULT, MessageType.AUTO_MODERATION_ACTION]);

function nick(user: User, channel: Channel) {
  return roomText(displayName(getUser(user.id) ?? user, getMember(channel.guild_id, user.id), channel.guild_id ? null : getRelationship(user.id)));
}

function systemPreview(message: Message, channel: Channel, username: string) {
  const { type, content, actor } = message;
  if (content?.includes("||")) return;
  switch (type) {
    case MessageType.RECIPIENT_ADD:
    case MessageType.RECIPIENT_REMOVE: {
      const other = message.mentions?.[0];
      if (!other || !visiblePeer(other.id)) return;
      if (type === MessageType.RECIPIENT_REMOVE && other.id === message.author.id) return t("5v2xa8", { username });
      return t(type === MessageType.RECIPIENT_ADD ? "MMN2Jq" : "L2FyVq", { username, otherUsername: nick(other, channel) });
    }
    case MessageType.CHANNEL_NAME_CHANGE:
      return t(isForumPost(channel, getChannel(channel.parent_id)) ? "SOQ4hJ" : isThread(channel) ? "8qFYH7" : "oItgEw", { username, channelName: content });
    case MessageType.CHANNEL_ICON_CHANGE: return t("OEdU6X", { username });
    case MessageType.CHANNEL_PINNED_MESSAGE: return t("vfkjqx", { username });
    case MessageType.USER_JOIN:
      if (!message.author.bot) return t(joins[timestampFromId(message.id) % joins.length], { username });
      if (actor && !visiblePeer(actor.id)) return;
      return t(actor ? "x6G/Rr" : "EAkHd2", { appName: username, username: actor && nick(actor, channel) });
    case MessageType.GUILD_BOOST:
    case MessageType.GUILD_BOOST_TIER_1:
    case MessageType.GUILD_BOOST_TIER_2:
    case MessageType.GUILD_BOOST_TIER_3: return t("57St/7", { username });
    case MessageType.THREAD_CREATED: {
      const thread = getChannel(message.thread?.id ?? message.message_reference?.channel_id);
      if (thread?.parent_id !== channel.id || !guildRoomAllowed(thread, "messages")) return;
      return t("SGaUAU", { actorName: username, threadName: content });
    }
    case MessageType.PREMIUM_REFERRAL: return t("lieTqU", { username });
    case MessageType.STAGE_START: return t("aZtRW8", { username, topic: content });
    case MessageType.STAGE_END: return t("vMJhvG", { username, topic: content });
    case MessageType.STAGE_SPEAKER: return t("V4uCm4", { username });
    case MessageType.STAGE_TOPIC: return t("ro3RM0", { username, topic: content });
    case MessageType.VOICE_SESSION: return voiceSessionPreview(message, channel);
  }
}

interface Summary { body: ReactNode; icon?: ComponentType<IconProps> }

function media(names: string[]): Summary | undefined {
  const count = names.length;
  if (names.every(name => /\.(?:png|jpe?g|jfif|webp|gif|heic|heif|dng|avif)$/i.test(name))) return { body: t("h4pFfU", { count }), icon: ImageIcon };
  if (names.every(name => /\.(?:mp4|webm|mov|qt)$/i.test(name))) return { body: t("SJ6pPX", { count }), icon: VideoIcon };
  if (names.every(name => /\.(?:mp3|m4a|wav|aiff?|ogg|opus|flac)$/i.test(name))) return { body: t("fnO3hK", { count }), icon: MusicIcon };
}

function messagePreview(message: Message, channel: Channel): Summary | undefined {
  const markup = (text: string) => <PreviewText text={roomText(text)} message={message} guildId={channel.guild_id} />;
  const embeds = showsEmbeds(message.flags) ? message.embeds?.filter(embed => previewEmbed(embed) &&
    ![embed.image, embed.thumbnail, embed.video, embed.audio].some(item => sensitiveMedia(item?.flags))) : undefined;
  const first = embeds?.[0];
  if (embeds?.length === 1 && first?.title && first.url === message.content) return { body: markup(first.title) };
  if (message.content) return { body: markup(message.content) };
  if (hasFlag(message.flags, MessageFlags.IS_VOICE_MESSAGE)) return { body: t("slFYgi") };
  const attachments = message.attachments?.filter(file => !sensitiveMedia(file.flags) && !file.ephemeral &&
    !hasFlag(file.flags, AttachmentFlags.IS_SPOILER) && !file.filename.startsWith("SPOILER_"));
  if (attachments?.length) return media(attachments.map(file => file.filename)) ?? { body: t("89ihS8", { count: attachments.length }), icon: AttachmentIcon };
  if (first && embeds) {
    const description = first.title || first.description;
    return media(embeds.map(embed => embed.url?.split("?", 1)[0] ?? "")) ?? (description ? { body: markup(description) }
      : { body: t("9XuYjs", { count: embeds.length }), icon: LinkIcon });
  }
  const sticker = messageStickers(message)?.[0];
  if (sticker) return { body: roomText(sticker.name), icon: StickerIcon };
  if (message.poll?.question.text) return { body: markup(t("ImizdM", { question: message.poll.question.text })) };
  if (message.message_reference?.type === 1) return { body: t("9ddYKt") };
}

function callPreview(message: Message): Summary {
  const call = useVoiceStateStore.getState().calls.get(message.channel_id);
  if (call?.message_id === message.id && !call.unavailable && getVoiceStatesForChannel(message.channel_id).some(state => visiblePeer(state.user_id))) {
    return { body: t("NGg/fm"), icon: PhoneCallIcon };
  }
  const missed = message.call && !message.call.participants.includes(getCurrentUserId() ?? "");
  return { body: t(missed ? "2CnhoI" : "v05Xd6"), icon: PhoneHangUpIcon };
}

export function WidgetChannelPreview({ room, typing }: { room: WidgetRoom; typing: string[] }) {
  const { channel, guild } = room;
  const hidden = useStreamerMode(hidePersonalInformation);
  const id = channel.last_message_id;
  const allowed = !hidden && snowflake(id) && canReadHistory(channel);
  const recent = useRoomMessage(channel.id, allowed ? id : null);
  const message = useMessageStore(() => {
    if (!allowed) return;
    return isThread(channel) ? getThreadPreview(channel.id) : getMessage(channel.id, id);
  }) ?? recent;
  useVoiceStateStore(state => message?.type === MessageType.CALL ? state.v : 0);
  if (hidden) return null;
  if (guild && typing.length) {
    const [a, b, c] = typing.slice(0, 3).map(id => roomText(displayName(getUser(id), getMember(guild.id, id))));
    return typing.length > 3 ? t("uVDhqZ") : tx(c ? "StKThj" : b ? "rB0CUa" : "lJ9sZX", { a, b, c });
  }
  if (!message?.author || message.channel_id !== channel.id || message.guild_id && message.guild_id !== channel.guild_id ||
    !isHistoryMessage(message) || hasFlag(message.flags, MessageFlags.LOADING)) return null;
  const reason = messageRestriction(message);
  if (reason === "suspended") return null;
  if (reason) return t(reason === "blocked" ? "XAkOo2" : "G7p6v/");
  if (!visiblePeer(message.author.id)) return null;
  const username = message.type !== MessageType.USER_JOIN && message.author.id === getCurrentUserId() ? t("LuZzxn") : nick(message.author, channel);
  const regular = ordinary.has(message.type);
  const preview = regular ? messagePreview(message, channel) : message.type === MessageType.CALL ? callPreview(message) : undefined;
  if (!preview) {
    const text = systemPreview(message, channel, username);
    return text ? roomText(text) : null;
  }
  const Icon = preview.icon;
  return <span className="wc-room-summary" data-active={Icon === PhoneCallIcon || undefined} inert>
    <span>{regular && `${username}: `}{preview.body}</span>{Icon && <Icon size="xxs" />}
  </span>;
}
