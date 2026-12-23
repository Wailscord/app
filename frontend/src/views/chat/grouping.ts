import type { Channel } from "@/discord/types";
import type { ClientMessage } from "@/stores";
import { ChannelType } from "@/discord/types";
import { dayDivider } from "@/utils/dates";
import { compareIds } from "@/utils/snowflake";
import { MessageFlags, MessageType, hasFlag, isCommandType, isHistoryMessage, isSystemMessage } from "./constants";
import { collapseReason, messageRestriction, type CollapseReason } from "./restrictions";

export const GROUP_WINDOW_MS = 7 * 60 * 1000;

const DAY_MS = 864e5;

function sameDay(a: Date, b: Date): boolean {
  return Math.abs(a.getTime() - b.getTime()) <= DAY_MS && a.getDate() === b.getDate();
}

export function startsNewGroup(channel: Channel | undefined, start: ClientMessage, next: ClientMessage): boolean {
  if (hasFlag(next.flags, MessageFlags.HAS_THREAD) || isCommandType(next.type)) return true;
  if (next.type > MessageType.DEFAULT) return !isSystemMessage(start.type) || next.type === MessageType.REPLY;
  if (isSystemMessage(start.type)) return true;
  if (start.author.id !== next.author.id) return true;
  if (hasFlag(start.flags, MessageFlags.EPHEMERAL) !== hasFlag(next.flags, MessageFlags.EPHEMERAL)) return true;
  if (next.webhook_id != null && start.author.username !== next.author.username) return true;
  if (channel?.type === ChannelType.PUBLIC_THREAD && hasFlag(channel.flags, 1 << 1) && start.id === channel.id) return true;
  const a = new Date(start.timestamp);
  const b = new Date(next.timestamp);
  if (!sameDay(a, b) || Math.abs(a.getTime() - b.getTime()) >= GROUP_WINDOW_MS) return true;
  const nextSilent = hasFlag(next.flags, MessageFlags.SUPPRESS_NOTIFICATIONS);
  const startSilent = hasFlag(start.flags, MessageFlags.SUPPRESS_NOTIFICATIONS);
  if (nextSilent && !startSilent) return true;
  if (startSilent && !nextSilent && (next.mentions.length > 0 || next.mention_roles.length > 0 || next.mention_everyone)) return true;
  return (next.application_id ?? null) !== (start.application_id ?? null);
}

export interface DividerItem {
  kind: "divider";
  key: string;
  content: string | null;
  unreadId: string | null;
}

export interface MessageItem {
  kind: "message";
  key: string;
  message: ClientMessage;
  groupId: string;
}

export interface RestrictedItem {
  kind: "restricted";
  key: string;
  reason: CollapseReason;
  messages: MessageItem[];
  unread: DividerItem | null;
}

export type StreamItem = DividerItem | MessageItem | RestrictedItem;

export function buildChannelStream(
  messages: readonly ClientMessage[],
  channel: Channel | undefined,
  oldestUnreadId: string | null,
  pinnedId?: string,
): StreamItem[] {
  const out: StreamItem[] = [];
  let day: string | undefined;
  let groupStart: ClientMessage | null = null;
  for (const m of messages) {
    if (m.id === pinnedId) continue;
    const text = dayDivider(m.timestamp);
    if (text !== day) {
      out.push({ kind: "divider", key: `divider-${text}`, content: text, unreadId: null });
      day = text;
    }
    const prev = out.at(-1);
    const reason = messageRestriction(m) ?? collapseReason(m, channel);
    let group: RestrictedItem | undefined;
    if (reason) {
      if (prev?.kind === "restricted" && prev.reason === reason) group = prev;
      else {
        group = { kind: "restricted", key: m.id, reason, messages: [], unread: null };
        out.push(group);
        groupStart = null;
      }
    } else if (prev?.kind !== "message") {
      groupStart = null;
    }
    if (oldestUnreadId != null && isHistoryMessage(m) && compareIds(m.id, oldestUnreadId) >= 0) {
      if (prev?.kind === "divider" && m.id === oldestUnreadId) prev.unreadId = m.id;
      else {
        const divider: DividerItem = { kind: "divider", key: `unread-${m.id}`, content: null, unreadId: m.id };
        if (group) group.unread = divider;
        else out.push(divider);
      }
      oldestUnreadId = null;
    }
    if (!groupStart || groupStart.id === groupStart.channel_id || startsNewGroup(channel, groupStart, m)) groupStart = m;
    const row: MessageItem = { kind: "message", key: m.id, message: m, groupId: groupStart.id };
    if (group) group.messages.push(row);
    else out.push(row);
  }
  return out;
}

export function indexOfMessage(items: readonly StreamItem[], messageId: string): number {
  return items.findIndex((item) => item.kind === "restricted"
    ? item.messages.some((row) => row.key === messageId)
    : item.kind === "message" && item.key === messageId);
}

export function countUnread(messages: readonly ClientMessage[], oldestUnreadId: string | null): number {
  if (oldestUnreadId == null) return 0;
  let count = 0;
  for (let i = messages.length - 1; i >= 0 && compareIds(messages[i].id, oldestUnreadId) >= 0; i--) {
    if (isHistoryMessage(messages[i])) count++;
  }
  return count;
}
