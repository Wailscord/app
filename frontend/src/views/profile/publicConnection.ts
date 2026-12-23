import { snowflake } from "@/utils/snowflake";
import { connectionMetadata } from "@/discord/connectionMetadata";
import { providers } from "@/views/settings/connectionProviders";
import { isAccountText } from "../../utils/isAccountText";

function profileURL(type: string, id: string, name: string) {
  switch (type) {
    case "bluesky": return `https://bsky.app/profile/${encodeURIComponent(id).replaceAll("%3A", ":")}`;
    case "ebay": return `https://www.ebay.com/usr/${encodeURIComponent(name)}`;
    case "github": return `https://github.com/${encodeURIComponent(name)}`;
    case "instagram": return `https://www.instagram.com/${encodeURIComponent(name)}`;
    case "letterboxd": return `https://letterboxd.com/${encodeURIComponent(name)}/`;
    case "reddit": return `https://www.reddit.com/u/${encodeURIComponent(name)}`;
    case "roblox": return `https://roblox.com/users/${encodeURIComponent(id)}/profile`;
    case "spotify": return `https://open.spotify.com/user/${encodeURIComponent(id)}`;
    case "steam": return `https://steamcommunity.com/profiles/${encodeURIComponent(id)}`;
    case "tiktok": return `https://www.tiktok.com/@${encodeURIComponent(name)}`;
    case "twitch": return `https://www.twitch.tv/${encodeURIComponent(name)}`;
    case "twitter": return `https://x.com/${encodeURIComponent(name)}`;
    case "twitter_legacy": return `https://twitter.com/${encodeURIComponent(name)}`;
    case "youtube": return `https://www.youtube.com/channel/${encodeURIComponent(id)}`;
  }
}

export interface RoleConnection extends Record<string, unknown> {
  application: { id: string; name: string; bot?: unknown };
  platform_name?: string | null;
  platform_username?: string | null;
}

export function roleAppConnection(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const { application, platform_name, platform_username } = value as Record<string, unknown>;
  if (!application || typeof application !== "object" || !("id" in application) || !snowflake(application.id) ||
      !("name" in application) || !isAccountText(application.name)) return;
  if ((platform_name != null && !isAccountText(platform_name)) || (platform_username != null && !isAccountText(platform_username))) return;
  return value as RoleConnection;
}

export function publicConnection(value: unknown) {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return;
  const { type, id, name, visibility, hidden, revoked, settings, verified, metadata, metadata_visibility } = value as Record<string, unknown>;
  if ((visibility !== undefined && visibility !== 1) || hidden || revoked || settings !== undefined) return;
  if (typeof type !== "string" || type === "contacts" || type === "soundcloud" || !isAccountText(id) || !isAccountText(name)) return;
  const key = type === "twitter_legacy" ? "twitter" : type;
  if (!Object.hasOwn(providers, key)) return;

  const details = metadata_visibility === undefined || metadata_visibility === 1 ? connectionMetadata(type, metadata) : undefined;
  return { type, id, name, provider: providers[key], href: profileURL(type, id, name), verified: verified === true, details };
}
