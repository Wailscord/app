import { discordAppHosts, type InviteReference } from "@/discord/inviteLinks";
import type { ActivityBookmark } from "@/discord/mainActivity";
import type { Channel } from "@/discord/types";
import { parseMessage, type MarkdownNode } from "@/markdown";
import { gameShopLinks } from "@/markdown/gameShopLinks";
import { gameServerShare, type GameServerShare } from "@/markdown/gameServers";
import { messageGiftLinks } from "@/markdown/gifts";
import { shopItemLink, type ShopItemLink } from "@/markdown/shopItems";
import { destination, gameProfileLinks, questLinks, type Destination } from "@/markdown/links";
import { directoryView } from "@/router/appDirectory";
import { can, renderSpoilers, useUserSetting, type ClientMessage } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { restrictedRequest } from "@/stores/requests";
import { restrictRequestMarkup } from "./requestMarkup";
import { isChangelogMessage } from "@/stores/changelog";
import { Permissions } from "@/utils";
import { snowflake } from "@/utils/snowflake";
import { useContext, useMemo } from "react";
import { useSoundmojiRendering } from "@/views/expression/soundmoji";
import { EmojiSourceContext } from "../EmojiSourcePopout";
import { t } from "@/i18n";
import { projectLink, type ProjectLink } from "./conjureLinks";
import { hasFlag, isHistoryMessage, MessageFlags } from "../constants";
import { messageRestriction } from "../restrictions";
import { messageSound, pendingSound } from "./messageSounds";

const codedLink = /\/(?:discovery\/applications|application-directory|activities|events|users|game-servers\/share)\/|discord\.(?:gg|new)\/|discord(?:app)?\.com\/(?:invite|template)\/|\/channels\/\d{1,20}\/(?:shop|\d+)\b|\/oauth2\/authorize\b|\/game-organizations\/invite\/|\/\/(?:www\.)?conjure\.(?:town|city)\/|#itemSkuId=/i;

export interface EventLink { guildId: string; eventId: string; occurrenceId?: string }

export interface OrganizationLink { organization: string }

export type SocialLink = OrganizationLink | ProjectLink | { userId: string } | { guildId: string; channelId: string } | { template: string } | EventLink;

export function socialLinkKey(link: SocialLink) {
  if ("organization" in link) return `organization:${link.organization}`;
  if ("applicationId" in link) return `project:${link.applicationId}/${link.ticket ?? ""}`;
  if ("eventId" in link) return `event:${link.guildId}/${link.eventId}/${link.occurrenceId ?? ""}`;
  return "template" in link ? `template:${link.template}` : "userId" in link ? link.userId : `${link.guildId}/${link.channelId}`;
}

export interface ServerShopLink { guildId: string; productId?: string }

export interface AppMessageLink {
  id: string;
  bookmark?: ActivityBookmark;
  store?: { skuId?: string };
  install?: true;
}

