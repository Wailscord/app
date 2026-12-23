import { proxied } from "@/platform/native";
import { snowflake, timestampFromId } from "./snowflake";
import { StickerFormat } from "./stickers";

const CDN = "https://cdn.discordapp.com";
const MEDIA_PROXY = "https://media.discordapp.net";
const ASSETS = "https://discord.com/assets";

export const IMAGE_SIZES = [
  16, 20, 22, 24, 28, 32, 40, 44, 48, 56, 60, 64, 80, 96, 100, 128, 160, 240, 256, 300, 320, 480, 512, 600, 640, 1024,
  1280, 1536, 2048, 3072, 4096,
];

export const DEFAULT_AVATARS = [
  "18e336a74a159cfd.png",
  "788f05731f8aa02e.png",
  "9855d7e3b9780976.png",
  "2ccd8ae8b2379360.png",
  "411d8a698dd15ddf.png",
  "320d5a40d309f942.png",
];

export const DEFAULT_GROUP_DM_AVATARS = [
  "b8c21efe7946ee22.png",
  "d2381e46ddd9af79.png",
  "f06f874912a9a404.png",
  "84ada88a442f014d.png",
  "adc958faf2495e83.png",
  "e8a3e602806eb4e0.png",
  "2ccd0ae2e8934844.png",
  "95fad9fee060f9ae.png",
];

const BOT_AVATARS: Record<string, string> = {
  clyde: "21780237ddb5a32a.png",
  nitro: "831e5ece1b294fcd.png",
  nitro_wumpus: "94aee1879acdfd6e.png",
};

export function cdnSize(px: number, allowRoundDown = false): number {
  let lower = IMAGE_SIZES[0];
  for (const size of IMAGE_SIZES) {
    if (px === size) return size;
    if (px < size) return allowRoundDown && px / lower <= 1.25 ? lower : size;
    lower = size;
  }
  return lower;
}

function scaled(size: number): number {
  return cdnSize(size * (globalThis.devicePixelRatio ?? 1));
}

export function applicationAssetURL(applicationId: string | undefined, assetId: unknown, size?: number, format: "png" | "webp" = "png") {
  if (!snowflake(applicationId) || !snowflake(assetId)) return;
  const query = size == null ? "" : `?size=${cdnSize(size)}`;
  return proxied(`${CDN}/app-assets/${applicationId}/${assetId}.${format}${query}`);
}

export function storeAssetURL(applicationId: string | undefined, assetId: unknown, size?: number, format: "webp" | "mp4" | "gif" = "webp") {
  if (!snowflake(applicationId) || !snowflake(assetId)) return;
  const query = size == null ? "" : `?size=${scaled(size)}`;
  return proxied(`${CDN}/app-assets/${applicationId}/store/${assetId}.${format}${query}`);
}

export function isAnimatedHash(hash: string | null | undefined): boolean {
  return hash?.startsWith("a_") === true;
}

export function assetURL(file: string): string {
  return proxied(`${ASSETS}/${file}`) ?? "";
}

interface ImageOptions {
  path: string;
  id: string;
  hash: string;
  size?: number;
  canAnimate?: boolean;
  lossless?: boolean;
  keepAspectRatio?: boolean;
  canWebP?: boolean;
  format?: string;
}

function imageURL(o: ImageOptions): string {
  const canWebP = o.canWebP ?? true;
  const animated = o.canAnimate === true && isAnimatedHash(o.hash);
  let ext = o.format ?? (animated ? (canWebP ? "webp" : "gif") : "jpg");
  if (o.canAnimate === true && o.hash.startsWith("v_")) ext = "mp4";
  if (ext === "jpg") ext = canWebP ? "webp" : "png";
  const url = `${CDN}/${o.path}/${o.id}/${o.hash}.${ext}`;
  if (ext === "mp4") return proxied(url) ?? "";
  const q = new URLSearchParams();
  if (o.size != null) q.set("size", String(scaled(o.size)));
  if (o.keepAspectRatio != null) q.set("keep_aspect_ratio", String(o.keepAspectRatio));
  if (o.lossless === true) q.set("quality", "lossless");
  if (ext === "webp" && animated) q.set("animated", "true");
  return proxied(`${url}?${q}`) ?? "";
}

