import { discordAppHosts } from "@/discord/inviteLinks";
import { base64, unbase64 } from "@/utils/mediaBytes";
import { snowflake } from "@/utils/snowflake";
import type { MarkdownNode } from "./ast";

export interface GameServerShare {
  name: string;
  game_id: string;
  provider?: "shockbyte" | null;
  plan_name?: string | null;
  region_name?: string | null;
  sku_id?: string | null;
  ip?: string | null;
  port?: string | null;
}

const share = /^https?:\/\/([a-z0-9.-]+)\/game-servers\/share\/([A-Za-z0-9_-]{1,4000})(?:[?#].*)?$/;
function shareCode(raw: string) {
  const match = share.exec(raw);
  if (match && Object.hasOwn(discordAppHosts, match[1])) return match[2];
}

function label(value: unknown): value is string {
  return typeof value === "string" && value.length <= 256 && !/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u.test(value);
}

function validHost(host: string) {
  if (host.includes(":")) {
    if (!/^\[?[0-9A-Fa-f:.]+\]?$/.test(host)) return false;
    return URL.canParse(`http://${host.startsWith("[") ? host : `[${host}]`}/`);
  }
  if (/^[\d.]+$/.test(host)) {
    const parts = host.split(".");
    return parts.length === 4 && parts.every((part) => /^(?:0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255);
  }
  return host.length <= 253 && host.split(".").every((part) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(part));
}

export function gameServerAddress({ ip, port }: GameServerShare) {
  if (!ip) return;
  if (!port) return ip;
  return `${ip.includes(":") && !ip.startsWith("[") ? `[${ip}]` : ip}:${port}`;
}

export function gameServerShareURL({ name, game_id, sku_id, plan_name, region_name, provider, ip, port }: GameServerShare) {
  const payload = { v: 1, name, game_id, sku_id, plan_name, region_name, provider, ip, port, generated_at: Date.now() };
  const code = base64(new TextEncoder().encode(JSON.stringify(payload))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  return `https://discord.com/game-servers/share/${code}`;
}

export function gameServerShare(raw: string) {
  const code = shareCode(raw);
  if (!code) return;
  let value: unknown;
  try {
    const bytes = unbase64(code.replaceAll("-", "+").replaceAll("_", "/"));
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch { return; }
  const server = publicServerFields(value);
  if (server) return { code, server };
}

export function publicServerFields(value: unknown): GameServerShare | undefined {
  if (!value || typeof value !== "object") return;
  const { name, game_id, provider, plan_name, region_name, sku_id, ip, port } = value as GameServerShare;
  if (!label(name) || !name.trim() || !snowflake(game_id) || provider != null && provider !== "shockbyte" ||
    plan_name != null && !label(plan_name) || region_name != null && !label(region_name) ||
    sku_id != null && sku_id !== "" && !snowflake(sku_id) || ip != null && (!label(ip) || ip !== "" && !validHost(ip)) ||
    port != null && port !== "" && (typeof port !== "string" || !/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535)) return;
  return { name, game_id, provider, plan_name, region_name, sku_id, ip, port };
}

function hasChildren(node: MarkdownNode): node is Extract<MarkdownNode, { content: MarkdownNode[] }> {
  return "content" in node && Array.isArray(node.content);
}

export function withoutGameServerLinks(nodes: MarkdownNode[], links: ReadonlyMap<string, GameServerShare>): MarkdownNode[] {
  const result: MarkdownNode[] = [];
  for (const node of nodes) {
    if (node.type === "link") {
      if (!node.suppressEmbed && links.has(shareCode(node.target) ?? "")) {
        if (node.masked) result.push(...node.content);
        continue;
      }
    } else if (node.type === "list") {
      result.push({ ...node, items: node.items.map((item) => withoutGameServerLinks(item, links)) });
      continue;
    } else if (hasChildren(node)) {
      const content = withoutGameServerLinks(node.content, links);
      if (content.length) result.push({ ...node, content });
      continue;
    }
    result.push(node);
  }
  return result;
}
