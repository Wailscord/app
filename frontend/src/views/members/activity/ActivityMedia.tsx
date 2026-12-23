import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Browser } from "@wailsio/runtime";
import { Tooltip, cx } from "@/components/common";
import { canonicalGameId, canOpenGameProfile, gameIsRestricted, type ApplicationRecord, type GameRecord } from "@/discord/games";
import type { MemberActivityEntry } from "@/discord/memberActivity";
import type { Activity } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { CrunchyrollNeutralIcon, PlaystationNeutralIcon, SpotifyNeutralIcon, UnknownGameIcon, XboxNeutralIcon } from "@/icons";
import { isMock, proxied } from "@/platform/native";
import { useGameRecord } from "@/stores/actions/statusGames";
import { isApplicationRestricted } from "@/stores/applications";
import { getCurrentUserId, useCurrentUser } from "@/stores/user";
import { applicationAssetURL, applicationIconURL } from "@/utils/cdn";
import { hsl, hslToRgb } from "@/utils/colorSpace";
import { intToHex } from "@/utils/colors";
import { applicationWebURL, discordMediaURL } from "@/utils/externalURL";
import { snowflake } from "@/utils/snowflake";
import { usePublicActivity } from "@/views/discoverApps/actions";
import { gameAssetURL } from "@/views/gameProfile/media";
import { confirmActivityLink } from "@/views/links/ConfirmExternalLink";
import { useAvatarPalette } from "@/views/profile/useAvatarPalette";
import { containsInvite, hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";

export function spotifyLink(kind: "track" | "artist" | "album" | "episode" | "show", id: unknown) {
  if (typeof id === "string" && /^[a-zA-Z0-9]{1,64}$/.test(id)) return `https://open.spotify.com/${kind}/${id}`;
}

export function useActivityLink(current: () => boolean) {
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => { request.current?.abort(); request.current = null; }, []);
  return (href: string) => {
    const account = getCurrentUserId();
    if (!account || !current() || request.current || !applicationWebURL(href) ||
      hideInstantInvites(useStreamerMode.getState()) && containsInvite(href)) return;
    const pending = request.current = new AbortController();
    void confirmActivityLink(href, account, pending.signal).then(async url => {
      if (!url || pending.signal.aborted || !current() || getCurrentUserId() !== account ||
        hideInstantInvites(useStreamerMode.getState()) && containsInvite(url)) return;
      if (isMock) window.open(url, "_blank", "noopener,noreferrer");
      else await Browser.OpenURL(url);
    }).catch(() => {
      if (!pending.signal.aborted && current()) showToast(t("RW4lJz"), { kind: "error" });
    }).finally(() => { if (request.current === pending) request.current = null; });
  };
}

function overlayColor(value: number) {
  for (let i = 0; i < 7; i++) {
    const luma = .299 * (value >> 16) + .587 * (value >> 8 & 255) + .114 * (value & 255);
    if (luma <= .275 * 255) break;
    const { hue, saturation, lightness } = hsl(value);
    value = hslToRgb(hue, saturation, lightness / 2);
  }
  return intToHex(value) ?? "#000000";
}

export function useActivityGradient() {
  const [src, setSrc] = useState<string>();
  const [first, second] = useAvatarPalette(src);
  return {
    background: src ? `linear-gradient(45deg, ${overlayColor(first)}, ${overlayColor(second)})` : undefined,
    onLoad: (image: HTMLImageElement) => setSrc(image.currentSrc || image.src),
  };
}

export function activityProvider(entry: MemberActivityEntry) {
  switch (entry.content_type) {
    case 1: case 3: return entry.extra.platform === 1 ? "xbox" : entry.extra.platform === 2 ? "playstation" : undefined;
    case 2: return "crunchyroll";
    case 5: return entry.extra.entries[0]?.media.provider === 1 ? "spotify" : undefined;
    case 6: return entry.extra.media.provider === 1 ? "spotify" : undefined;
  }
}

const providerIcons = { xbox: XboxNeutralIcon, playstation: PlaystationNeutralIcon, crunchyroll: CrunchyrollNeutralIcon, spotify: SpotifyNeutralIcon };
export function ActivityProviderIcon({ entry, onClick }: { entry: MemberActivityEntry; onClick?: () => void }) {
  const provider = activityProvider(entry);
  if (!provider) return null;
  const Icon = providerIcons[provider];
  const label = provider === "crunchyroll" ? t("jdJYXw") : provider === "spotify" ? entry.content_type === 5 ? t("rRffNz") : t("0ZB/XE") : t("YR4cHH");
  const icon = <Icon size="xs" color="currentColor" />;
  return onClick ? <Tooltip text={label}><button type="button" className="ma-provider wc-focus-ring" onClick={event => {
    event.stopPropagation(); onClick();
  }}>{icon}</button></Tooltip> : <span className="ma-provider" role="img" aria-label={label}>{icon}</span>;
}

interface SourceProps { entry: MemberActivityEntry; activity?: Activity }
export interface Art {
  app?: ApplicationRecord;
  game?: GameRecord;
  image?: string;
  small?: string;
  label?: string;
  tip?: string;
  smallTip?: string;
}

function mediaURL(raw?: string) {
  if (!raw) return;
  if (/^https:\/\/i\.scdn\.co\/image\/[a-zA-Z0-9]+$/.test(raw)) return proxied(raw);
  return proxied(discordMediaURL(raw));
}

