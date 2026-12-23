import type { Message } from "@/discord/types";
import type { ChannelConversation } from "@/stores/conversations";
import { compareIds } from "@/utils/snowflake";
import { isHistoryMessage } from "../constants";
import { messageRestriction } from "../restrictions";

const colors = ["#ed42451f", "#e67e221f", "#fee75c1f", "#57f2871f", "#3498db1f", "#5865f21f", "#9b59b61f"];

export function highlightColors(rows: readonly ChannelConversation[]) {
  const result = new Map<string, string>();
  for (const [index, row] of rows.entries()) {
    const color = colors[index % colors.length];
    for (const id of row.messageIds) if (!result.has(id)) result.set(id, color);
  }
  return result;
}

export function focusMessages(row: ChannelConversation, history: readonly Message[]): Message[] {
  const ids = new Set(row.messageIds);
  const byId = new Map<string, Message>();
  function include(message: Message) {
    if (message.channel_id !== row.channelId || message.guild_id != null && message.guild_id !== row.guildId || !ids.has(message.id)) return;
    if (!isHistoryMessage(message) || messageRestriction(message)) {
      byId.delete(message.id);
      return;
    }
    const target = message.message_reference?.message_id;
    const reply = target && message.referenced_message === undefined && byId.get(message.id)?.referenced_message;
    byId.set(message.id, reply && reply.id === target && reply.channel_id === row.channelId
      ? { ...message, referenced_message: reply } : message);
  }
  if (row.full) row.messages?.forEach(include);
  history.forEach(include);
  return [...byId.values()].sort((a, b) => compareIds(a.id, b.id));
}
