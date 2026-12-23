import { discordAppHosts } from "@/discord/inviteLinks";
import { safeURL } from "@/utils/externalURL";
import { snowflake } from "@/utils/snowflake";
import { webEmbedTargets, type MarkdownNode } from "./ast";

export type GameShopLink = ({ applicationId: string; guildId?: never } | { guildId: string; applicationId?: never }) & { skuIds: string[] };

export function gameShopSkuIds(query: URLSearchParams, pathSku?: string): string[] {
  if (pathSku != null) return snowflake(pathSku) ? [pathSku] : [];
  const single = query.getAll("skuId");
  if (single.length) return single.length === 1 && snowflake(single[0]) ? single : [];
  const ids: string[] = [];
  for (const list of query.getAll("skuIds")) {
    for (const id of list.split(",")) {
      if (!snowflake(id) || ids.includes(id)) continue;
      ids.push(id);
      if (ids.length === 6) return ids;
    }
  }
  return ids;
}

const guildRoute = /^\/(?:game-shop\/(\d+)(?:\/(\d+)(?:\/([^/?#\\]+))?)?|channels\/(\d+)\/game-shop(?:\/(\d{1,9})(?:\/(\d+)(?:\/([^/?#\\]+))?)?)?)\/?(?:\?([^#]*))?(?:#.*)?$/;

function guildShop(path: string) {
  const match = guildRoute.exec(path);
  if (!match) return;
  const [, directGuild, directSku, directSlug, channelGuild, pageIndex, channelSku, channelSlug, search] = match;
  const guildId = directGuild ?? channelGuild;
  const pathSku = directSku ?? channelSku;
  if (!snowflake(guildId) || (pathSku != null && !snowflake(pathSku)) || /%2f|%5c/i.test(directSlug ?? channelSlug ?? "")) return;
  const query = new URLSearchParams(search);
  if (query.has("applicationId") || query.has("guildId")) return;
  query.delete("skuId");
  return { guildId, pageIndex, skuIds: gameShopSkuIds(query, pathSku), canEmbed: !!directGuild || pageIndex != null };
}

export function guildGameShopPath(path: string): string | undefined {
  const shop = guildShop(path);
  if (!shop) return;
  let target = `/shop?tab=game-shops&guildId=${shop.guildId}`;
  if (shop.pageIndex != null) target += `&pageIndex=${shop.pageIndex}`;
  if (shop.skuIds.length === 1) target += `&skuId=${shop.skuIds[0]}`;
  return target;
}

function gameShopLink(raw: string): GameShopLink | undefined {
  if (!raw.includes("/shop") && !raw.includes("/game-shop")) return;
  const url = safeURL(raw);
  if (!url || url.username || url.password || url.port || !Object.hasOwn(discordAppHosts, url.hostname)) return;
  if (url.pathname === "/shop" || url.pathname === "/shop/") {
    const query = url.searchParams;
    const tabs = query.getAll("tab");
    const apps = query.getAll("applicationId");
    if (tabs.length !== 1 || tabs[0] !== "game-shops" || apps.length !== 1 || !snowflake(apps[0]) || query.has("guildId")) return;
    const skuIds = gameShopSkuIds(query);
    if (skuIds.length) return { applicationId: apps[0], skuIds };
  } else {
    const shop = guildShop(url.pathname + url.search);
    if (shop?.canEmbed && shop.skuIds.length) return { guildId: shop.guildId, skuIds: shop.skuIds };
  }
}

export function gameShopLinks(nodes: MarkdownNode[]): GameShopLink[] | undefined {
  const links = new Map<string, GameShopLink>();
  for (const raw of webEmbedTargets(nodes)) {
    const link = gameShopLink(raw);
    if (!link) continue;
    const key = `${link.applicationId ?? ""}:${link.guildId ?? ""}:${link.skuIds.join(",")}`;
    if (!links.has(key)) links.set(key, link);
    if (links.size === 10) break;
  }
  return links.size ? [...links.values()] : undefined;
}
