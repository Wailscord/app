import { ChannelType, type Message } from "@/discord/types";
import { isThread } from "@/stores/channel";
import { hasPermission, Permissions } from "@/utils/permissions";
import { channelPermissions } from "../permissions";
import { compareIds } from "@/utils/snowflake";
import { messageStickers } from "@/utils/stickers";
import { messageText } from "@/views/chat/constants";
import { ME } from "../fixtures/users";
import type { MockState } from "../state";
import { type Req, type Route, isRecord, ok, q1 } from "./core";

interface SearchFilter {
  content?: string;
  author_id?: string[];
  author_type?: string[];
  attachment_extension?: string[];
  attachment_filename?: string[];
  link_hostname?: string[];
  mentions?: string[];
  channel_id?: string[];
  has?: string[];
  pinned?: boolean;
  include_nsfw?: boolean;
  min_id?: string;
  max_id?: string;
  sort_by?: string;
  sort_order?: string;
  offset?: number;
  limit?: number;
}

function has(m: Message, type: string, text: string) {
  switch (type) {
    case "link": return /https?:\/\//i.test(text);
    case "file": return m.attachments.length > 0;
    case "image": return m.attachments.some((a) => a.content_type?.startsWith("image/")) || m.embeds.some((e) => e.type === "image" || e.image != null);
    case "video": return m.attachments.some((a) => a.content_type?.startsWith("video/")) || m.embeds.some((e) => e.type === "video" || e.type === "gifv" || e.video != null);
    case "sound": return m.attachments.some((a) => a.content_type?.startsWith("audio/"));
    case "embed": return m.embeds.length > 0;
    case "sticker": return !!messageStickers(m)?.length;
    case "poll": return m.poll != null;
    case "snapshot": return !!m.message_snapshots?.length;
    default: return false;
  }
}

function matchesHost(text: string, host: string) {
  for (const [link] of text.matchAll(/https?:\/\/[^\s<>]+/gi)) {
    if (!URL.canParse(link)) continue;
    const name = new URL(link).hostname;
    if (name === host || name.endsWith(`.${host}`)) return true;
  }
  return false;
}

type Condition = (m: Message, value: string, text: string) => boolean;

function conditions(f: SearchFilter) {
  const tests: ((m: Message, text: string) => boolean)[] = [];
  function any(values: string[] | undefined, match: Condition) {
    if (!values?.length) return;
    const include: string[] = [], exclude: string[] = [];
    for (const v of values) {
      if (v.startsWith("-")) exclude.push(v.slice(1).toLowerCase());
      else include.push(v.toLowerCase());
    }
    tests.push((m, text) => (!include.length || include.some((v) => match(m, v, text))) && !exclude.some((v) => match(m, v, text)));
  }
  any(f.has, has);
  any(f.author_type, (m, type) => type === (m.webhook_id != null ? "webhook" : m.author.bot ? "bot" : "user"));
  any(f.attachment_extension, (m, ext) => m.attachments.some((a) => a.filename.toLowerCase().endsWith(`.${ext.replace(/^\./, "")}`)));
  any(f.attachment_filename, (m, filename) => m.attachments.some((a) => a.filename.toLowerCase().includes(filename)));
  any(f.link_hostname, (_, host, text) => matchesHost(text, host));
  return tests;
}

function matcher(f: SearchFilter) {
  const tests = conditions(f);
  const content = f.content?.trim().toLowerCase().replaceAll(/\s+/g, " ");
  const needsText = content || f.link_hostname?.length || f.has?.some((v) => v === "link" || v === "-link");
  const min = f.min_id == null ? null : BigInt(f.min_id);
  const max = f.max_id == null ? null : BigInt(f.max_id);
  return (m: Message) => {
    if (f.author_id?.length && !f.author_id.includes(m.author.id)) return -1;
    if (f.mentions?.length && !m.mentions.some((u) => f.mentions?.includes(u.id))) return -1;
    if (f.pinned != null && m.pinned !== f.pinned) return -1;
    if (min != null && BigInt(m.id) < min || max != null && BigInt(m.id) >= max) return -1;
    const text = needsText ? messageText(m, "summary") : "";
    for (const test of tests) if (!test(m, text)) return -1;
    if (!content) return 0;
    const body = text.toLowerCase().replaceAll(/\s+/g, " ");
    if (!body.includes(content)) return -1;
    return body === content ? 2 : body.startsWith(content) ? 1 : 0;
  };
}

