import { useMemo, useState, type ReactNode } from "react";
import type { Attachment, Message } from "@/discord/types";
import { useAccess } from "@/stores/channelAccess";
import { canEditAttachments } from "../message/attachmentEdits";
import { AttachmentButtons } from "./AttachmentButtons";
import { Button, Popout, Text } from "@/components/common";
import { Slot } from "@/extensions/Slot";
import { EyeIcon, ImageWarningIcon } from "@/icons";
import { t } from "@/i18n";
import { contentLink } from "@/markdown/links";
import { proxied } from "@/platform/native";
import { inlineAttachmentMedia, renderSpoilers, useUserSetting, viewImageDescriptions } from "@/stores";
import { animatedImage } from "./postedGif";
import { GifPreview, PostedGifStar } from "./PostedGifControls";
import { assetURL, formatFileSize } from "@/utils";
import { hasFlag, AttachmentFlags } from "../constants";
import { fitSize, isVisualKind, mediaKind, mosaicLayout, type MosaicCell } from "./mosaic";
import { AudioPlayer, useMediaGallery, VideoPlayer } from "./media";
import { MediaSlot } from "../mediaPip/MediaSlot";
import { galleryKey, mediaWarning, type GalleryMedia } from "./gallery";
import { attachmentFileIcon } from "./fileTypes";
import { Download, useAttachment } from "./AttachmentActions";
import { TextAttachment } from "./TextAttachment";
import { LABEL_IMAGE } from "../message/MessageLabels";
import "./attachments.css";

export function MediaWarning({ warning, single = true, onReveal }: { warning: "spoiler" | "explicit"; single?: boolean; onReveal(): void }) {
  if (warning === "spoiler") return <button className="obscureWarning" onClick={onReveal}><span className="spoilerWarning">{t("F+x38C")}</span></button>;
  return <button className="obscureWarning sensitiveWarning" aria-label={`${t("mlJ8Vf")} ${t("ex5G9m")}`} onClick={onReveal}>
    <ImageWarningIcon size="lg" color="white" />{single && <Text tag="span" variant="body-sm/normal" color="text-overlay-light">{t("SpxcUR")}</Text>}
  </button>;
}

export function HideMedia({ onHide }: { onHide(): void }) {
  return <div className="obscureButtonContainer">
    <Button size="small" variant="overlay-secondary" icon={EyeIcon} aria-label={t("ex5G9m")} onClick={(event) => { event.stopPropagation(); onHide(); }} />
  </div>;
}

export function ObscuredMedia({ media, spoiler, sensitive, blurred, children }: { media?: GalleryMedia; spoiler?: boolean; sensitive?: boolean; blurred?: boolean; children: ReactNode }) {
  const showSpoilers = useUserSetting(renderSpoilers) === "ALWAYS";
  const [revealed, setRevealed] = useState<string | null>(null);
  const warning = sensitive ? "explicit" : media ? mediaWarning(media, showSpoilers) : spoiler && !showSpoilers ? "spoiler" : null;
  const key = warning && media ? galleryKey(media, 0) : warning;
  const hidden = warning && revealed !== key ? warning : null;
  return <div className="spoilerContainer attachmentContainer" data-hidden={hidden ?? undefined}>
    {hidden === "spoiler" && blurred ? <div className={media ? "obscuredFile" : "obscuredContent"} inert>{children}</div> : !hidden && children}
    {hidden && <MediaWarning warning={hidden} onReveal={() => setRevealed(key)} />}
    {warning === "explicit" && !hidden && <HideMedia onHide={() => setRevealed(null)} />}
  </div>;
}

export function FileCard({ attachment }: { attachment: Attachment }) {
  const icon = attachmentFileIcon(attachment.filename);
  const { hidden, target, onContextMenu } = useAttachment(attachment);
  return <><div className="fileAttachment" onContextMenu={onContextMenu}>
    <img className="fileIcon" src={assetURL(icon.asset)} alt={t("g6KdFv", { fileType: icon.type })} />
    <div className="attachmentInner">
      {hidden ? <span className="fileNameLink">{attachment.filename}</span> : <a className="fileNameLink" {...contentLink(attachment.url)}>{attachment.filename}</a>}
      <div className="fileSize">{formatFileSize(attachment.size)}</div>
    </div>
    {!hidden && <Download item={attachment} target={target} />}
  </div>{target && <Slot name="attachment.file" props={target} />}</>;
}

