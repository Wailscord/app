import type { Attachment, Embed, EmbedMedia, ForwardOnly, Message } from "@/discord/types";
import { discordMediaURL } from "@/utils/externalURL";
import { AttachmentFlags, hasFlag, sensitiveMedia } from "../constants";
import { VIDEO_EXT } from "./mosaic";

export interface GalleryMedia extends Pick<Attachment, "title" | "clip_created_at" | "clip_participants" | "application"> {
  id?: string;
  url: string;
  proxy_url?: string;
  filename?: string;
  description?: string;
  flags?: number;
  videoSrc?: string | null;
}

export function mediaFilename(item: GalleryMedia) {
  return item.filename ?? item.url.split(/[?#]/, 1)[0].split("/").at(-1) ?? "";
}

export function galleryVideo(item: GalleryMedia, filename?: string) {
  if (item.videoSrc !== undefined) return item.videoSrc;
  return VIDEO_EXT.test(filename ?? mediaFilename(item)) ? item.url : undefined;
}

export function galleryThumbnail(item: GalleryMedia): string | undefined {
  const proxy = discordMediaURL(item.proxy_url);
  if (!galleryVideo(item)) return proxy ?? discordMediaURL(item.url);
  if (!proxy) return;
  const url = new URL(proxy);
  url.searchParams.set("format", "webp");
  return url.href;
}

export function mediaWarning(item: GalleryMedia, showSpoilers: boolean): "explicit" | "spoiler" | null {
  if (sensitiveMedia(item.flags)) return "explicit";
  if (!showSpoilers && (hasFlag(item.flags, AttachmentFlags.IS_SPOILER) || mediaFilename(item).startsWith("SPOILER_"))) return "spoiler";
  return null;
}

export function galleryKey(item: GalleryMedia, index: number) {
  return `${index}:${item.id ?? ""}:${item.flags ?? 0}:${item.filename ?? ""}:${item.url}`;
}

export function galleryWarning(item: GalleryMedia, index: number, showSpoilers: boolean, revealed: ReadonlySet<string>) {
  const warning = mediaWarning(item, showSpoilers);
  return warning && !revealed.has(galleryKey(item, index)) ? warning : null;
}

export function visibleGallery(items: readonly GalleryMedia[], selected: string, showSpoilers: boolean, revealed: ReadonlySet<string>) {
  const visible: { item: GalleryMedia; key: string }[] = [];
  let index = -1;
  for (const [position, item] of items.entries()) {
    if (galleryWarning(item, position, showSpoilers, revealed)) continue;
    const key = galleryKey(item, position);
    if (key === selected) index = visible.length;
    visible.push({ item, key });
  }
  return index < 0 ? null : { visible, index };
}

export function embedImages(embed: Embed): (EmbedMedia & { description?: string })[] {
  const images: EmbedMedia[] = Array.isArray(embed.images) ? embed.images : [];
  const first = embed.image;
  if (!first) return images;
  const index = images.findIndex((image) => image.url === first.url);
  if (index < 0) return [first, ...images];
  const flags = (first.flags ?? 0) | (images[index].flags ?? 0);
  if (flags === (images[index].flags ?? 0)) return images;
  return images.with(index, { ...images[index], flags });
}

export function embedAlbums(embeds: Embed[]): Embed[] {
  let grouped: Embed[] | undefined;
  for (let i = 0; i < embeds.length; i++) {
    const first = embeds[i];
    let images: EmbedMedia[] | undefined;
    if (first.url && first.image && !first.video && first.type !== "components" && first.type !== "audio") {
      while (i + 1 < embeds.length) {
        const next = embeds[i + 1];
        if (next.url !== first.url || next.type !== first.type || next.flags !== first.flags || !next.image || next.video || next.thumbnail ||
            next.title || next.author || next.description || next.fields?.length || next.footer || next.images) break;
        grouped ??= embeds.slice(0, i);
        images ??= [...embedImages(first)];
        images.push(next.image);
        i++;
      }
    }
    grouped?.push(images ? { ...first, images } : first);
  }
  return grouped ?? embeds;
}

export function mediaForward(message: Message, item: GalleryMedia): ForwardOnly | undefined {
  const source = message.message_snapshots?.[0]?.message ?? message;
  if (item.id) {
    if (source.attachments?.some((attachment) => attachment.id === item.id && attachment.url === item.url)) {
      return { attachment_ids: [item.id] };
    }
    return;
  }
  let index = -1;
  for (const [i, embed] of (source.embeds ?? []).entries()) {
    const images = embedImages(embed);
    const matches = images.some((image) => image.url === item.url) || embed.video?.url === item.url || embed.thumbnail?.url === item.url;
    if (!matches) continue;
    if (index >= 0 || images.length > 1) return;
    index = i;
  }
  if (index >= 0) return { embed_indices: [index] };
}

export function profileMedia(source: string, label: string, name: string): GalleryMedia {
  const url = new URL(source.replace(/^\/dmedia\//, "https://"));
  if (url.searchParams.has("size")) url.searchParams.set("size", "4096");
  const extension = url.protocol === "data:" ? url.pathname.split(/[;,]/, 1)[0].split("/")[1].split("+")[0] : url.pathname.split(".").at(-1);
  return { url: url.href, filename: `${name}-${label}.${extension}`, description: `${name}, ${label}` };
}
