import { useContext, useMemo, useState, type ReactNode } from "react";
import type { Embed, EmbedMedia, Message } from "@/discord/types";
import { Markdown, parseEmbedDescription, parseEmbedTitle } from "@/markdown";
import { contentLink } from "@/markdown/links";
import { proxied } from "@/platform/native";
import { useHook } from "@/extensions/hooks";
import { Slot } from "@/extensions/Slot";
import { calendarFormat, intToHex } from "@/utils";
import { discordMediaURL } from "@/utils/externalURL";
import { PlayIcon, XSmallIcon } from "@/icons";
import { useAccess } from "@/stores/channelAccess";
import { canSuppressEmbeds } from "../message/actions";
import { confirmSuppressEmbeds } from "../message/dialogs";
import { gifAutoPlay, inlineEmbedMedia, renderEmbeds, useUserSetting } from "@/stores";
import { t } from "@/i18n";
import { fitSize, type Size } from "./mosaic";
import { embedPlayer } from "./playback";
import { MediaSlot } from "../mediaPip/MediaSlot";
import { MediaPlayback } from "../mediaPip/report";
import { VideoEmbedPlayer } from "./VideoEmbedPlayer";
import { embedFieldLayout } from "./embedFields";
import { HideMedia, MediaWarning, ObscuredMedia } from "./attachments";
import { AttachmentMessage } from "./AttachmentActions";
import { animatedImage, gifVideo } from "./postedGif";
import { GifPreview, PostedGifStar } from "./PostedGifControls";
import type { Gif } from "@/views/expression/gifs";
import { containsInvite, hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { embedImages, mediaFilename, mediaWarning } from "./gallery";
import { AttachmentFlags, richFields, sensitiveMedia } from "../constants";
import { AudioPlayer, ExpandVideo, useMediaGallery, VideoPlayer } from "./media";
import { StoreEmbed, storeSku } from "./StoreEmbed";
import "./embeds.css";

type EmbedImage = EmbedMedia & { description?: string };

function EmbedImages({ images, thumbnail = false, animation }: { images: EmbedImage[]; thumbnail?: boolean; animation?: Gif }) {
  const { tile, viewer } = useMediaGallery(images);
  const scope = useContext(AttachmentMessage);
  const openLink = scope?.openLink;
  const album = images.length > 1;
  const buttons = images.map((media, index) => {
    const { warning, activate, hide } = tile(index);
    const size = fitSize({ width: media.width ?? 400, height: media.height ?? 300, maxWidth: thumbnail ? 80 : 400, maxHeight: thumbnail ? 80 : 300 });
    const className = thumbnail ? "embedThumbnail" : album ? "embedImage" : "embedImage embedMedia";
    const style = { width: size.width, aspectRatio: `${size.width} / ${size.height}` };
    if (warning) return <div key={index} className={className} data-hidden={warning} style={style}>
      {warning === "spoiler" && <img className="obscuredMedia" src={proxied(media.proxy_url ?? media.url)} alt="" loading="lazy" />}
      <MediaWarning warning={warning} onReveal={activate} /></div>;
    const label = media.description?.trim() || mediaFilename(media) || t("Z0i3Gp");
    const onContextMenu = openLink && ((event: React.MouseEvent) => openLink(event, media.url));
    const gif = animation ?? (!thumbnail && animatedImage(media));
    const openGif = scope?.openGif;
    if (gif) return <div key={index} className={`${className} messageGif`} style={style}
      onContextMenu={animation && openGif ? (event) => openGif(event, animation) : onContextMenu}>
      <GifPreview gif={gif} label={label} open={activate} />
      <PostedGifStar gif={gif} />
      {hide && <HideMedia onHide={hide} />}
    </div>;
    const image = <img src={proxied(media.proxy_url ?? media.url)} alt={label} width={size.width} height={size.height} loading="lazy" />;
    return hide ? <div key={index} className={`${className} revealed`} style={style} onContextMenu={onContextMenu}>
      <button onClick={activate}>{image}</button><HideMedia onHide={hide} />
    </div> : <button key={index} className={className} style={style} onClick={activate} onContextMenu={onContextMenu}>{image}</button>;
  });
  return <>
    {album ? <div className="embedImages embedMedia">{buttons}</div> : buttons}
    {viewer}
  </>;
}

function videoSize(embed: Embed, video: EmbedMedia, isolated: boolean) {
  const poster = embed.thumbnail ?? embed.image;
  const width = video.width ?? poster?.width ?? 400;
  const height = video.height ?? poster?.height ?? 225;
  const tall = embed.provider?.name === "TikTok" || ((isolated || embed.provider?.name === "YouTube") && height > width);
  return fitSize({ width, height, maxWidth: 400, maxHeight: tall ? 450 : 300, minWidth: isolated ? 200 : 150, minHeight: 144 });
}

function EmbeddedFrame({ src, label }: { src: string; label: string }) {
  const report = useContext(MediaPlayback);
  const ref = useMemo(() => {
    const player = embedPlayer(src);
    const connect = player?.ref;
    if (connect) return (frame: HTMLIFrameElement | null) => connect(frame, report);
  }, [src, report]);
  return <iframe className="embedIframe" src={src} ref={ref} title={label} sandbox="allow-scripts allow-same-origin allow-presentation" allow="autoplay; fullscreen" allowFullScreen />;
}

function EmbedVideo({ embed, video, size, external }: {
  embed: Embed; video: EmbedMedia; size: Size; external: ReturnType<typeof embedPlayer>;
}) {
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const autoPlay = useUserSetting(gifAutoPlay);
  const poster = embed.thumbnail ?? embed.image;
  const gif = embed.type === "gifv";
  const src = video.proxy_url ?? video.url;
  const posterFlags = poster && mediaWarning(poster, false) === "spoiler" ? AttachmentFlags.IS_SPOILER : poster?.flags ?? 0;
  const imageFlags = embed.image && mediaWarning(embed.image, false) === "spoiler" ? AttachmentFlags.IS_SPOILER : embed.image?.flags ?? 0;
  const gallery = useMediaGallery([{ ...video, flags: (video.flags ?? 0) | posterFlags | imageFlags, videoSrc: src, description: embed.title }]);
  const { warning, activate, hide } = gallery.tile(0);
  const hideAgain = hide && <HideMedia onHide={hide} />;
  const scope = useContext(AttachmentMessage);
  const openLink = scope?.openLink;
  const onContextMenu = openLink && ((event: React.MouseEvent) => openLink(event, video.url));
  const posterSrc = poster?.proxy_url ?? poster?.url;
  const label = embed.title || t("UPvOia");
  const style = { width: size.width, aspectRatio: `${size.width} / ${size.height}` };
  if (warning) return <div className="embedVideo embedMedia" style={style}><MediaWarning warning={warning} onReveal={activate} /></div>;
  if (external?.provider === "youtube" || external?.provider === "tiktok") return <div className="embedVideo embedMedia" style={style} onContextMenu={onContextMenu}>
    <VideoEmbedPlayer surface="chat" {...external} label={label} poster={posterSrc} />{hideAgain}
  </div>;
  if (external) return <div className="embedVideo embedMedia" style={style} onContextMenu={onContextMenu}>
    {playing ? <EmbeddedFrame src={external.src} label={label} />
      : <>{posterSrc && <img src={proxied(posterSrc)} alt="" />}<button className="embedVideoActions" onClick={() => setPlaying(true)} aria-label={t("R3aFPe")}><PlayIcon size="lg" /></button></>}
    {hideAgain}
  </div>;
  const item = gifVideo(embed);
  const openGif = scope?.openGif;
  if (item) return <div className="embedVideo embedMedia messageGif" style={style}
    onContextMenu={openGif ? (event) => openGif(event, item) : onContextMenu}>
    <GifPreview video={src} gif={item} poster={posterSrc} label={embed.title || t("I5gL2H")} open={activate} />
    <PostedGifStar gif={item} />
    {hideAgain}{gallery.viewer}
  </div>;
  return <div className="embedVideo embedMedia" style={style} onContextMenu={onContextMenu}>
    {gif ? <>
      {failed ? <span className="accessoryError" role="alert">{t("u7vKPs")}</span> :
        <video aria-label={label} src={proxied(src)} poster={proxied(posterSrc)} autoPlay={autoPlay} controls={!autoPlay} loop muted playsInline onError={() => setFailed(true)} />}
      <ExpandVideo onOpen={activate} />
    </> : <VideoPlayer src={src} poster={posterSrc} label={label} preload={video.proxy_url ? "metadata" : "none"} onOpen={activate} speed />}
    {hideAgain}{gallery.viewer}
  </div>;
}

function artwork(embed: Embed, media: EmbedMedia | undefined) {
  if (embed.type !== "audio") return media;
  return media && typeof media.url === "string" && discordMediaURL(media.proxy_url ?? media.url) ? media : undefined;
}

function iconURL(embed: Embed, icon: { proxy_icon_url?: string; icon_url?: string } | undefined) {
  const src = icon?.proxy_icon_url ?? icon?.icon_url;
  return embed.type === "audio" || embed.video ? discordMediaURL(src) : src;
}

function EmbedHeader({ embed }: { embed: Embed }) {
  const icon = iconURL(embed, embed.author);
  return <>
    {embed.provider?.name && <div className="embedProvider embedMargin">{embed.provider.url ? <a {...contentLink(embed.provider.url)}>{embed.provider.name}</a> : embed.provider.name}</div>}
    {embed.author && <div className="embedAuthor embedMargin">
      {icon && <img className="embedAuthorIcon" src={proxied(icon)} alt="" />}
      {embed.author.url ? <a className="embedAuthorName embedAuthorNameLink" {...contentLink(embed.author.url)}>{embed.author.name}</a> : <span className="embedAuthorName">{embed.author.name}</span>}
    </div>}
    {embed.title && <div className="embedTitle embedMargin">{embed.url ? <a className="embedTitleLink" {...contentLink(embed.url)}><Markdown nodes={parseEmbedTitle(embed.title)} /></a> : <Markdown nodes={parseEmbedTitle(embed.title)} />}</div>}
  </>;
}

function SuppressButton({ message }: { message: Message }) {
  const allowed = useAccess(() => canSuppressEmbeds(message));
  if (!allowed) return null;
  return <button type="button" className="embedSuppressButton" aria-label={t("GT3fNz")} onClick={(event) => {
    event.stopPropagation();
    confirmSuppressEmbeds(message, event.shiftKey);
  }}><XSmallIcon size="xs" /></button>;
}

interface EmbedProps {
  embed: Embed;
  guildId?: string | null;
  channelId: string;
  suppressible?: Message;
}

function linksInvite(embed: Embed) {
  return [embed.url, embed.author?.url, embed.provider?.url, embed.author?.name, embed.provider?.name, embed.footer?.text]
    .some((value) => value && containsInvite(value));
}

export function MessageEmbed({ spoiler, edited, children, ...props }: EmbedProps & { spoiler: boolean; edited: string | null; children?: ReactNode }) {
  const embed = useHook("message.embed", props.embed, { channelId: props.channelId });
  const inline = embed.type === "image" || embed.type === "gifv" ||
    (embed.type !== "rich" && embed.type !== "components" && !embed.author && !embed.title && !!(embed.image || embed.video));
  const visible = useUserSetting(inline ? inlineEmbedMedia : renderEmbeds);
  const hideInvites = useStreamerMode(hideInstantInvites);
  if (!visible || (hideInvites && linksInvite(embed))) return null;
  const sku = storeSku(embed);
  const content = embed.type === "components" ? <div className="componentEmbedContainer">
    {props.suppressible && <SuppressButton message={props.suppressible} />}
    {children}
  </div> : sku ? <StoreEmbed skuId={sku}><EmbedContent {...props} embed={embed} original={props.embed} inline={inline} /></StoreEmbed>
    : <EmbedContent {...props} embed={embed} original={props.embed} inline={inline} />;
  const sensitive = sensitiveMedia(embed.flags);
  if (!spoiler && !sensitive) return content;
  const key = `${edited}:${embed.flags}:${embed.url}:${embed.image?.url}:${embed.video?.url}:${embed.thumbnail?.url}:${embed.audio?.proxy_url}`;
  return <ObscuredMedia key={key} sensitive={sensitive} spoiler={spoiler}>{content}</ObscuredMedia>;
}

function EmbedContent({ embed, original, guildId, channelId, inline, suppressible }: EmbedProps & { original: Embed; inline: boolean }) {
  const audioCard = embed.type === "audio";
  const track = audioCard ? embed.audio : undefined;
  const src = discordMediaURL(track?.proxy_url);
  const cover = artwork(embed, embed.image);
  const images = audioCard ? (!src && cover ? [cover] : []) : embedImages(embed);
  const fields = richFields(embed);
  const clip = audioCard ? undefined : embed.video;
  const playerURL = clip?.proxy_url == null && images.length < 2 ? clip?.url : undefined;
  const external = useMemo(() => playerURL ? embedPlayer(playerURL) : undefined, [playerURL]);
  const size = clip && videoSize(embed, clip, external?.provider === "youtube" || external?.provider === "tiktok");
  const player = clip && size && <EmbedVideo key={clip.url} embed={embed} video={clip} size={size} external={external} />;
  const video = player && size && embed.type !== "gifv" && (clip?.proxy_url || external) && embed.url ?
    <MediaSlot source={{ embed, inline }} aspect={size.width / size.height} frame={!!external}>{player}</MediaSlot> : player;
  const audio = src && track && <div className="embedAudio embedMedia">
    <ObscuredMedia key={src} media={typeof track.url === "string" ? track : { ...track, url: src }}>
      <MediaSlot source={{ embed, inline }} audio>
        <AudioPlayer src={src} label={track.description || embed.title} link={embed.url ? { url: embed.url } : undefined} />
      </MediaSlot>
    </ObscuredMedia>
  </div>;
  const visual = audio ?? (images.length > 1 || (!video && images.length > 0)
    ? <EmbedImages images={images} animation={images.length === 1 ? gifVideo(embed) : undefined} /> : video);
  const poster = artwork(embed, embed.thumbnail);
  const thumbnail = !video && poster && <EmbedImages images={[poster]} thumbnail={!inline} />;
  if (inline) return visual || thumbnail ? <div className="embed inlineMediaEmbed">{visual ?? thumbnail}</div> : null;
  if (audioCard && !visual && !thumbnail && !embed.title && !embed.provider && !embed.author && !embed.description && !embed.footer && !embed.timestamp) return null;
  const icon = iconURL(embed, embed.footer);
  const mediaSize = size ?? (cover && !audio && fitSize({ width: cover.width ?? 400, height: cover.height ?? 300, maxWidth: 400, maxHeight: 300 }));
  const maxWidth = images.length > 1 ? 520 : mediaSize && (mediaSize.width >= 300 || clip) ? mediaSize.width + 33 : 520;
  return <article className="embed embedFull markup" style={{
    borderInlineStartColor: embed.color != null && embed.color !== 0xffffff ? (intToHex(embed.color) ?? undefined) : undefined,
    maxWidth: `min(100%, ${maxWidth}px)`,
  }}>
    <div className="gridContainer"><div className={`grid${thumbnail ? " hasThumbnail" : ""}`}>
      {suppressible && <SuppressButton message={suppressible} />}
      <Slot name="message.embed" props={{ embed: original, channelId }} />
      <EmbedHeader embed={embed} />
      {embed.description && embed.type !== "video" && embed.type !== "image" && embed.type !== "gifv" &&
        <div className="embedDescription embedMargin"><Markdown guildId={guildId} channelId={channelId} nodes={parseEmbedDescription(embed.description)} /></div>}
      {!!fields?.length && <div className="embedFields">{embedFieldLayout(fields).map(({ field, gridColumn }, index) =>
        <div className="embedField" style={{ gridColumn }} key={index}>
          <div className="embedFieldName"><Markdown guildId={guildId} channelId={channelId} nodes={parseEmbedTitle(field.name)} /></div>
          <div className="embedFieldValue"><Markdown guildId={guildId} channelId={channelId} nodes={parseEmbedDescription(field.value)} /></div>
        </div>)}</div>}
      {visual}
      {thumbnail}
      {(embed.footer || embed.timestamp) && <div className="embedFooter embedMargin">
        {icon && <img className="embedFooterIcon" src={proxied(icon)} alt="" />}
        <span className="embedFooterText">{embed.footer?.text}{embed.footer && embed.timestamp && <span className="embedFooterSeparator">•</span>}{embed.timestamp && <time dateTime={embed.timestamp}>{calendarFormat(new Date(embed.timestamp))}</time>}</span>
      </div>}
    </div></div>
  </article>;
}
