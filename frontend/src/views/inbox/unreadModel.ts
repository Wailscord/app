import type { Message } from "@/discord/types";
import type { ChannelMessages } from "@/stores/messageList";
import { compareIds, timestampFromId } from "@/utils/snowflake";
import { isHistoryMessage } from "@/views/chat/constants";

export const previewLimit = 25;
const day = 86_400_000;

export interface UnreadRange {
  id: string;
  guildId?: string;
  after: string;
  first: string | null;
  through: string;
}

export function unreadPriority(through: string, now: number, all: boolean, none: boolean) {
  const age = now - timestampFromId(through);
  if (age > 10 * day) return 8;
  if (age > 2 * day) return 6;
  return all ? 4 : none ? 7 : 5;
}

export function inRange(range: UnreadRange, id: string) {
  return compareIds(id, range.after) > 0 && compareIds(id, range.through) <= 0;
}

function previewable(range: UnreadRange, message: Message) {
  return message.channel_id === range.id && (message.guild_id == null || message.guild_id === range.guildId) && isHistoryMessage(message);
}

export function previewMessages(range: UnreadRange, messages: readonly Message[]): Message[] {
  const rows = messages.filter((m) => previewable(range, m) && inRange(range, m.id));
  rows.sort((a, b) => compareIds(a.id, b.id));
  if (rows.length > previewLimit) rows.length = previewLimit;
  return rows;
}

export function cachedPreview(range: UnreadRange, cache: ChannelMessages | undefined) {
  if (!cache?.ready || cache.liveOnly || cache.cached) return;
  let startKnown = !cache.hasMoreBefore;
  const rows: Message[] = [];
  for (const message of cache.messages) {
    if (!previewable(range, message)) continue;
    if (compareIds(message.id, range.after) <= 0) {
      startKnown = true;
      continue;
    }
    if (!startKnown && !rows.length && message.id !== range.first) return;
    if (compareIds(message.id, range.through) > 0) break;
    rows.push(message);
    if (rows.length === previewLimit || message.id === range.through) return rows;
  }
}

type GuildSettings = Record<string, { channels?: Record<string, { collapsedInInbox?: boolean }> }>;

type CollapseTarget = Pick<UnreadRange, "id" | "guildId"> & { kind?: "events" | "channel" };

export function inboxSettingId(entry: CollapseTarget) {
  return entry.kind === "events" ? "1539033557786173450" : entry.id;
}

export function collapsePatch(current: unknown, range: CollapseTarget, collapsedInInbox: boolean) {
  const all = current as GuildSettings | undefined;
  const guildId = range.guildId ?? "0";
  const guild = all?.[guildId];
  const channels = guild?.channels;
  const id = inboxSettingId(range);
  const channel = { ...channels?.[id], collapsedInInbox };
  return { guilds: { guilds: { ...all, [guildId]: { ...guild, channels: { ...channels, [id]: channel } } } } };
}
