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

export function ForwardPreview({ message, parts, partial }: { message: Message; parts: Partial<Message>; partial: boolean }) {
  const showSpoilers = useUserSetting(renderSpoilers) === "ALWAYS";
  const embeds = showsEmbeds(message.flags) && showsEmbeds(parts.flags) ? parts.embeds : undefined;
  const text = (partial ? parts.content : messageText(message, "summary")) || embeds?.filter(previewEmbed).map((e) => e.url ?? e.description ?? e.title).join("\n");
  const summary = mediaSummary(parts);
  const checkpoint = parts.components?.map((component) => component.type === 20 ? parseCheckpointCard(component.checkpoint_data, true) : null).find(Boolean);
  const file = parts.attachments?.[0];
  const embed = !file && embeds?.find(previewEmbed);
  const thumbnail = file ? mediaKind(file, true) === "IMAGE" && file :
    embed && !(embed.video && mediaWarning(embed.video, showSpoilers)) && (embed.thumbnail ?? embedImages(embed)[0]);
  return <div className="forwardPreview" aria-label={t("0mUmIh")} role="group">
    <div className="forwardPreviewContent">
      {checkpoint && <Text variant="body-md/medium">{t(checkpoint.version === 0 ? "goiR2u" : "M4C8At")}</Text>}
      {text && <div className="forwardPreviewText markup"><Markdown nodes={parseMessage(text)} guildId={message.guild_id} channelId={message.channel_id} /></div>}
      {summary && <div className="forwardSummary"><summary.Icon size="sm" />
        <Text tag="span" variant="body-sm/medium" color="text-muted" lineClamp={1}>{summary.label}</Text>
      </div>}
    </div>
    {thumbnail && !mediaWarning(thumbnail, showSpoilers) && <img src={proxied(thumbnail.proxy_url ?? thumbnail.url)} width={56} height={56} alt="" />}
  </div>;
}
