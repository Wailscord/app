import type { MouseEvent } from "react";
import { appInstallLink, type AppInstallLink } from "@/discord/appInstallLink";
import { gameProfileId } from "@/discord/games";
import { discordAppHosts, inviteReference } from "@/discord/inviteLinks";
import { libraryAction } from "@/discord/library";
import { oauthRequest, type OAuthRequest } from "@/discord/oauthLink";
import { conjurePath, projectRoute } from "@/router/projectLinks";
import { activityBookmark, validFrameHash, type ActivityBookmark } from "@/discord/mainActivity";
import { directoryPath, directoryView, isDirectoryPath } from "@/router/appDirectory";
import { changelogPath, settingsLinkSection } from "@/router/settings";
import { testModePath, testModeRoot } from "@/router/testMode";
import { readJSON, writeJSON } from "@/stores/core";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { validSummaryId } from "@/discord/summaries";
import { snowflake } from "@/utils/snowflake";
import { webEmbedTargets, type MarkdownNode } from "./ast";
import { contentURL, serverShopPath, threadLinkPath } from "./contentURL";
import { guildGameShopPath } from "./gameShopLinks";
import { featureLink, membershipLink, type FeatureAction } from "./featureLinks";
import { boostLink, communityPage, guildDialog, guildFeature, type GuildDialog, type GuildPage } from "./guildLinks";

export type Destination =
  | AppInstallLink
  | OAuthRequest
  | { kind: "device" }
  | FeatureAction
  | GuildDialog
  | { kind: "invite"; code: string; eventId?: string }
  | { kind: "giftCode"; code: string }
  | { kind: "template"; code: string }
  | { kind: "profile"; id: string; tab?: "wishlist" }
  | { kind: "activity"; applicationId: string; bookmark: ActivityBookmark }
  | { kind: "event"; guildId: string; eventId: string; occurrenceId?: string }
  | { kind: "guildPage"; guildId: string; page: GuildPage; itemId?: string }
  | { kind: "channel"; guildId: string | null; channelId?: string; messageId?: string; threadId?: string; frameHash?: string; summaryId?: string; conversationId?: string }
  | { kind: "page"; path: string }
  | { kind: "external"; url: URL };