function installTarget(url: URL, raw: string) {
  if (!Object.hasOwn(discordAppHosts, url.hostname) || url.port || url.search.length > 1001 || url.hash ||
    !/^https?:\/\/[^/?#@]+\/oauth2\/authorize\/?\?/i.test(raw) || !/^\/oauth2\/authorize\/?$/.test(url.pathname)) return;
  const params = url.searchParams;
  const ids = params.getAll("client_id"), scopes = params.getAll("scope");
  if (ids.length !== 1 || !snowflake(ids[0]) || scopes.length > 1 ||
    scopes[0]?.split(/[+ ]+/).some((scope) => scope && scope !== "applications.commands")) return;
  for (const key of params.keys()) {
    if (/^(?:client_id|scope)\[|^(?:response_type|redirect_uri|state|code_challenge|code_challenge_method|nonce|prompt)$/.test(key)) return;
  }
  return ids[0];
}

function appLink(target: Destination | undefined, raw: string): AppMessageLink | undefined {
  if (target?.kind === "activity") return { id: target.applicationId, bookmark: target.bookmark };
  if (target?.kind === "install") {
    const { id, target: request } = target;
    if (!request?.params.scopes.includes("bot") && /^https:\/\/[^/?#@]+\/oauth2\/authorize\/?\?/i.test(raw)) return { id, install: true };
    return;
  }
  if (target?.kind === "oauth") {
    const { clientId: id, scopes, grant } = target;
    return scopes.every((scope) => scope === "applications.commands") && !Object.keys(grant).length ? { id, install: true } : undefined;
  }
  if (target?.kind === "external") {
    const id = installTarget(target.url, raw);
    if (id) return { id, install: true };
    return;
  }
  if (target?.kind !== "page") return;
  const view = directoryView(target.path);
  if (view?.type !== "application") return;
  const path = raw.split(/[?#]/, 1)[0];
  if (view.section !== "store") return /\/general\/?$/.test(path) ? undefined : { id: view.applicationId };
  if (/\/store(?:\/\d+)?\/?$/.test(path)) return { id: view.applicationId, store: { skuId: view.skuId } };
}

function serverShop(path: string, raw: string): ServerShopLink | undefined {
  if (!raw.split(/[?#]/, 1)[0].endsWith(path)) return;
  const [, , guildId, page, productId] = path.split("/");
  if (page === "shop") return { guildId, productId };
}

function experimentalLink(raw: string): SocialLink | undefined {
  const project = projectLink(raw);
  if (project) return project;
  const url = raw.includes("/game-organizations/invite/") ? URL.parse(raw) : null;
  if (!url || !Object.hasOwn(discordAppHosts, url.hostname) || url.port) return;
  const organization = /^\/game-organizations\/invite\/([A-Za-z0-9_-]+)\/?$/.exec(url.pathname)?.[1];
  if (organization) return { organization };
}

function socialLink(target: Extract<Destination, { kind: "profile" | "channel" | "template" | "event" }>, raw: string): SocialLink | undefined {
  const path = /^https?:\/\/[^/?#@]+(\/[^?#]*)/i.exec(raw)?.[1];
  if (target.kind === "template") {
    const { code } = target;
    if (path === `/${code}` || path === `/template/${code}` || path === `/template/${code}/`) return { template: code };
    return;
  }
  if (target.kind === "profile") {
    if (!target.tab && (path === `/users/${target.id}` || path === `/users/${target.id}/`)) return { userId: target.id };
    return;
  }
  if (target.kind === "event") {
    const { guildId, eventId, occurrenceId } = target;
    return occurrenceId ? { guildId, eventId, occurrenceId } : { guildId, eventId };
  }
  const { guildId, channelId } = target;
  if (snowflake(guildId) && snowflake(channelId) && path === `/channels/${guildId}/${channelId}`) return { guildId, channelId };
}

function visitMessageLinks(nodes: MarkdownNode[], includeCards: boolean, add: (raw: string, hidden: boolean) => void) {
  let spoiler = false;
  function visit(children: MarkdownNode[], hidden: boolean) {
    for (let i = 0; i < children.length; i++) {
      const node = children[i];
      if (node.type === "link") {
        if (hidden) spoiler = true;
        if (includeCards && !node.suppressEmbed) add(node.target, hidden);
      } else if (node.type === "text" && includeCards) {
        let text = node.content;
        for (let next = children[i + 1]; next?.type === "text"; next = children[i + 1]) {
          text += next.content;
          i++;
        }
        if (!codedLink.test(text)) continue;
        for (const match of text.matchAll(/(?:^|\s)((?:www\.)?discord(?:(?:app)?\.com|\.gg|\.new)\/[^\s"()[\]<>]+)/gi)) {
          add(`https://${match[1].replace(/[.,;:?'*_~|]+$/, "")}`, hidden);
        }
      } else if (node.type === "list") {
        for (const item of node.items) visit(item, hidden);
      } else if ("content" in node && Array.isArray(node.content)) {
        visit(node.content, hidden || node.type === "spoiler");
      }
    }
  }
  visit(nodes, false);
  return spoiler;
}

export function messageLinks(nodes: MarkdownNode[], includeCards: boolean) {
  let ids: Map<string, AppMessageLink> | undefined;
  let invites: Map<string, InviteReference> | undefined;
  let shops: Map<string, ServerShopLink> | undefined;
  let collectibles: Map<string, ShopItemLink> | undefined;
  let social: Map<string, SocialLink> | undefined;
  let gameServers: Map<string, GameServerShare> | undefined;
  let count = 0, spoiler = false;
  function addSocial(link: SocialLink, hidden: boolean) {
    const key = socialLinkKey(link);
    if (!ids?.has(key) && !social?.has(key)) {
      (social ??= new Map()).set(key, link);
      count++;
    }
    if (hidden) spoiler = true;
  }
  function add(raw: string, hidden: boolean) {
    if (count >= 10 || !codedLink.test(raw) || !/^https?:\/\//i.test(raw) || raw.includes("\\")) return;
    const share = raw.includes("/game-servers/share/") && gameServerShare(raw);
    if (share) {
      if (!gameServers?.has(share.code)) {
        (gameServers ??= new Map()).set(share.code, share.server);
        count++;
      }
      if (hidden) spoiler = true;
      return;
    }
    const experimental = experimentalLink(raw);
    if (experimental) return addSocial(experimental, hidden);
    const target = destination(raw);
    if (target?.kind === "invite") {
      const { code, eventId } = target;
      const key = `${code}:${eventId ?? ""}`;
      if (!invites?.has(key)) {
        (invites ??= new Map()).set(key, eventId ? { code, eventId } : { code });
        count++;
      }
      if (hidden) spoiler = true;
      return;
    }
    if (target?.kind === "profile" || target?.kind === "channel" || target?.kind === "template" || target?.kind === "event") {
      const link = socialLink(target, raw);
      if (link) addSocial(link, hidden);
      return;
    }
    if (target?.kind === "page" && target.path.startsWith("/shop") && /^https?:\/\/[^/?#@]+\/shop[?#]/i.test(raw)) {
      const item = shopItemLink(target.path);
      if (!item) return;
      const key = `${item.tab ?? ""}:${item.skuId}`;
      if (!collectibles?.has(key)) {
        (collectibles ??= new Map()).set(key, item);
        count++;
      }
      if (hidden) spoiler = true;
      return;
    }
    if (target?.kind === "page" && target.path.startsWith("/channels/")) {
      const shop = serverShop(target.path, raw);
      if (!shop) return;
      if (!shops?.has(target.path)) {
        (shops ??= new Map()).set(target.path, shop);
        count++;
      }
      if (hidden) spoiler = true;
      return;
    }
    const link = appLink(target, raw);
    if (!link) return;
    const key = link.store?.skuId ? `${link.id}:${link.store.skuId}` : link.id;
    if (!ids?.has(key) && !social?.has(key)) {
      (ids ??= new Map()).set(key, link);
      count++;
    }
    if (hidden) spoiler = true;
  }
  if (visitMessageLinks(nodes, includeCards, add)) spoiler = true;
  return { appLinks: ids && [...ids.values()], inviteLinks: invites && [...invites.values()], serverShopLinks: shops && [...shops.values()],
    socialLinks: social && [...social.values()], collectibleLinks: collectibles && [...collectibles.values()], gameServers, spoiler };
}

export function useMessageMarkup(message: ClientMessage, channel: Channel, skipText = false) {
  const preference = useUserSetting(renderSpoilers);
  const visibility = useAccess(() => restrictedRequest(channel) ? "restricted" :
    preference === "ALWAYS" || (preference === "IF_MODERATOR" && can(Permissions.MANAGE_MESSAGES, channel)));
  const restricted = visibility === "restricted";
  const revealSpoilers = visibility === true;
  const changelog = !restricted && isChangelogMessage(message, channel);
  const content = changelog || (skipText && !message.embeds.length) ? "" : hasFlag(message.flags, MessageFlags.SOURCE_MESSAGE_DELETED) ? t("JOtgSw") : message.content;
  const scope = useContext(EmojiSourceContext);
  const sounds = message.soundboard_sounds;
  const soundScope = useSoundmojiRendering() && scope?.channelId === channel.id && message.channel_id === channel.id &&
    !restricted && !skipText && content.includes("<sound:") && !messageRestriction(message) ? scope : null;
  const pending = soundScope && !isHistoryMessage(message) ? message : undefined;
  const nodes = useMemo(() => {
    if (!content) return [];
    const parsed = parseMessage(content, { allowEmojiLinks: message.webhook_id != null,
      resolveSound: soundScope ? (guildId, id) => pending ? pendingSound(pending, soundScope.account, guildId, id)
        : messageSound(sounds, guildId, id) : undefined });
    return restricted ? restrictRequestMarkup(parsed) : parsed;
  }, [content, message.webhook_id, restricted, sounds, pending, soundScope]);
  const gameIds = useMemo(() => content.includes("/games/") ? gameProfileLinks(nodes) : undefined, [content, nodes]);
  const questIds = useMemo(() => !skipText && content.includes("/quests/") ? questLinks(nodes) : undefined, [content, nodes, skipText]);
  const shopLinks = useMemo(() => !skipText && (content.includes("/shop") || content.includes("/game-shop")) ? gameShopLinks(nodes) : undefined, [content, nodes, skipText]);
  const gifts = useMemo(() => skipText || changelog || restricted ? undefined : messageGiftLinks(message, nodes), [message, nodes, skipText, changelog, restricted]);
  const includeCards = !skipText && !restricted && codedLink.test(content);
  const checkSpoilers = !revealSpoilers && (message.embeds.length > 0 || gameIds != null || shopLinks != null) && content.includes("||");
  const links = useMemo(() => includeCards || checkSpoilers ? messageLinks(nodes, includeCards) : undefined, [nodes, includeCards, checkSpoilers]);
  return { nodes, soundScope, restricted, changelog, revealSpoilers, spoilerEmbeds: !revealSpoilers && !!links?.spoiler, gameIds, questIds, shopLinks,
    gifts: gifts && { codes: gifts.codes, spoiler: !revealSpoilers && gifts.spoiler },
    collectibleLinks: links?.collectibleLinks, gameServers: links?.gameServers,
    appLinks: links?.appLinks, inviteLinks: links?.inviteLinks, serverShopLinks: links?.serverShopLinks, socialLinks: links?.socialLinks };
}
