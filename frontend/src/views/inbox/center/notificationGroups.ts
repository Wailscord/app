import { timestampFromId } from "@/utils/snowflake";
import type { NotificationItem } from "./notificationFeed";

export const categories = ["unread", "today", "yesterday", "older"] as const;
export type Category = typeof categories[number];

interface Group {
  item: NotificationItem;
  count: number;
  selected: boolean;
}

export function groupNotifications(
  items: NotificationItem[], mentionsOnly: boolean, selectedId: string | undefined,
  channelGuild: (channelId: string) => string | undefined | null, now: number,
) {
  const midnight = new Date(now);
  const today = midnight.setHours(0, 0, 0, 0);
  const yesterday = midnight.setDate(midnight.getDate() - 1);
  const sections: Record<Category, Group[]> = { unread: [], today: [], yesterday: [], older: [] };
  const channels = new Map<string, Group>();
  for (let i = items.length - 1; i >= 0; i--) {
    let item = items[i];
    const { id } = item.message;
    let unread = item.unread;
    while (i > 0 && items[i - 1].message.id === id) {
      const other = items[--i];
      unread ||= other.unread;
      if (other.kind === "mention") item = other;
    }
    if (mentionsOnly && item.kind !== "mention") continue;
    if (item.unread !== unread) item = { ...item, unread };
    const time = unread ? 0 : timestampFromId(id);
    const category = unread ? "unread" : time >= today ? "today" : time >= yesterday ? "yesterday" : "older";
    const { channel_id, guild_id } = item.message;
    const separate = item.kind === "mention" && (guild_id ?? channelGuild(channel_id)) != null;
    const key = separate ? undefined : `${category}:${channel_id}`;
    const existing = key && channels.get(key);
    if (existing) {
      existing.count++;
      existing.selected ||= id === selectedId;
    } else {
      const group = { item, count: 1, selected: id === selectedId };
      sections[category].push(group);
      if (key) channels.set(key, group);
    }
  }
  return sections;
}
