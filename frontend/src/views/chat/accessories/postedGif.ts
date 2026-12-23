import type { Attachment, Embed, EmbedMedia } from "@/discord/types";
import { canDownloadMedia } from "@/stores/channelAccess";
import { getMessage, type ClientMessage } from "@/stores/message";
import { gifMediaURL, validGif } from "@/utils/gif";
import type { Gif } from "@/views/expression/gifs";
import { AttachmentFlags, hasFlag } from "../constants";
import { messageRestriction } from "../restrictions";

type Media = Attachment | EmbedMedia;
function asGif(media: Media, url: string, format: "IMAGE" | "VIDEO"): Gif | undefined {
  const { width, height } = media;
  if (!width || !height || !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || !validGif(url)) return;
  let src = gifMediaURL(media.proxy_url || media.url);
  if (!src) return;
  if (format === "IMAGE" && hasFlag(media.flags, AttachmentFlags.IS_ANIMATED) && !/\.gif($|[?#])/i.test(src)) {
    const proxy = new URL(src);
    if (!/\.webp$/i.test(proxy.pathname)) proxy.searchParams.set("format", "webp");
    proxy.searchParams.set("animated", "true");
    src = proxy.href;
  }
  return { url, width, height, src, format };
}

export function animatedImage(media: Media): Gif | undefined {
  const path = "filename" in media ? media.proxy_url : media.url;
  if (!hasFlag(media.flags, AttachmentFlags.IS_ANIMATED) && (!path || !/\.gif($|[?#])/i.test(path))) return;
  return asGif(media, media.url, "IMAGE");
}

export function gifVideo(embed: Embed): Gif | undefined {
  if (embed.type !== "gifv") return;
  const media = embed.image ?? embed.video;
  if (!media) return;
  const gif = asGif(media, embed.url || media.proxy_url || media.url, embed.video ? "VIDEO" : "IMAGE");
  if (gif && embed.provider?.name === "Klipy" && embed.thumbnail) {
    const thumbnail = gifMediaURL(embed.thumbnail.proxy_url ?? embed.thumbnail.url);
    if (thumbnail) gif.gif_src = thumbnail;
  }
  return gif;
}

export function currentGifSource(message: ClientMessage, resolve?: () => ClientMessage | undefined) {
  const { channel_id, id } = message;
  const current = resolve ? resolve() : getMessage(channel_id, id);
  return !!current && !current.state && current.channel_id === channel_id && current.id === id &&
    current.content === message.content && current.flags === message.flags && current.attachments === message.attachments &&
    current.embeds === message.embeds && current.components === message.components && current.message_snapshots === message.message_snapshots &&
    !messageRestriction(current) && canDownloadMedia(channel_id);
}
