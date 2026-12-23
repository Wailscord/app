import { discordAppHosts } from "@/discord/inviteLinks";
import { projectRoute } from "@/router/projectLinks";
import { changelogPath } from "@/router/settings";
import { safeURL } from "@/utils/externalURL";
import { snowflake } from "@/utils/snowflake";
import { boostLink, communityPage, guildDialog, guildFeature } from "./guildLinks";
import { featureLink, membershipLink } from "./featureLinks";

export function serverShopPath(path: string) {
  const match = /^(\/channels\/(\d{1,20})\/shop(?:\/(\d{1,20}))?)\/?(?:[?#]|$)/.exec(path);
  if (match && snowflake(match[2]) && (match[3] == null || snowflake(match[3]))) return match[1];
}

export function threadLinkPath(path: string) {
  const match = /^\/channels\/(\d{1,20})\/(\d{1,20})\/threads\/(\d{1,20})(?:\/(\d{1,20}))?$/.exec(path);
  if (!match) return;
  const [, guildId, channelId, threadId, messageId] = match;
  if (!snowflake(guildId) || !snowflake(channelId) || !snowflake(threadId) || threadId === channelId) return;
  if (messageId == null) return { kind: "channel", guildId, channelId, threadId, messageId: undefined } as const;
  if (snowflake(messageId)) return { kind: "channel", guildId, channelId, threadId, messageId } as const;
}

export function contentURL(raw: string) {
  if (raw.startsWith("/") && (boostLink(raw) || projectRoute(raw) || serverShopPath(raw) || guildFeature(raw) || communityPage(raw) ||
    guildDialog(raw) || featureLink(raw) || membershipLink(raw))) {
    return safeURL(`https://discord.com${raw}`);
  }
  if (changelogPath.test(raw)) raw = `https://discord.com${raw}`;
  const url = safeURL(raw);
  if (url?.protocol === "https:" && Object.hasOwn(discordAppHosts, url.hostname) && /^\/(?:api\/)?oauth2\/authorize\/?$/.test(url.pathname)) {
    const match = /^https:\/\/([^/?#]+)(\/[^?#]*)/i.exec(raw);
    if (!match || raw.includes("\\") || match[1].toLowerCase() !== url.host || match[2] !== url.pathname) return null;
  }
  if (url && (url.protocol === "discord:" || Object.hasOwn(discordAppHosts, url.hostname))) {
    const path = url.protocol === "discord:" && url.hostname && url.hostname !== "-" ? `/${url.hostname}${url.pathname}` : url.pathname;
    if ((path.startsWith("/guilds/") || path.startsWith("/channels/") || path === "/conjure" || path.startsWith("/conjure/") ||
      path.startsWith("/feature/") || path.startsWith("/member-verification") || changelogPath.test(path)) &&
      (raw.includes("\\") || path.endsWith("//") || /^[a-z]+:\/\/[^/?#]*(\/[^?#]*)?/i.exec(raw)?.[1] !== url.pathname)) return null;
  }
  return url;
}
