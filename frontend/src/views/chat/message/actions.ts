import { ChannelType, type Channel, type Message } from "@/discord/types";
import { t } from "@/i18n";
import { restrictedRequest } from "@/stores/requests";
import { api, DiscordAPIError } from "@/stores/actions";
import { archiveThread, joinThread } from "@/stores/actions/channels";
import { queueWrite } from "@/stores/actions/queueWrite";
import { canManageOfficialMessages } from "@/stores/officialMessages";
import { canSpeakMessage, speakMessage, stopSpeech } from "@/stores/speech";
import {
  can, canTrackUnreads, emit, getChannel, getChannelMessages, getCurrentUserId, getMessage, getReadState, hasJoinedThread, isActiveThread,
  isArchivedThread, isBlocked, isMessageRequest, isModeratorReportChannel, isPrivateChannel, isSystemDM,
  isThread, isVoiceChannel, mentionImportance, useMessageStore, useRelationshipStore, type ClientMessage,
} from "@/stores";
import { canInteractInThread, canReadHistory, canUseThreadActions, channelBarrier, useAccess } from "@/stores/channelAccess";
import { canSendMessages } from "@/stores/guildVerification";
import { compareIds, idFromTimestamp, Permissions, snowflake, timestampFromId } from "@/utils";
import { focusComposer } from "@/views/composer/store";
import { useUIState } from "@/views/uiState";
import { displayEmbed, hasFlag, isDeletableMessage, isHistoryMessage, isSystemMessage, MessageFlags, MessageType, REPLYABLE_TYPES, showsEmbeds } from "../constants";
import { publishPermissions, publishState } from "./publishing";

export async function publishMessage(channelId: string, messageId: string): Promise<void> {
  const channel = getChannel(channelId);
  const message = getMessage(channelId, messageId);
  if (!channel || !message) throw new Error(t("U8Rr2l"));
  const state = publishState(message, channel);
  if (!state || !can(publishPermissions(message.author.id === getCurrentUserId()), channel)) throw new Error(t("zl4Weq"));
  if (state === "published") return;
  try {
    await api("POST", `/channels/${channelId}/messages/${messageId}/crosspost`);
  } catch (error) {
    if (!(error instanceof DiscordAPIError && error.code === 40033)) throw error;
  }
  const current = getMessage(channelId, messageId);
  if (current && !hasFlag(current.flags, MessageFlags.CROSSPOSTED)) {
    emit("MESSAGE_UPDATE", { id: messageId, channel_id: channelId, flags: (current.flags ?? 0) | MessageFlags.CROSSPOSTED });
  }
}

function canReply(message: ClientMessage): boolean {
  if (!isHistoryMessage(message) || !REPLYABLE_TYPES.has(message.type)) return false;
  const channel = getChannel(message.channel_id);
  if (!channel || !canReadHistory(channel)) return false;
  if (!isPrivateChannel(channel)) return canSendMessages(channel);
  if (channel.type !== ChannelType.DM) return true;
  const recipient = channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id;
  return !isSystemDM(channel) && !isMessageRequest(channel) && (!recipient || !isBlocked(recipient));
}

export function useCanReply(message: ClientMessage) {
  const allowed = useAccess(() => canReply(message));
  useRelationshipStore(() => canReply(message));
  return allowed;
}

export function replyToMessage(message: ClientMessage, shift: boolean): boolean {
  const current = getMessage(message.channel_id, message.id);
  if (!current || !canReply(current)) return false;
  const { author, channel_id, id } = current;
  const mention = !shift && author.id !== getCurrentUserId();
  useUIState.getState().setReply(channel_id, { messageId: id, author, mention });
  focusComposer(current.channel_id);
  return true;
}

export function canPinMessage(message: ClientMessage): boolean {
  if (!isHistoryMessage(message) || isSystemMessage(message.type)) return false;
  const channel = getChannel(message.channel_id);
  if (!channel || !canReadHistory(channel) || isSystemDM(channel) || isVoiceChannel(channel) || channel.type === ChannelType.MEDIA_THREAD) return false;
  if (isPrivateChannel(channel)) return !restrictedRequest(channel);
  return can(Permissions.PIN_MESSAGES, channel) && canUseThreadActions(channel);
}

export function canChangeOfficialMessage(message: ClientMessage): boolean {
  if (!isHistoryMessage(message) || isSystemMessage(message.type)) return false;
  const channel = getChannel(message.channel_id);
  if (!channel || (message.guild_id != null && message.guild_id !== channel.guild_id)) return false;
  return canManageOfficialMessages(channel, hasFlag(message.flags, MessageFlags.IS_GUILD_OFFICIAL)) && canReadHistory(channel);
}

export function canMarkMessageUnread(message: ClientMessage): boolean {
  if (!isHistoryMessage(message)) return false;
  const channel = getChannel(message.channel_id);
  if (!channel || channelBarrier(channel, channel.guild_id ?? null)) return false;
  return !isThread(channel) || isActiveThread(channel) || (isArchivedThread(channel) && canInteractInThread(channel));
}

export function canSuppressEmbeds(message: ClientMessage): boolean {
  if (!showsEmbeds(message.flags) || message.author.id === "1" || !canMarkMessageUnread(message)) return false;
  if (!message.content && !message.activity && !message.stickers?.length && !message.sticker_items?.length &&
      !message.components?.length && !message.message_snapshots?.length && !message.poll) return false;
  const channel = getChannel(message.channel_id);
  return !!channel && canReadHistory(channel) && (message.author.id === getCurrentUserId() ||
    (!isPrivateChannel(channel) && can(Permissions.MANAGE_MESSAGES, channel)));
}