function activityAsset(id: string | undefined, image?: string) {
  if (typeof image !== "string") return;
  if (image.startsWith("spotify:")) return mediaURL(`https://i.scdn.co/image/${image.slice(8)}`);
  if (image.startsWith("mp:external/")) return mediaURL(`https://media.discordapp.net/${image.slice(3)}`);
  return applicationAssetURL(id, image, 256);
}

function gameImage(game: GameRecord | undefined, kind: "icon" | "cover") {
  const asset = game?.media?.[kind];
  if (!game || !asset) return;
  if (asset.type === "url") return mediaURL(asset.value);
  if (/^[A-Za-z0-9_-]+$/.test(asset.value)) return gameAssetURL(game.id, asset, 128);
}

interface ArtworkProps extends SourceProps {
  showCover?: boolean;
  children: (art: Art) => ReactNode;
}

function GameArtwork({ gameId, app, ...props }: ArtworkProps & { gameId: string; app: ApplicationRecord }) {
  const game = useGameRecord(gameId);
  const me = useCurrentUser();
  if (game && gameIsRestricted(game, me?.nsfw_allowed === true)) return props.children({});
  return artwork(props, app, game, !!me && !!game && canOpenGameProfile(game, me.nsfw_allowed === true));
}

export function Artwork(props: ArtworkProps) {
  const id = "application_id" in props.entry.extra ? props.entry.extra.application_id : undefined;
  const app = usePublicActivity(snowflake(id) ? id : undefined);
  const me = useCurrentUser();
  if (app && isApplicationRestricted(app, me?.nsfw_allowed)) return props.children({});
  const gameId = app && canonicalGameId(app);
  return app && snowflake(gameId) ? <GameArtwork {...props} app={app} gameId={gameId} /> : artwork(props, app);
}

function artwork({ entry, activity, showCover = true, children }: ArtworkProps, app?: ApplicationRecord, game?: GameRecord, canOpen = false) {
  const assets = activity?.assets;
  const large = activityAsset(activity?.application_id, assets?.large_image);
  const small = activity?.application_id === "981509069309354054" ? undefined : activityAsset(activity?.application_id, assets?.small_image);
  const icon = app?.icon && /^[A-Za-z0-9_-]+$/.test(app.icon) ? applicationIconURL(app.id, app.icon) : undefined;
  const rich = large ?? (activity && (gameImage(game, "icon") ?? icon));
  let image = rich;
  if (!image) {
    if (entry.content_type === 2) image = activityAsset(entry.extra.application_id, entry.extra.media_assets_large_image);
    if (entry.content_type === 5) image = mediaURL(entry.extra.entries[0]?.media.image_url);
    if (entry.content_type === 6) image = mediaURL(entry.extra.media.image_url);
    image ??= (showCover ? gameImage(game, "cover") : undefined) ?? icon ?? gameImage(game, "icon") ?? small;
  }
  return children({ app, game: canOpen ? game : undefined, image, small: rich ? small : undefined,
    label: entry.content_type === 2 ? entry.extra.media_title : app ? t("tiKyYg", { applicationName: app.name }) : undefined,
    tip: large ? assets?.large_text?.trim() : undefined, smallTip: assets?.small_text?.trim() });
}

interface ThumbProps {
  size?: 48 | 60 | 64 | 72 | 100;
  onClick?: () => void;
  className?: string;
  ariaLabel?: string;
  showCover?: boolean;
  onLoad?: (image: HTMLImageElement) => void;
}

function ImageAsset({ src, label, tip, onLoad }: Pick<ThumbProps, "onLoad"> & { src?: string; label?: string; tip?: string }) {
  const [failed, setFailed] = useState<string>();
  const hide = useStreamerMode(hideInstantInvites);
  const alt = tip || label || t("2B/phM");
  const safe = hide ? redactInvites(alt) : alt;
  if (!src || src === failed) return <UnknownGameIcon size="custom" width="100%" height="100%" color="currentColor" aria-label={safe} />;
  const image = <img alt={safe} src={src} draggable={false} onLoad={onLoad && (event => onLoad(event.currentTarget))} onError={() => setFailed(src)} />;
  return tip ? <Tooltip text={safe}>{image}</Tooltip> : image;
}

export function Thumbnail({ art, className, size = 72, showCover = true, ariaLabel, onClick, onLoad, onSmallClick }: ThumbProps & { art: Art; onSmallClick?: () => void }) {
  const small = size !== 48 && art.small && <ImageAsset src={art.small} tip={art.smallTip} />;
  const image = <ImageAsset src={art.image} label={art.label} tip={art.tip} onLoad={onLoad} />;
  return <span className={cx("ma-thumbnail", className, small && "has-small", size === 60 && "is-60", showCover && !small && size !== 48 && "has-cover")}
    style={{ width: size, minHeight: size }}>
    {onClick ? <button type="button" className="ma-large wc-focus-ring" aria-label={ariaLabel} onKeyDown={e => e.stopPropagation()}
      onClick={event => { event.stopPropagation(); onClick(); }}>{image}</button> : <span className="ma-large">{image}</span>}
    {small && (onSmallClick ? <button type="button" className="ma-small wc-focus-ring" onClick={onSmallClick}>{small}</button>
      : <span className="ma-small">{small}</span>)}
  </span>;
}

export function ActivityThumbnail({ entry, activity, ...props }: SourceProps & ThumbProps) {
  return <Artwork entry={entry} activity={activity} showCover={props.showCover}>{art => <Thumbnail art={art} {...props} />}</Artwork>;
}
