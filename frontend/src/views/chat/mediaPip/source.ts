import { useCallback } from "react";
import type { Attachment, Embed, Message } from "@/discord/types";
import { getChannel, isInterviewChannel, isListedConversation, isMessageRequest, isModeratorReportChannel } from "@/stores/channel";
import { canReadHistory, useAccess } from "@/stores/channelAccess";
import { isJoinedGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { getMember } from "@/stores/member";
import { getMessage, useMessageStore } from "@/stores/message";
import { useRelationshipStore } from "@/stores/relationship";
import { getRolePreview } from "@/stores/rolePreview";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { inlineAttachmentMedia, inlineEmbedMedia, renderEmbeds, useUserSetting } from "@/stores/userSettings";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import type { MessageComponent } from "../accessories/components";
import { componentAttachment } from "../accessories/componentAttachment";
import { isHistoryMessage, showsEmbeds } from "../constants";
import { messageRestriction } from "../restrictions";

export type MediaSource = { file: Attachment; gallery?: boolean } | { embed: Embed; inline: boolean };

function sameFile(file: Attachment, next: Attachment) {
  return file.id === next.id && file.url === next.url && file.filename === next.filename && file.flags === next.flags;
}

function galleryContains(file: Attachment, message: Message, items?: MessageComponent[]): boolean {
  return !!items?.some(component => component.type === 12 ? component.items?.some(({ media, description, spoiler }, i) =>
    sameFile(file, componentAttachment(media, i, message, description, component.spoiler || spoiler))) :
    galleryContains(file, message, component.components));
}

export function containsSource(message: Message, source: MediaSource) {
  if ("file" in source) return source.gallery ? galleryContains(source.file, message, message.components) :
    message.attachments.some(file => sameFile(file, source.file));
  const { embed } = source;
  return showsEmbeds(message.flags) && !!embed.url && message.embeds.some(item => item.url === embed.url &&
    item.type === embed.type && item.flags === embed.flags && item.video?.url === embed.video?.url && item.video?.proxy_url === embed.video?.proxy_url &&
    item.audio?.proxy_url === embed.audio?.proxy_url && item.video?.flags === embed.video?.flags && item.audio?.flags === embed.audio?.flags);
}

export function mediaOrigin(message: Message, source: MediaSource, audio: boolean) {
  const auth = useUserStore.getState().authSession;
  const gateway = useLurkingStore.getState().generation;
  const channel = getChannel(message.channel_id);
  const { id, channel_id, flags, edited_timestamp, author } = message;
  const file = "file" in source;
  const key = file ? source.gallery ? `gallery:${source.file.id}:${source.file.url}` : `file:${source.file.id}` : `embed:${source.embed.url}`;
  function valid() {
    const connection = useLurkingStore.getState();
    const room = getChannel(channel_id);
    if (!auth || auth !== useUserStore.getState().authSession || gateway !== connection.generation || !connection.connected ||
      !channel || !room || room.guild_id !== channel.guild_id || room.parent_id !== channel.parent_id || room.type !== channel.type ||
      getRolePreview(room.guild_id) || !canReadHistory(room) || isInterviewChannel(room) || isModeratorReportChannel(room) ||
      hidePersonalInformation(useStreamerMode.getState())) return false;
    if (room.guild_id ? !isJoinedGuild(room.guild_id) || getMember(room.guild_id, getCurrentUserId())?.pending :
      !isListedConversation(room) || isMessageRequest(room)) return false;
    const row = getMessage(channel_id, id);
    return !!row && isHistoryMessage(row) && row.author.id === author.id && row.edited_timestamp === edited_timestamp && row.flags === flags &&
      !messageRestriction(row) && (file ? audio || inlineAttachmentMedia() : source.inline ? inlineEmbedMedia() : renderEmbeds()) &&
      containsSource(row, source);
  }
  return { id: `${channel_id}:${id}:${key}`, channelId: channel_id, messageId: id, guildId: channel?.guild_id, auth, valid };
}

export type Origin = ReturnType<typeof mediaOrigin>;

export function useReadable(origin: Origin) {
  const valid = useCallback(() => origin.valid(), [origin]);
  useMessageStore(valid);
  useLurkingStore(valid);
  useRelationshipStore(valid);
  useStreamerMode(valid);
  useUserSetting(valid);
  return useAccess(valid);
}
