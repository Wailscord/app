import { Text } from "@/components/common";
import type { Message } from "@/discord/types";
import { messageStickers } from "@/utils/stickers";
import { AttachmentIcon, CirclePlayIcon, ImageIcon, ImagesIcon, StickerIcon } from "@/icons";
import { t } from "@/i18n";
import { Markdown, parseMessage } from "@/markdown";
import { proxied } from "@/platform/native";
import { renderSpoilers, useUserSetting } from "@/stores";
import { embedImages, mediaWarning } from "../accessories/gallery";
import { mediaKind } from "../accessories/mosaic";
import { messageText, previewEmbed, showsEmbeds } from "../constants";
import { parseCheckpointCard } from "@/views/checkpoint/card";

function mediaSummary(parts: Partial<Message>) {
  let images = 0;
  let videos = 0;
  for (const file of parts.attachments ?? []) {
    const kind = mediaKind(file, true);
    if (kind === "IMAGE") images++;
    if (kind === "VIDEO" || kind === "CLIP") videos++;
  }
  if (images && videos) return { Icon: ImagesIcon, label: t("Lr0Top", { image_count: images, video_count: videos }) };
  if (images) return { Icon: images > 1 ? ImagesIcon : ImageIcon, label: t("h4pFfU", { count: images }) };
  if (videos) return { Icon: CirclePlayIcon, label: t("SJ6pPX", { count: videos }) };
  if (parts.attachments?.length) return { Icon: AttachmentIcon, label: t("89ihS8", { count: parts.attachments.length }) };
  const stickers = messageStickers(parts);
  if (stickers?.length) return { Icon: StickerIcon, label: stickers.map((s) => s.name).join(", ") };
}

function Thumbnail({ src, video, more }: { src: string; video: boolean; more: number }) {
  const poster = video ? `${src}${src.includes("?") ? "&" : "?"}format=webp` : src;
  const picture = <div className="forwardThumbnail" data-video={video || undefined}>
    <img src={proxied(poster)} alt="" />{video && <CirclePlayIcon size="md" color="white" />}
  </div>;
  return more > 0 ? <div className="forwardPile">{picture}<Text tag="span" variant="body-xs/semibold">+{more}</Text></div> : picture;
}

export function ForwardPreview({ message, parts, partial }: { message: Message; parts: Partial<Message>; partial: boolean }) {
  const showSpoilers = useUserSetting(renderSpoilers) === "ALWAYS";
  const embeds = showsEmbeds(message.flags) && showsEmbeds(parts.flags) ? parts.embeds : undefined;
  const text = (partial ? parts.content : messageText(message, "summary")) || embeds?.filter(previewEmbed).map((e) => e.url ?? e.description ?? e.title).join("\n");
  const summary = mediaSummary(parts);
  const checkpoint = parts.components?.map((component) => component.type === 20 ? parseCheckpointCard(component.checkpoint_data, true) : null).find(Boolean);
  const file = parts.attachments?.[0];
  const embed = !file && embeds?.find(previewEmbed);
  const kind = file && mediaKind(file, true);
  const video = kind === "VIDEO" || kind === "CLIP";
  const thumbnail = file ? (video || kind === "IMAGE") && file :
    embed && !(embed.video && mediaWarning(embed.video, showSpoilers)) && (embed.thumbnail ?? embedImages(embed)[0]);
  return <div className="forwardPreview" aria-label={t("0mUmIh")} role="group">
    <div className="forwardPreviewContent">
      {checkpoint && <Text variant="body-md/medium">{t(checkpoint.version === 0 ? "goiR2u" : "M4C8At")}</Text>}
      {text && <div className="forwardPreviewText markup"><Markdown nodes={parseMessage(text)} guildId={message.guild_id} channelId={message.channel_id} /></div>}
      {summary && <div className="forwardSummary"><summary.Icon size="sm" />
        <Text tag="span" variant="body-sm/medium" color="text-muted" lineClamp={1}>{summary.label}</Text>
      </div>}
    </div>
    {thumbnail && !mediaWarning(thumbnail, showSpoilers) &&
      <Thumbnail src={thumbnail.proxy_url ?? thumbnail.url} video={video} more={(parts.attachments?.length ?? 1) - 1} />}
  </div>;
}