export function defaultAvatarIndex(userId: string | null | undefined, discriminator?: string | null): number {
  const disc = Number.parseInt(discriminator ?? "0", 10);
  if (disc > 0) return disc % 5;
  if (userId == null) return 0;
  return Number((BigInt(userId) >> 22n) % BigInt(DEFAULT_AVATARS.length));
}

export function defaultAvatarURL(userId: string | null | undefined, discriminator?: string | null): string {
  return assetURL(DEFAULT_AVATARS[defaultAvatarIndex(userId, discriminator)]);
}

export interface AvatarUser {
  id: string;
  avatar: string | null;
  discriminator?: string;
  bot?: boolean;
}

export function userAvatarURL(user: AvatarUser, canAnimate = false, size = 128): string {
  if (user.bot === true) {
    const builtin = user.avatar != null ? BOT_AVATARS[user.avatar] : undefined;
    if (builtin != null) return assetURL(builtin);
    if (user.avatar == null && user.discriminator === "0000") return assetURL(DEFAULT_AVATARS[0]);
  }
  if (user.avatar == null) return defaultAvatarURL(user.id, user.discriminator);
  return imageURL({ path: "avatars", id: user.id, hash: user.avatar, size, canAnimate });
}

export function memberAvatarURL(
  guildId: string,
  userId: string,
  avatar: string | null | undefined,
  canAnimate = false,
  size = 128,
): string | undefined {
  if (avatar == null) return undefined;
  const animated = canAnimate && isAnimatedHash(avatar);
  const q = new URLSearchParams({ size: String(scaled(size)) });
  if (animated) q.set("animated", "true");
  return proxied(`${CDN}/guilds/${guildId}/users/${userId}/avatars/${avatar}.webp?${q}`);
}

export function displayAvatarURL(
  user: AvatarUser,
  member: { avatar?: string | null } | undefined,
  guildId: string | null | undefined,
  canAnimate = false,
  size = 128,
): string {
  const m = guildId != null ? memberAvatarURL(guildId, user.id, member?.avatar, canAnimate, size) : undefined;
  return m ?? userAvatarURL(user, canAnimate, size);
}

function bannerQuery(hash: string, canAnimate: boolean, size: number, ext: string): string {
  const q = new URLSearchParams({ size: String(scaled(size)) });
  if (ext === "webp" && canAnimate && isAnimatedHash(hash)) q.set("animated", "true");
  return q.toString();
}

export function userBannerURL(userId: string, banner: string | null | undefined, canAnimate = false, size = 600) {
  if (banner == null) return undefined;
  const ext = canAnimate && isAnimatedHash(banner) ? "webp" : "png";
  return proxied(`${CDN}/banners/${userId}/${banner}.${ext}?${bannerQuery(banner, canAnimate, size, ext)}`);
}

export function memberBannerURL(
  guildId: string,
  userId: string,
  banner: string | null | undefined,
  canAnimate = false,
  size = 600,
): string | undefined {
  if (banner == null) return undefined;
  const ext = canAnimate && isAnimatedHash(banner) ? "webp" : "png";
  const q = bannerQuery(banner, canAnimate, size, ext);
  return proxied(`${CDN}/guilds/${guildId}/users/${userId}/banners/${banner}.${ext}?${q}`);
}

export function guildIconURL(
  guild: { id: string; icon: string | null | undefined },
  size: number,
  canAnimate = false,
  lossless = false,
): string | undefined {
  if (guild.icon == null) return undefined;
  return imageURL({ path: "icons", id: guild.id, hash: guild.icon, size, canAnimate, lossless });
}

export function guildBannerURL(guild: { id: string; banner?: string | null }, canAnimate = false) {
  if (guild.banner == null) return undefined;
  const animated = canAnimate && isAnimatedHash(guild.banner);
  const q = new URLSearchParams({ size: String(scaled(360)) });
  if (animated) q.set("animated", "true");
  return proxied(`${CDN}/banners/${guild.id}/${guild.banner}.webp?${q}`);
}

