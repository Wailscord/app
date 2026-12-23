import { useLayoutEffect } from "react";
import { RelationshipType, type Message } from "@/discord/types";
import { snowflake } from "@/utils/snowflake";
import { MessageFlags } from "@/views/chat/constants";
import { DiscordAPIError } from "./actions/messages";
import { privatePanelSession } from "./actions/privatePanelSession";
import { getChannel, useChannelStore } from "./channel";
import { cleanMessage } from "./conversations/records";
import { defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { isBlockedOrIgnored, useRelationshipStore } from "./relationship";
import { canCite, canSmartSearch, smartChannel, watchSmartAccess, type SmartQuery } from "./smartSearch";

export type SearchAnswer = { status: "loading" | "empty" | "unqualified" | "error" } |
  { status: "ready"; text: string; messages: Message[]; conversationIds: ReadonlyMap<string, string> };

interface Citation {
  source_type: string;
  source_id: string;
  guild_id: string;
  channel_id: string;
  message_id: string;
  message: Message;
}
interface Response { search_status: string; answer_text: string; message_citations: Citation[] }
interface Pending {
  timer: ReturnType<typeof setTimeout>;
  changed: Set<string>;
  channels?: Set<string>;
  hidden: Set<string>;
  relationshipVersion: number;
}
interface Entry {
  query: SmartQuery;
  answer: SearchAnswer;
  pending?: Pending;
  users?: Set<string>;
}

const empty: SearchAnswer = { status: "empty" }, failed: SearchAnswer = { status: "error" };
const useCache = defineStore(() => ({ v: 0, guilds: new Map<string, Map<string, Entry>>() }));
const state = useCache.getState;
let session = 0;

function lookup(query: SmartQuery) {
  const entry = state().guilds.get(query.guildId)?.get(query.key);
  const cached = entry?.query;
  if (cached && (cached === query || cached.text === query.text && cached.channelIds.length === query.channelIds.length &&
    cached.channelIds.every((id, i) => query.channelIds[i] === id))) return entry;
}

function stop(entry: Entry) {
  if (!entry.pending) return;
  clearTimeout(entry.pending.timer);
  entry.pending = undefined;
}

function rememberRestrictions(pending: Pending) {
  const { v, relationships, ignored } = useRelationshipStore.getState();
  if (pending.relationshipVersion === v) return;
  pending.relationshipVersion = v;
  for (const id of ignored) pending.hidden.add(id);
  for (const [id, r] of relationships) if (r.type === RelationshipType.BLOCKED) pending.hidden.add(id);
}

function allowed({ query, answer, pending, users }: Entry) {
  if (!canSmartSearch(query)) return false;
  if (pending) {
    rememberRestrictions(pending);
    if (pending.channels) {
      for (const id of pending.channels) if (!smartChannel(query.guildId, id)) pending.channels.delete(id);
    }
  }
  if (users) for (const id of users) if (isBlockedOrIgnored(id)) return false;
  return answer.status !== "ready" || answer.messages.every((message) => canCite(query, message));
}

watchSmartAccess((reset) => {
  if (reset) session++;
  const { guilds } = state();
  let dropped = false;
  for (const [guildId, entries] of guilds) {
    for (const [key, entry] of entries) {
      if (!reset && allowed(entry)) continue;
      stop(entry);
      entries.delete(key);
      dropped = true;
    }
    if (!entries.size) guilds.delete(guildId);
  }
  if (dropped) touch(useCache);
});

function changed(channelId: string, ids: string[]) {
  const guildId = getChannel(channelId)?.guild_id;
  if (!guildId) return;
  const entries = state().guilds.get(guildId);
  if (!entries) return;
  for (const [key, { pending, query, answer }] of entries) {
    if (pending) {
      if (pending.channels ? pending.channels.has(channelId) : query.channelIds.includes(channelId)) {
        for (const id of ids) pending.changed.add(id);
      }
    } else if (answer.status === "ready" && answer.messages.some((m) => m.channel_id === channelId &&
      (ids.includes(m.id) || m.message_reference?.message_id && ids.includes(m.message_reference.message_id)))) {
      entries.delete(key);
      touch(useCache);
    }
  }
  if (!entries.size) state().guilds.delete(guildId);
}

on<{ channel_id: string; id: string }>(["MESSAGE_UPDATE", "MESSAGE_DELETE"], (d) => changed(d.channel_id, [d.id]));
on<{ channel_id: string; ids: string[] }>("MESSAGE_DELETE_BULK", (d) => changed(d.channel_id, d.ids));

function decode(entry: Entry, pending: Pending, body: Response): SearchAnswer {
  if (body?.search_status === "not_qualified") return { status: "unqualified" };
  if (body?.search_status === "no_results") return empty;
  if (body?.search_status !== "success" || !Array.isArray(body.message_citations)) return failed;
  if (!body.message_citations.length) return empty;
  if (typeof body.answer_text !== "string") return failed;
  const { query } = entry;
  const cache = { guildId: query.guildId, channelId: "", deleted: pending.changed, messages: new Map<string, Message>() };
  const conversationIds = new Map<string, string>(), users = new Set<string>();

  function source(raw: Message) {
    const message = cleanMessage(cache, raw);
    if (!message || !canCite(query, message) || message.type < 0 || !message.author.username.trim()) return;
    const { edited_timestamp: edited, flags } = message;
    if (edited != null && (typeof edited !== "string" || !Number.isFinite(Date.parse(edited)))) return;
    if (flags != null && (!Number.isSafeInteger(flags) || flags < 0 || flags & (MessageFlags.HAS_SNAPSHOT | MessageFlags.LOADING))) return;
    if (raw.message_snapshots != null && (!Array.isArray(raw.message_snapshots) || raw.message_snapshots.length) ||
      raw.message_reference != null && (!message.message_reference || raw.message_reference.forward_only != null) ||
      message.message_reference?.message_id && pending.changed.has(message.message_reference.message_id)) return;
    const board = message.guild_space_data?.leaderboard;
    for (const id of [message.author.id, message.interaction_metadata?.user?.id, message.interaction?.user.id, board?.user_id, board?.secondary_user_id]) {
      if (id == null) continue;
      if (!snowflake(id) || pending.hidden.has(id)) return;
      users.add(id);
    }
    return message;
  }

  for (const row of body.message_citations) {
    if (row?.guild_id !== query.guildId || !snowflake(row.channel_id) || pending.channels && !pending.channels.has(row.channel_id) ||
      !snowflake(row.message_id) || row.message?.id !== row.message_id || typeof row.source_id !== "string") return empty;
    if (row.source_type === "conversation") {
      const id = /\/(\d+)$/.exec(row.source_id)?.[1] ?? row.source_id;
      if (!snowflake(id)) return empty;
      conversationIds.set(row.message_id, id);
    } else if (row.source_type !== "message" || row.source_id !== row.message_id) return empty;
    cache.channelId = row.channel_id;
    const message = source(row.message);
    if (!message) return empty;
    const reply = row.message.referenced_message;
    if (reply != null && (reply.id !== message.message_reference?.message_id || reply.referenced_message != null || !source(reply))) return empty;
    const previous = cache.messages.get(message.id);
    if (previous && (previous.channel_id !== message.channel_id || previous.author.id !== message.author.id || previous.content !== message.content)) return empty;
    cache.messages.set(message.id, message);
  }
  entry.users = users;
  return { status: "ready", text: body.answer_text, messages: [...cache.messages.values()], conversationIds };
}

function finish(entry: Entry, answer: SearchAnswer) {
  stop(entry);
  entry.answer = answer;
  touch(useCache);
}

async function load(entry: Entry) {
  const { query } = entry;
  const current = () => !!entry.pending && canSmartSearch(query);
  let body: Response;
  try {
    body = await privatePanelSession(current).request<Response>("POST", `/guilds/${query.guildId}/intelligence/search`,
      { query_text: query.text, channel_ids: query.channelIds });
  } catch (error) {
    if (current()) finish(entry, error instanceof DiscordAPIError && error.status === 404 ? empty : failed);
    return;
  }
  if (entry.pending && canSmartSearch(query)) finish(entry, decode(entry, entry.pending, body));
}

function submit(query: SmartQuery) {
  if (!query.text.trim() || !canSmartSearch(query)) return;
  const { guilds } = state();
  const entries = guilds.get(query.guildId) ?? new Map<string, Entry>();
  guilds.delete(query.guildId);
  guilds.set(query.guildId, entries);
  if (guilds.size > 10) {
    for (const [id, oldest] of guilds) {
      for (const entry of oldest.values()) stop(entry);
      guilds.delete(id);
      break;
    }
  }
  const hit = lookup(query);
  const previous = entries.get(query.key);
  entries.delete(query.key);
  if (hit && hit.answer.status !== "error") {
    entries.set(query.key, hit);
    return;
  }
  if (previous) stop(previous);
  if (entries.size === 5) {
    for (const [key, oldest] of entries) {
      stop(oldest);
      entries.delete(key);
      break;
    }
  }
  const entry: Entry = { query, answer: { status: "loading" } };
  const pending: Pending = { changed: new Set(), hidden: new Set(), relationshipVersion: -1,
    timer: setTimeout(() => finish(entry, failed), 30_000) };
  rememberRestrictions(pending);
  if (!query.channelIds.length) {
    pending.channels = new Set();
    for (const channel of useChannelStore.getState().channels.values()) {
      if (channel.guild_id === query.guildId && smartChannel(query.guildId, channel.id)) pending.channels.add(channel.id);
    }
  }
  entry.pending = pending;
  entries.set(query.key, entry);
  touch(useCache);
  void load(entry);
}

export function useSearchAnswer(query: SmartQuery | undefined): SearchAnswer | undefined {
  const epoch = session;
  const answer = useCache(() => query && lookup(query)?.answer);
  useLayoutEffect(() => {
    if (query && epoch === session) submit(query);
  }, [query]);
  return answer;
}
