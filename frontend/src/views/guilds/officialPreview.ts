import type { Attachment, Component, Message } from "@/discord/types";
import { parseMessage } from "@/markdown";
import { discordMediaURL } from "@/utils/externalURL";
import { componentAttachment } from "@/views/chat/accessories/componentAttachment";
import type { MessageComponent } from "@/views/chat/accessories/components";
import type { PanelItem } from "@/views/chat/accessories/ComponentPanels";
import { galleryThumbnail, mediaWarning, type GalleryMedia } from "@/views/chat/accessories/gallery";
import { AttachmentFlags, hasFlag, MessageFlags, previewEmbed, showsEmbeds, snapshotMessage } from "@/views/chat/constants";
import { messageLinks } from "@/views/chat/message/markup";

interface Thumbnail { poster: string; video?: string; alt?: string }
interface Preview { text: string; thumbnail?: Thumbnail; file?: Pick<Attachment, "filename" | "size"> }

function thumbnail(media: GalleryMedia, video: boolean, alt?: string): Thumbnail | undefined {
  if (typeof media.url !== "string" || mediaWarning(media, false)) return;
  const src = video ? discordMediaURL(media.proxy_url) : undefined;
  if (video && !src) return;
  const poster = galleryThumbnail({ ...media, videoSrc: src ?? null });
  if (poster) return { poster, video: src, alt };
}

function addFile(preview: Preview, file: Attachment) {
  if (!preview.file && !mediaWarning(file, false)) preview.file = { filename: file.filename, size: file.size };
}

function components(preview: Preview, message: Message, children: Component[]) {
  for (const raw of children) {
    const child = raw as MessageComponent;
    if (!child || child.spoiler) continue;
    if (child.type === 10 && typeof child.content === "string" && child.content) {
      preview.text += (preview.text ? "\n" : "") + child.content;
    } else if (child.type === 17 || child.type === 9 || child.type === 29) {
      if (child.leading_accessory) components(preview, message, [child.leading_accessory]);
      if (Array.isArray(child.components)) components(preview, message, child.components);
      const accessory = child.accessory ?? child.trailing_accessory;
      if (accessory) components(preview, message, [accessory]);
    } else if (child.type === 24 && Array.isArray(raw.items)) {
      for (const item of raw.items as PanelItem[]) {
        if (item && !item.spoiler && Array.isArray(item.components)) components(preview, message, item.components);
      }
    } else if (child.type === 13 && typeof child.file?.url === "string") {
      addFile(preview, componentAttachment(child.file, 0, message, child.description));
    } else if (!preview.thumbnail && (child.type === 11 || child.type === 12)) {
      const item = child.type === 11 ? child : child.items?.[0];
      if (!item || item.spoiler || typeof item.media?.url !== "string") continue;
      const file = componentAttachment(item.media, 0, message, item.description);
      preview.thumbnail = thumbnail(file, !!file.content_type?.startsWith("video/"), file.description);
    }
  }
}

export function officialPreview(message: Message) {
  const snapshot = message.message_reference?.type === 1 && message.message_snapshots?.[0]?.message;
  const source = snapshot ? snapshotMessage(message, snapshot) : message;
  const preview: Preview = { text: "" };
  if (hasFlag(source.flags, MessageFlags.IS_COMPONENTS_V2)) {
    if (Array.isArray(source.components)) components(preview, source, source.components);
  } else {
    preview.text = source.content;
    for (const attachment of source.attachments) {
      if (hasFlag(attachment.flags, AttachmentFlags.IS_THUMBNAIL)) continue;
      const video = !!attachment.content_type?.startsWith("video/");
      if (video || attachment.content_type?.startsWith("image/")) {
        preview.thumbnail ??= thumbnail(attachment, video, attachment.description);
      } else addFile(preview, attachment);
      if (preview.file && preview.thumbnail) break;
    }
  }
  const nodes = preview.text ? parseMessage(preview.text) : undefined;
  if (!preview.thumbnail && source.embeds.length && showsEmbeds(message.flags) && showsEmbeds(source.flags) &&
      !(nodes && preview.text.includes("||") && messageLinks(nodes, true).spoiler)) {
    for (const embed of source.embeds) {
      if (!previewEmbed(embed) || (embed.video && (typeof embed.video.url !== "string" || mediaWarning(embed.video, false)))) continue;
      if (embed.video && (embed.type === "gifv" || embed.type === "video")) preview.thumbnail = thumbnail(embed.video, true);
      const image = embed.image ?? embed.thumbnail;
      if (image) preview.thumbnail ??= thumbnail(image, false);
      if (preview.thumbnail) break;
    }
  }
  return { nodes, file: preview.file, thumbnail: preview.thumbnail };
}