export function guildSplashURL(guild: { id: string; splash?: string | null }, size?: number) {
  if (guild.splash == null) return undefined;
  const px = cdnSize(size ?? (globalThis.screen?.width ?? 1024) * (globalThis.devicePixelRatio ?? 1));
  return proxied(`${CDN}/splashes/${guild.id}/${guild.splash}.jpg?size=${px}`);
}

export function guildDiscoverySplashURL(guild: { id: string; discovery_splash?: string | null }, size?: number) {
  if (guild.discovery_splash == null) return undefined;
  const px = cdnSize(size ?? (globalThis.screen?.width ?? 1024) * (globalThis.devicePixelRatio ?? 1));
  return proxied(`${CDN}/discovery-splashes/${guild.id}/${guild.discovery_splash}.jpg?size=${px}`);
}

export function channelIconURL(channel: { id: string; icon?: string | null; application_id?: string }, size = 128) {
  if (channel.icon != null) {
    if (channel.application_id != null) return applicationIconURL(channel.application_id, channel.icon, size);
    return imageURL({ path: "channel-icons", id: channel.id, hash: channel.icon, size, canWebP: false });
  }
  return assetURL(DEFAULT_GROUP_DM_AVATARS[timestampFromId(channel.id) % DEFAULT_GROUP_DM_AVATARS.length]);
}

export function applicationIconURL(applicationId: string, icon: string, size = 128): string {
  return imageURL({ path: "app-icons", id: applicationId, hash: icon, size, canWebP: false });
}

export function emojiURL(id: string, animated: boolean, size = 48, forcePNG = false): string {
  const ext = forcePNG ? "png" : "webp";
  const px = cdnSize(size * (globalThis.devicePixelRatio ?? 1), false);
  const anim = !forcePNG && animated ? "&animated=true" : "";
  return proxied(`${CDN}/emojis/${id}.${ext}?size=${px}${anim}`) ?? "";
}

export function stickerAssetURL(sticker: { id: string; format_type: number }, size: number, isPreview: boolean): string {
  let format = sticker.format_type;
  if (isPreview && format === StickerFormat.GIF) format = StickerFormat.PNG;
  const ext = { 1: "webp", 2: "png", 3: "json", 4: "gif" }[format] ?? "png";
  if (format === StickerFormat.LOTTIE) return `https://discord.com/stickers/${sticker.id}.json`;
  const passthrough = format === StickerFormat.APNG && isPreview ? "&passthrough=false" : "";
  const lossless = ext === "webp" ? "&quality=lossless" : "";
  const px = cdnSize(size * Math.min(2, globalThis.devicePixelRatio ?? 1));
  return `${MEDIA_PROXY}/stickers/${sticker.id}.${ext}?size=${px}${passthrough}${lossless}`;
}

export function stickerURL(sticker: { id: string; format_type: number }, size = 160, isPreview = false): string {
  return proxied(stickerAssetURL(sticker, size, isPreview)) ?? "";
}

export function soundboardURL(id: string): string {
  return proxied(`${CDN}/soundboard-sounds/${id}`) ?? "";
}

export function roleIconURL(role: { id: string; icon?: string | null }, size?: number): string | undefined {
  if (role.icon == null) return undefined;
  const q = size != null ? `size=${scaled(size)}&quality=lossless` : "quality=lossless";
  return proxied(`${CDN}/role-icons/${role.id}/${role.icon}.webp?${q}`);
}

export function avatarDecorationURL(asset: string | null | undefined, size = 70, canAnimate = false) {
  if (asset == null) return undefined;
  const px = cdnSize(size * (globalThis.devicePixelRatio ?? 1), false);
  return proxied(`${CDN}/avatar-decoration-presets/${asset}.png?size=${px}&passthrough=${canAnimate}`);
}

export function guildTagBadgeURL(guildId: string, badge: string, size = 16): string | undefined {
  return proxied(`${CDN}/clan-badges/${guildId}/${badge}.png?size=${size}`);
}
