import type { ConversationSummary } from "@/stores/summaries";
import { compareIds } from "@/utils/snowflake";
import { visibleEdgeIndex } from "../list/scrollMath";

type Range = Pick<ConversationSummary, "startId" | "endId">;

export function topicIndex(rows: readonly Range[], first?: string, last?: string) {
  if (!first || !last) return rows.length ? 0 : -1;
  return rows.findIndex(({ startId, endId }) => compareIds(first, endId) <= 0 && compareIds(last, startId) >= 0);
}

export function unreadTopic(row: Range, oldestUnreadId: string | null) {
  return oldestUnreadId != null && compareIds(row.endId, oldestUnreadId) > 0;
}

export function visibleTopic(scroller: HTMLElement, channelId: string, rows: readonly Range[]) {
  const items = scroller.querySelector("ol")?.children;
  if (!items?.length || !rows.length) return topicIndex(rows);
  const bounds = scroller.getBoundingClientRect();
  const start = visibleEdgeIndex(items, bounds.top + 32);
  const end = visibleEdgeIndex(items, bounds.bottom, true);
  const prefix = `chat-messages-${channelId}-`;
  const edge = (i: number, step: number) => {
    for (; i >= start && i <= end; i += step) {
      const node = items[i];
      if (node.tagName === "LI" && node.id.startsWith(prefix)) return node.id.slice(prefix.length);
    }
  };
  return topicIndex(rows, edge(start, 1), edge(end, -1));
}