const flagWrites = new Map<string, Promise<void>>();

function patchFlag(original: ClientMessage, flag: number, enabled: boolean, allowed: (message: ClientMessage) => boolean) {
  const { channel_id, id } = original;
  const account = getCurrentUserId();
  const generation = useMessageStore.getState().generation;
  const active = () => account && account === getCurrentUserId() && generation === useMessageStore.getState().generation;
  function target() {
    const message = getMessage(channel_id, id);
    if (active() && message && message.author.id === original.author.id && message.type === original.type &&
        message.edited_timestamp === original.edited_timestamp && message.content === original.content &&
        hasFlag(message.flags, flag) !== enabled && allowed(message)) return message;
  }
  return queueWrite(flagWrites, id, async () => {
    const channel = getChannel(channel_id);
    let current = target();
    if (!current || !channel) return;
    if (isArchivedThread(channel)) {
      await archiveThread(channel, false);
      current = target();
      if (!current || !isActiveThread(channel)) return;
    }
    const delta = enabled ? flag : -flag;
    const updated = await api<Message>("PATCH", `/channels/${channel_id}/messages/${id}`, { flags: (current.flags ?? 0) + delta });
    const latest = getMessage(channel_id, id);
    if (!active() || !latest || hasFlag(latest.flags, flag) === enabled) return;
    if (updated?.flags != null && hasFlag(updated.flags, flag) !== enabled) throw new Error(t("zl4Weq"));
    emit("MESSAGE_UPDATE", { channel_id, id, flags: (latest.flags ?? 0) + delta });
  });
}

export function suppressEmbeds(original: ClientMessage): Promise<void> {
  return patchFlag(original, MessageFlags.SUPPRESS_EMBEDS, true, (message) => message.embeds.some(displayEmbed) && canSuppressEmbeds(message));
}

export function toggleOfficialMessage(original: ClientMessage): Promise<void> {
  return patchFlag(original, MessageFlags.IS_GUILD_OFFICIAL, !hasFlag(original.flags, MessageFlags.IS_GUILD_OFFICIAL), canChangeOfficialMessage);
}

export function canDeleteMessage(message: ClientMessage): boolean {
  const own = message.author.id === getCurrentUserId();
  if (message.state) return isDeletableMessage(message, own || message.type === MessageType.CHAT_INPUT_COMMAND, false);
  const channel = getChannel(message.channel_id);
  if (!channel || !canMarkMessageUnread(message)) return false;
  if (!canReadHistory(channel) && !getMessage(channel.id, message.id)) return false;
  const manage = can(Permissions.MANAGE_MESSAGES, channel);
  if (!isDeletableMessage(message, own, manage) || (message.type === MessageType.AUTO_MODERATION_ACTION && !manage)) return false;
  const parent = isThread(channel) && getChannel(channel.parent_id);
  const report = isModeratorReportChannel(channel) || (parent && isModeratorReportChannel(parent));
  return !report || (message.id !== channel.id && !isSystemMessage(message.type));
}

export async function markMessageUnread(channel: Channel, messageId: string, source?: "latest" | (() => ClientMessage | undefined)): Promise<void> {
  const currentUserId = getCurrentUserId();
  const generation = useMessageStore.getState().generation;
  const { id, guild_id, parent_id, type } = channel;
  function currentChannel() {
    const current = getChannel(id);
    return currentUserId === getCurrentUserId() && generation === useMessageStore.getState().generation &&
      current?.guild_id === guild_id && current?.parent_id === parent_id && current?.type === type ? current : undefined;
  }
  function available() {
    const current = currentChannel();
    if (!current || (source && !canReadHistory(current))) return false;
    const target = typeof source === "function" ? source() : getMessage(id, messageId);
    if (source === "latest") {
      if (current !== channel || !snowflake(messageId) || getReadState(id).lastMessageId !== messageId ||
          !canTrackUnreads(id) || (isThread(current) && !hasJoinedThread(current))) return false;
      if (!target) return true;
    }
    return target?.channel_id === id && target.id === messageId && canMarkMessageUnread(target);
  }
  if (!currentUserId || !available()) return;
  const thread = getChannel(id);
  if (thread && isThread(thread)) {
    if (isArchivedThread(thread)) await archiveThread(thread, false);
    const active = getChannel(id);
    if (!active || !isActiveThread(active) || !available()) return;
    if (!hasJoinedThread(active)) await joinThread(active, "Mark Unread");
    if (!available() || !isActiveThread(active)) return;
  }
  const messages = getChannelMessages(id).messages;
  let previous: string | undefined;
  let count = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (!isHistoryMessage(message)) continue;
    if (compareIds(message.id, messageId) < 0) {
      previous = message.id;
      break;
    }
    if (mentionImportance(message, currentUserId) === "high") count++;
  }
  previous ??= idFromTimestamp(timestampFromId(messageId) - 1);
  if (source === "latest" && !snowflake(previous)) return;
  await api("POST", `/channels/${id}/messages/${previous}/ack`, { manual: true, mention_count: count });
  if (currentChannel()) emit("MESSAGE_ACK", { channel_id: id, message_id: previous, mention_count: count, manual: true });
}

export function messageSpeechAction(message: Message) {
  if (!canSpeakMessage(message)) return;
  return () => {
    if (window.speechSynthesis.speaking) stopSpeech();
    else speakMessage(message, false);
  };
}

export function messageLink(message: Message, guildId?: string | null): string {
  return `https://discord.com/channels/${guildId ?? message.guild_id ?? "@me"}/${message.channel_id}/${message.id}`;
}