function search(s: MockState, scope: string, id: string, f: SearchFilter) {
  const hits: Message[] = [];
  const score = matcher(f);
  const permissions = scope === "guilds" ? channelPermissions(s) : undefined;
  const relevance = f.sort_by === "relevance" && f.content ? new Map<Message, number>() : null;
  for (const [channelId, messages] of s.messages) {
    if (f.channel_id?.length && !f.channel_id.includes(channelId)) continue;
    const guild = s.guildOf.get(channelId);
    if (scope === "guilds" && guild?.id !== id) continue;
    if (scope === "channels" && channelId !== id) continue;
    const channel = s.channels.get(channelId);
    if (scope === "users" && channel?.type !== ChannelType.DM && channel?.type !== ChannelType.GROUP_DM) continue;
    if (f.include_nsfw !== true && channel?.nsfw === true) continue;
    if (permissions) {
      if (!channel) continue;
      const thread = isThread(channel) ? channel : undefined;
      const parent = thread ? s.channels.get(thread.parent_id ?? "") : channel;
      if (!parent || !hasPermission(permissions(parent, thread), Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY)) continue;
      if ((parent.nsfw || channel.nsfw) && (!ME.nsfw_allowed || !f.include_nsfw)) continue;
    }
    for (const m of messages) {
      const rank = score(m);
      if (rank < 0) continue;
      relevance?.set(m, rank);
      hits.push(m);
    }
  }
  const direction = f.sort_order === "asc" ? 1 : -1;
  hits.sort((a, b) => {
    if (relevance) {
      const diff = Number(relevance.get(a)) - Number(relevance.get(b));
      if (diff !== 0) return direction * diff;
    }
    return direction * compareIds(a.id, b.id);
  });
  const offset = Math.max(0, f.offset ?? 0);
  return { total_results: hits.length, messages: hits.slice(offset, offset + (f.limit ?? 25)).map((m) => [{ ...m, hit: true }]), doing_deep_historical_index: false, analytics_id: "mock-search", attachments: [] };
}

function fromQuery(r: Req): SearchFilter {
  return {
    content: q1(r, "content"), author_id: r.query.author_id, mentions: r.query.mentions, has: r.query.has,
    author_type: r.query.author_type, link_hostname: r.query.link_hostname,
    attachment_extension: r.query.attachment_extension, attachment_filename: r.query.attachment_filename,
    min_id: q1(r, "min_id"), max_id: q1(r, "max_id"), channel_id: r.query.channel_id,
    pinned: q1(r, "pinned") != null ? q1(r, "pinned") === "true" : undefined,
    sort_order: q1(r, "sort_order"), sort_by: q1(r, "sort_by"), include_nsfw: q1(r, "include_nsfw") === "true",
    offset: Number(q1(r, "offset") ?? 0), limit: Number(q1(r, "limit") ?? 25),
  };
}

function searchTabs(r: Req, s: MockState) {
  const tabs = isRecord(r.body.tabs) ? r.body.tabs : { messages: r.body };
  const out: Record<string, unknown> = {};
  for (const [key, spec] of Object.entries(tabs)) {
    const filter = spec as SearchFilter;
    const result = search(s, r.params[0], r.params[1], { ...filter, include_nsfw: r.body.include_nsfw === true, channel_id: r.body.channel_ids as string[] | undefined });
    out[key] = { ...result, results: result.messages, total_results: result.total_results };
  }
  return ok({ tabs: out, search_session_id: r.body.search_session_id ?? "mock-search-session", search_query_id: r.body.search_query_id ?? "mock-search-query" });
}

export const searchRoutes: Route[] = [
  { method: "GET", pattern: /^\/(guilds|channels)\/(\d+)\/messages\/search$/, handler: (r, s) => ok(search(s, r.params[0], r.params[1], fromQuery(r))) },
  { method: "POST", pattern: /^\/(guilds|channels|users)\/(\d+|@me)\/messages\/search\/tabs$/, handler: searchTabs },
  { method: "GET", pattern: /^\/users\/@me\/affinities\/v2\/users$/, handler: (_, s) => ok({ user_affinities: s.relationships.map((peer, i) =>
    ({ other_user_id: peer.user_id, vc_probability: 1 / (i + 2), communication_probability: 1 / (i + 1) })) }) },
  { method: "GET", pattern: /^\/users\/@me\/affinities\/users$/, handler: () => ok({ user_affinities: [{ user_id: ME.id, affinity: 1 }] }) },
];
