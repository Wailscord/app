import type { Message } from "@/discord/types";
import { compareIds, snowflake } from "@/utils/snowflake";
import { isHistoryMessage } from "@/views/chat/constants";
import { messageRestriction } from "@/views/chat/restrictions";
import type { ChannelConversation } from "../conversations";
import type { Patch } from "../pageEdits";
import { isBlockedOrIgnored } from "../relationship";

interface Source { channelId: string; guildId: string }

export function matchesSource(source: Source, body: { channel_id?: unknown; guild_id?: unknown }) {
  return (body.channel_id == null || body.channel_id === source.channelId) &&
    (body.guild_id == null || body.guild_id === source.guildId);
}

function summary(entries: unknown) {
  if (!Array.isArray(entries)) return;
  const json = entries.find((item) => item?.summary_type === "TOPIC_EXTRACTION_SUMMARY")?.content_json;
  if (typeof json !== "string") return;
  let value;
  try { value = JSON.parse(json); } catch { return; }
  if (typeof value?.title !== "string" || !value.title.trim() || typeof value.brief_summary !== "string") return;
  const [first] = value.title as string;
  const keyPoints: string[] = [];
  if (Array.isArray(value.key_points)) {
    for (const point of value.key_points) if (typeof point?.text === "string") keyPoints.push(point.text);
  }
  return { title: first.toUpperCase() + value.title.slice(first.length), briefSummary: value.brief_summary, keyPoints };
}

export function conversation(source: Source, raw: unknown): ChannelConversation | undefined {
  if (!raw || typeof raw !== "object") return;
  const { id, channel_id, guild_id, message_ids, user_ids, start_message_id: startId, end_message_id: endId,
    message_count: count, summary_map } = raw as Record<string, unknown>;
  if (!snowflake(id) || channel_id !== source.channelId || guild_id !== source.guildId || !snowflake(startId) || !snowflake(endId) ||
    compareIds(startId, endId) > 0 || typeof count !== "number" || !Number.isSafeInteger(count) || count < 1 ||
    !Array.isArray(message_ids) || !message_ids.length || !message_ids.every((mid) =>
      snowflake(mid) && compareIds(startId, mid) <= 0 && compareIds(mid, endId) <= 0) ||
    !Array.isArray(user_ids) || !user_ids.every(snowflake)) return;
  const text = summary((summary_map as { entries?: unknown } | null)?.entries);
  if (!text) return;
  return { id, channelId: source.channelId, guildId: source.guildId, ...text, startId, endId,
    messageIds: [...new Set<string>(message_ids)], userIds: [...new Set<string>(user_ids)], count };
}

export type Change = Patch | ((message: Message) => Message);
export type Changes = Map<string, Change[]>;

export interface MessageCache extends Source {
  messages: Map<string, Message>;
  deleted: Set<string>;
}

export function cleanMessage(cache: MessageCache, message: Message): Message | undefined {
  if (!snowflake(message?.id) || cache.deleted.has(message.id) || message.channel_id !== cache.channelId ||
    !matchesSource(cache, message) || !snowflake(message.author?.id) || typeof message.author.username !== "string" ||
    typeof message.content !== "string" || typeof message.timestamp !== "string" || !Number.isFinite(Date.parse(message.timestamp)) ||
    !Number.isInteger(message.type) || !isHistoryMessage(message) || message.optimistic ||
    !Array.isArray(message.mentions) || !Array.isArray(message.mention_roles) || !Array.isArray(message.attachments) ||
    !Array.isArray(message.embeds) || message.reactions != null && !Array.isArray(message.reactions) ||
    message.interaction != null && !message.interaction.user) return;
  const ref = message.message_reference;
  const local = ref && (ref.type == null || ref.type === 0) && matchesSource(cache, ref) &&
    snowflake(ref.message_id) && ref.message_id !== message.id;
  if (!ref && message.referenced_message === undefined && message.message_snapshots === undefined) return message;
  return { ...message, message_snapshots: undefined, referenced_message: undefined,
    message_reference: local ? { type: 0, message_id: ref.message_id, channel_id: cache.channelId, guild_id: cache.guildId } : undefined };
}

export function changedMessage(message: Message, change: Change): Message {
  return typeof change === "function" ? change(message) : { ...message, ...change };
}

export function hydrateMessages(cache: MessageCache, row: ChannelConversation, messages: Message[], references: Message[] | undefined,
  full: boolean, changes: Changes) {
  const members = new Set(row.messageIds);
  const ids: string[] = [];
  const targets = new Set<string>();
  const updated = new Set<string>();
  function insert(raw: Message, replace: boolean) {
    let message = cleanMessage(cache, raw);
    if (!message) return;
    if (!replace && cache.messages.has(message.id)) return cache.messages.get(message.id);
    const pending = changes.get(message.id);
    if (pending) {
      for (const edit of pending) message = changedMessage(message, edit);
      message = cleanMessage(cache, message);
      if (!message) return;
    }
    cache.messages.set(message.id, message);
    updated.add(message.id);
    return message;
  }
  for (const raw of messages) {
    if (!members.has(raw?.id)) continue;
    const message = insert(raw, full);
    if (!message) continue;
    members.delete(message.id);
    ids.push(message.id);
    const target = message.message_reference?.message_id;
    if (target) {
      targets.add(target);
      if (raw.referenced_message?.id === target) insert(raw.referenced_message, false);
    }
    if (!full && ids.length === 4) break;
  }
  if (references) for (const ref of references) if (targets.has(ref?.id)) insert(ref, false);
  return { ids, updated };
}

function visible(message: Message | undefined): message is Message {
  return !!message && !isBlockedOrIgnored(message.author.id) && !messageRestriction(message);
}

export function visibleMessages(cache: MessageCache, ids: readonly string[]) {
  const rows: Message[] = [];
  for (const id of ids) {
    const message = cache.messages.get(id);
    if (!visible(message)) continue;
    const target = message.message_reference?.message_id;
    if (!target) rows.push(message);
    else {
      const reply = cache.messages.get(target);
      rows.push({ ...message, referenced_message: visible(reply) ? reply : null });
    }
  }
  return rows;
}