function VisualAttachment({ attachment, cell, single, warning, activate, hide, editable, gallery }: {
  attachment: Attachment; cell: MosaicCell; single: boolean; warning: "spoiler" | "explicit" | null; activate(): void; hide?(): void; editable?: Message; gallery?: boolean;
}) {
  const { onContextMenu } = useAttachment(warning ? undefined : attachment);
  const showDescription = useUserSetting(() => !!attachment.description && viewImageDescriptions());
  const size = cell.gridItem ? { width: cell.maxWidth, height: cell.maxHeight } : fitSize({ width: attachment.width ?? cell.maxWidth, height: attachment.height ?? cell.maxHeight, maxWidth: cell.maxWidth, maxHeight: cell.maxHeight });
  const small = size.width < 40 || size.height < 40;
  const box = { width: size.width, aspectRatio: `${size.width} / ${size.height}` };
  if (small && !warning) return <FileCard attachment={attachment} />;
  const kind = mediaKind(attachment, true);
  const image = kind === "IMAGE";
  const gif = image && animatedImage(attachment);
  const source = !image
    ? `${attachment.proxy_url}${attachment.proxy_url.includes("?") ? "&" : "?"}format=webp`
    : attachment.proxy_url;
  const label = attachment.description?.trim() || attachment.filename;
  if (warning) return <div className="mosaicItem" data-hidden={warning} style={small ? undefined : box}>
    {warning === "spoiler" && !small && <img className="obscuredMedia" src={proxied(source)} alt="" loading="lazy" />}
    <MediaWarning warning={warning} single={single} onReveal={activate} />
  </div>;
  return <div className={`mosaicItem${cell.gridItem ? " mosaicItemGrid" : ""}`} style={box} onContextMenu={onContextMenu}>
    {gif ? <>
      <GifPreview gif={gif} className="imageWrapper" label={label} open={activate} />
      <PostedGifStar gif={gif} />
    </> : image ? <button className="imageWrapper" aria-describedby={LABEL_IMAGE} onClick={activate}><img src={proxied(source)} alt={label} loading="lazy" /></button>
      : <MediaSlot source={{ file: attachment, gallery }} aspect={size.width / size.height}>
          <VideoPlayer key={attachment.url} src={attachment.url} poster={source} onOpen={activate} label={label}
            clip={kind === "CLIP" ? attachment : undefined} showParticipants={single} speed>
            {showDescription && <div className="videoAltText"><AltText description={attachment.description ?? ""} /></div>}
          </VideoPlayer>
        </MediaSlot>}
    <AttachmentButtons message={editable} file={attachment} kind={kind} single={single} />
    {image && showDescription && <AltText description={attachment.description ?? ""} />}
    {hide && <HideMedia onHide={hide} />}
  </div>;
}

function AltText({ description }: { description: string }) {
  return <Popout position="right" animation="fade" renderPopout={() => <div role="dialog" className="altTextPopout" aria-label={t("fSiQ3A")} tabIndex={-1}>
    <span className="altTextPopoutTitle">{t("fSiQ3A")}</span>
    <Text variant="body-md/normal" color="none" selectable>{description}</Text>
  </div>}>
    <button type="button" className="mediaMosaicAltText" aria-label={t("fSiQ3A")}>{t("jCV1Tz")}</button>
  </Popout>;
}

export function Attachments({ attachments, voice = false, source, componentGallery }: {
  attachments: Attachment[]; voice?: boolean; source?: Message; componentGallery?: boolean;
}) {
  const inline = useUserSetting(inlineAttachmentMedia);
  const editable = useAccess(() => source && canEditAttachments(source)) ? source : undefined;
  const { visual, nonVisual } = useMemo(() => {
    const visual: Attachment[] = [];
    const nonVisual: Attachment[] = [];
    for (const attachment of attachments) {
      if (hasFlag(attachment.flags, AttachmentFlags.IS_THUMBNAIL)) continue;
      (isVisualKind(mediaKind(attachment, inline)) ? visual : nonVisual).push(attachment);
    }
    return { visual, nonVisual };
  }, [attachments, inline]);
  const gallery = useMediaGallery(visual);
  return <>
    {visual.length > 0 && <div className="visualMediaItemContainer">{mosaicLayout(visual.length).map((block, index) =>
      <div key={index} className={`mediaGrid ${block.grid}Grid`}>{block.cells.map((cell) =>
        <VisualAttachment key={visual[cell.index].id} attachment={visual[cell.index]} editable={editable} cell={cell} single={visual.length === 1}
          gallery={componentGallery} {...gallery.tile(cell.index)} />)}
      </div>)}</div>}
    {nonVisual.length > 0 && <div className="nonVisualMediaItemContainer">{nonVisual.map((attachment) => {
      const kind = mediaKind(attachment, inline);
      return <div className="nonVisualMediaItem" key={attachment.id}><ObscuredMedia media={attachment} blurred>
        {kind === "AUDIO" ? <MediaSlot source={{ file: attachment, gallery: componentGallery }} audio>
            <AudioPlayer key={attachment.url} attachment={attachment} voice={voice} />
          </MediaSlot>
          : kind === "PLAINTEXT_PREVIEW" ? <TextAttachment key={attachment.url} attachment={attachment}><FileCard attachment={attachment} /></TextAttachment>
          : <FileCard attachment={attachment} />}
        <AttachmentButtons message={editable} file={attachment} kind={kind} />
      </ObscuredMedia></div>;
    })}</div>}
    {gallery.viewer}
  </>;
}
