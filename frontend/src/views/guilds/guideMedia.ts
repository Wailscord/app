import { useEffect, useState } from "react";
import type { Channel, Component, Message } from "@/discord/types";
import { emojiImageURL } from "@/markdown/emojiImage";
import { DiscordService, proxied } from "@/platform/native";
import { inlineAttachmentMedia, inlineEmbedMedia, renderEmbeds, renderSpoilers, useUserSetting } from "@/stores";
import { responseInSession } from "@/stores/actions/messages";
import type { GuideResource } from "@/stores/actions/serverOnboardingGuide";
import { guideHash } from "@/stores/actions/serverOnboardingGuidePolicy";
import { canReadHistory, useAccess } from "@/stores/channelAccess";
import { useChannelMessages } from "@/stores/message";
import { compareIds } from "@/utils";
import { cdnSize, emojiURL, isAnimatedHash } from "@/utils/cdn";
import { snowflake } from "@/utils/snowflake";
import { componentAttachment } from "@/views/chat/accessories/componentAttachment";
import type { MessageComponent } from "@/views/chat/accessories/components";
import { galleryThumbnail, mediaWarning, type GalleryMedia } from "@/views/chat/accessories/gallery";
import { isVisualKind, mediaKind } from "@/views/chat/accessories/mosaic";
import { displayEmbed, isHistoryMessage, sensitiveMedia } from "@/views/chat/constants";

const PREVIEW_MESSAGES = 5;

export interface GuideMedia {
  src: string;
  width: number;
  height: number;
  alt: string;
  warning: "explicit" | "spoiler" | null;
}

interface MediaSettings { attachments: boolean; embeds: boolean; spoilers: boolean }

export function guideAsset(path: "home-headers" | "new-member-actions" | "resource-channels", id: string, hash: string, size: number) {
  if (!snowflake(id) || !guideHash(hash)) return;
  const ext = isAnimatedHash(hash) ? "gif" : "png";
  return proxied(`https://cdn.discordapp.com/${path}/${id}/${hash}.${ext}?size=${cdnSize(size * (globalThis.devicePixelRatio ?? 1))}`);
}

export function guideThumbnail(row: Pick<GuideResource, "channel_id" | "icon" | "emoji">, task: boolean) {
  if (row.emoji?.name) {
    if (!row.emoji.id) return emojiImageURL(row.emoji.name);
    if (snowflake(row.emoji.id)) return emojiURL(row.emoji.id, !!row.emoji.animated, 48);
  }
  if (row.icon) return guideAsset(task ? "new-member-actions" : "resource-channels", row.channel_id, row.icon, 128);
}

function previewMedia(item: GalleryMedia & { width?: number | null; height?: number | null }, spoilers: boolean): GuideMedia | undefined {
  const src = proxied(galleryThumbnail(item));
  if (!src || !item.width || !item.height) return;
  return { src, width: item.width, height: item.height, alt: item.description ?? "", warning: mediaWarning(item, spoilers) };
}

function componentMedia(components: readonly Component[], message: Message, spoilers: boolean): GuideMedia | undefined {
  for (const component of components as MessageComponent[]) {
    const items = component.type === 11 && component.media ? [{ media: component.media, description: component.description, spoiler: component.spoiler }]
      : component.type === 12 ? component.items ?? [] : [];
    for (const [index, { media, description, spoiler }] of items.entries()) {
      const found = previewMedia(componentAttachment(media, index, message, description, spoiler), spoilers);
      if (found) return found;
    }
    const nested = componentMedia([...component.components ?? [], ...component.accessory ? [component.accessory] : []], message, spoilers);
    if (nested) return nested;
  }
}

export function firstMedia(message: Message, { attachments, embeds, spoilers }: MediaSettings): GuideMedia | undefined {
  if (attachments) for (const attachment of message.attachments) {
    const found = isVisualKind(mediaKind(attachment, true)) && previewMedia(attachment, spoilers);
    if (found) return found;
  }
  if (embeds) for (const embed of message.embeds) {
    const image = displayEmbed(embed) && (embed.image ?? embed.thumbnail);
    const found = image && previewMedia(image, spoilers);
    if (found) return sensitiveMedia(embed.flags) ? { ...found, warning: "explicit" } : found;
  }
  return embeds ? componentMedia(message.components ?? [], message, spoilers) : undefined;
}

export function messagePreview(message: Message) {
  return message.content || message.embeds.find((embed) => embed.description)?.description;
}

export function useFirstMedia(message: Message | undefined) {
  const attachments = useUserSetting(inlineAttachmentMedia);
  const images = useUserSetting(inlineEmbedMedia);
  const embeds = useUserSetting(renderEmbeds);
  const spoilers = useUserSetting(renderSpoilers) === "ALWAYS";
  return message && firstMedia(message, { attachments, embeds: images && embeds, spoilers });
}

export function useFirstMessage(channel: Channel): Message | undefined {
  const { id } = channel;
  const history = useChannelMessages(id);
  const readable = useAccess(() => canReadHistory(channel));
  const known = !!history?.ready && !history.hasMoreBefore;
  const [loaded, setLoaded] = useState<Message>();
  useEffect(() => {
    if (known || !readable) return;
    let active = true;
    responseInSession(DiscordService.fetchMessages<Message[]>(id, { after: id, limit: PREVIEW_MESSAGES })).then(({ body }) => {
      if (active && body.length) setLoaded(body.reduce((first, message) => compareIds(message.id, first.id) < 0 ? message : first));
    }, () => {});
    return () => { active = false; };
  }, [id, known, readable]);
  if (!readable) return;
  return known ? history.messages.find(isHistoryMessage) : loaded;
}