const pageWithParameters = /^\/(?:shop|store|quest-home|discovery\/quests)(?:[?#]|$)/;

export function discoveryGame(path: string) {
  return path.startsWith("/discovery/servers?game=") && snowflake(path.slice("/discovery/servers?game=".length));
}

export function shopSubpage(path: string) {
  const collection = /^\/shop\/collection\/(\d+)\/?(?:[?#]|$)/.exec(path);
  if (collection && snowflake(collection[1])) return `/shop/collection/${collection[1]}`;
  const legacy = /^\/store\/(?:skus|applications)\/(\d+)(?:\/[a-zA-Z0-9-]+)?\/?(?:[?#]|$)/.exec(path);
  if (legacy && snowflake(legacy[1])) return "/store";
}

export function channelTopicLink(path: string) {
  const match = /^\/channels\/(\d{1,20})\/(\d{1,20})(?:\/(\d{1,20}))?\?([^#]{1,1000})$/.exec(path);
  if (!match) return;
  const [, guildId, channelId, messageId, search] = match;
  if (!snowflake(guildId) || !snowflake(channelId) || messageId && !snowflake(messageId)) return;
  const params = new URLSearchParams(search);
  const ids = params.getAll("conversation_id");
  if (ids.length) {
    if (ids.length !== 1 || !messageId || !snowflake(ids[0]) || params.has("summaryId")) return;
    return { kind: "channel", guildId, channelId, messageId, conversationId: ids[0] } as const;
  }
  const summaries = params.getAll("summaryId");
  if (summaries.length === 1 && validSummaryId(summaries[0])) {
    return { kind: "channel", guildId, channelId, messageId, summaryId: summaries[0] } as const;
  }
}

export function appDestination(path: string): Exclude<Destination, { kind: "external" }> | undefined {
  if (path.startsWith("/member-verification")) return membershipLink(path);
  if (path.startsWith("/feature/") && !path.startsWith("/feature/family-center/my-family/")) return featureLink(path);
  if (path.startsWith(testModeRoot)) {
    const activation = testModePath(path);
    return activation ? { kind: "page", path: activation } : undefined;
  }
  if (path.startsWith("/settings/") || path.startsWith("/changelogs/")) {
    const section = settingsLinkSection(path);
    return section ? { kind: "page", path: `/settings/${section}` } : undefined;
  }
  if (isDirectoryPath(path)) {
    const view = directoryView(path);
    if (view) return { kind: "page", path: directoryPath(view) };
    return;
  }
  if (pageWithParameters.test(path) || discoveryGame(path)) return { kind: "page", path };
  const subpage = shopSubpage(path);
  if (subpage) return { kind: "page", path: subpage };
  if (path.startsWith("/library/")) {
    const action = libraryAction(path.split(/[?#]/, 1)[0]);
    if (action) return { kind: "page", path: `/library/${action.applicationId}/${action.type}` };
  }
  const project = projectRoute(path);
  if (project) return { kind: "page", path: conjurePath(project) };
  const guildPage = serverShopPath(path) ?? guildGameShopPath(path) ?? guildFeature(path)?.path ?? boostLink(path)?.path;
  if (guildPage) return { kind: "page", path: guildPage };
  if (path.startsWith("/guilds/") || path.startsWith("/channels/") && path.includes("/server-monetization-onboarding")) return guildDialog(path);
  if (path.startsWith("/invite/")) {
    const invite = inviteReference(`https://discord.com${path}`);
    return invite && { kind: "invite", ...invite };
  }
  const gift = /^\/gifts\/([a-zA-Z0-9]{1,128})$/.exec(path);
  if (gift) return { kind: "giftCode", code: gift[1] };
  const template = /^\/template\/([a-zA-Z0-9-]{1,128})$/.exec(path);
  if (template) return { kind: "template", code: template[1] };
  const event = /^\/events\/(\d{1,20})\/(\d{1,20})(?:\/([1-9]\d{0,19}))?$/.exec(path);
  if (event) return { kind: "event", guildId: event[1], eventId: event[2], occurrenceId: event[3] };
  const game = gameProfileId(path);
  if (game) return { kind: "page", path: `/games/${game}` };
  const profile = /^\/users\/(\d{1,20})(?:\?([^#]*))?$/.exec(path);
  if (profile && snowflake(profile[1])) {
    const query = profile[2];
    if (query && query.length <= 1000) {
      const tabs = new URLSearchParams(query).getAll("tab");
      if (tabs.length === 1 && tabs[0] === "wishlist") return { kind: "profile", id: profile[1], tab: "wishlist" };
    }
    return { kind: "profile", id: profile[1] };
  }
  const room = /^\/channels\/(\d{1,20})\/(\d{1,20})#(.*)$/.exec(path);
  if (room && snowflake(room[1]) && snowflake(room[2])) {
    return { kind: "channel", guildId: room[1], channelId: room[2], ...(validFrameHash(room[3]) && { frameHash: room[3] }) };
  }
  const panel = communityPage(path);
  if (panel) return panel;
  if (path.includes("/threads/")) return threadLinkPath(path);
  if (path.startsWith("/channels/") && path.includes("?")) return channelTopicLink(path);
  const channel = /^\/channels\/(@me|\d{1,20})(?:\/(\d{1,20})(?:\/(\d{1,20}))?)?$/.exec(path);
  if (channel) {
    const [, guildId, channelId, messageId] = channel;
    return { kind: "channel", guildId: guildId === "@me" ? null : guildId, channelId, messageId };
  }
  if (/^\/(?:message-requests|icymi|guild-discovery|discovery(?:\/(?:servers|games))?|library(?:\/(?:settings|inventory))?|family-center(?:\/(?:my-family|settings))?|settings)$/.test(path) ||
    /^\/feature\/family-center\/my-family\/[1-9]\d{0,19}\/(?:[A-Za-z0-9_.!~*'()-]|%[0-9a-f]{2})+$/i.test(path)) return { kind: "page", path };
}

export function gameProfileLinks(nodes: MarkdownNode[]): string[] | undefined {
  const ids = new Set<string>();
  for (const raw of webEmbedTargets(nodes)) {
    if (!raw.includes("/games/")) continue;
    const target = destination(raw);
    if (target?.kind === "page" && target.path.startsWith("/games/")) ids.add(target.path.slice(7));
    if (ids.size === 10) break;
  }
  return ids.size ? [...ids] : undefined;
}

export function questLinks(nodes: MarkdownNode[]): string[] | undefined {
  const ids = new Set<string>();
  for (const raw of webEmbedTargets(nodes, true)) {
    const url = raw.includes("/quests/") ? contentURL(raw) : null;
    if (!url || url.username || url.password || url.port || url.protocol !== "https:" || !Object.hasOwn(discordAppHosts, url.hostname)) continue;
    const id = /^\/quests\/([1-9]\d{0,19})\/?$/.exec(url.pathname)?.[1];
    if (id) ids.add(id);
    if (ids.size === 10) break;
  }
  return ids.size ? [...ids] : undefined;
}

export function destination(raw: string): Destination | undefined {
  const url = contentURL(raw);
  if (!url || url.username || url.password) return;
  const native = url.protocol === "discord:";
  if (native && (url.port || !url.hostname && !/^discord:\/\/\/[^/]/i.test(raw))) return;
  const pathname = native && url.hostname && url.hostname !== "-" ? `/${url.hostname}${url.pathname}` : url.pathname;
  const path = pathname.replace(/\/$/, "");
  if (native || ((url.protocol === "https:" || url.protocol === "http:") && !url.port)) {
    if (native || Object.hasOwn(discordAppHosts, url.hostname)) {
      if (url.protocol === "https:" && !url.hash && (path === "/oauth2/authorize" || path === "/api/oauth2/authorize")) {
        const request = appInstallLink(url.search) ?? oauthRequest(url.search);
        if (request) return request;
      }
      if (native && path === "/activate") return { kind: "device" };
      if (native && path === "/oauth2/authorize") {
        const request = oauthRequest(url.search);
        return request?.grant.redirect_uri && request.grant.response_type ? request : undefined;
      }
      if (path.startsWith("/invite/")) {
        const invite = inviteReference(raw);
        return invite && { kind: "invite", ...invite };
      }
      const activity = /^\/activities\/(\d+)$/.exec(path);
      if (activity && snowflake(activity[1])) {
        return { kind: "activity", applicationId: activity[1], bookmark: activityBookmark(url.searchParams) };
      }
      if (path === testModeRoot) return appDestination(path + url.search);
      if (changelogPath.test(path)) return appDestination(path);
      if (path.startsWith("/member-verification") || path.startsWith("/feature/") && !path.startsWith("/feature/family-center/my-family/")) {
        return appDestination(path + url.search);
      }
      const guildShop = pathname.startsWith("/game-shop/") || (pathname.startsWith("/channels/") && pathname.includes("/game-shop"));
      if ((guildShop || /^\/(?:library|shop|store)\//.test(pathname)) &&
        (raw.includes("\\") || path.endsWith("/") || /^[a-z]+:\/\/[^/?#]*(\/[^?#]*)?/i.exec(raw)?.[1] !== url.pathname)) return;
      if (path.startsWith("/users/")) return appDestination(path + url.search);
      if (path.startsWith("/guilds/settings/")) return appDestination(path + url.search);
      if (path.startsWith("/channels/") && path.endsWith("/boosts")) return appDestination(pathname + url.search);
      if (url.hash && /^\/channels\/\d+\/\d+$/.test(path) && !raw.includes("\\") && !/[\x00-\x1f\x7f]/.test(raw) &&
        (native || url.protocol === "https:") && /^[a-z]+:\/\/[^/?#]*(\/[^?#]*)?/i.exec(raw)?.[1] === url.pathname) return appDestination(path + url.hash);
      const summary = url.search && path.startsWith("/channels/") && channelTopicLink(path + url.search);
      if (summary) return summary;
      const target = appDestination(isDirectoryPath(pathname) || guildShop ? pathname + url.search : path);
      if (target?.kind === "page" && (pageWithParameters.test(path) || discoveryGame(path + url.search + url.hash))) target.path += url.search + url.hash;
      if (target || native) return target;
    } else if (url.hostname === "discord.new") {
      const target = appDestination(`/template${path}`);
      if (target) return target;
    } else if (/^(?:www\.)?discord\.gg$/.test(url.hostname) && /^\/[\w-]+$/.test(path)) {
      const invite = inviteReference(raw);
      return invite && { kind: "invite", ...invite };
    }
  }
  return { kind: "external", url };
}

const trustKey = (userId: string) => `wailscord-trusted-origins:${userId}`;

export function trustedOrigins(userId: string): string[] {
  const stored = readJSON<unknown>(trustKey(userId), []);
  return Array.isArray(stored) ? stored.filter((origin) => typeof origin === "string") : [];
}

export function setTrusted(userId: string, origin: string, trusted: boolean) {
  const origins = new Set(trustedOrigins(userId));
  if (trusted) origins.add(origin);
  else origins.delete(origin);
  writeJSON(trustKey(userId), [...origins]);
}

export function trustedProtocols(userId: string): string[] {
  const stored = readJSON<unknown>(`wailscord-trusted-protocols:${userId}`, []);
  return Array.isArray(stored) ? stored.filter((protocol) => typeof protocol === "string") : [];
}

export function setTrustedProtocol(userId: string, protocol: string, trusted: boolean) {
  const protocols = new Set(trustedProtocols(userId));
  if (trusted) protocols.add(protocol);
  else protocols.delete(protocol);
  writeJSON(`wailscord-trusted-protocols:${userId}`, [...protocols]);
}

export function openContentLink(href: string) {
  const account = getCurrentUserId();
  if (!account) return;
  const owner = useUserStore.getState().authSession;
  void import("./openContentLink").then(({ openDestination }) => {
    if (getCurrentUserId() === account && useUserStore.getState().authSession === owner) return openDestination(destination(href), account, href);
  }).catch((error: unknown) => console.error("[markdown] opening link failed", error));
}

export function contentLink(raw?: string | null, onClick?: (event: MouseEvent<HTMLAnchorElement>) => void) {
  const url = raw ? contentURL(raw) : null;
  const href = raw && url && !url.username && !url.password && (url.protocol !== "discord:" || destination(raw)) ? url.href : undefined;
  const follow = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button > 1 || event.defaultPrevented || !raw) return;
    event.stopPropagation();
    if (!href) return openContentLink(raw);
    onClick?.(event);
    if (event.defaultPrevented) return;
    event.preventDefault();
    openContentLink(raw);
  };
  return { href, "data-content-link": href ? "" : undefined, rel: "noreferrer noopener", target: "_blank", onClick: follow, onAuxClick: follow };
}
