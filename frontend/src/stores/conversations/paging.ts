import { compareIds } from "@/utils/snowflake";
import type { ChannelConversation } from "../conversations";

export interface Entry {
  row: ChannelConversation;
  hydrated?: string[];
  loading?: "full" | "preview";
  failed?: "full" | "preview";
  full?: boolean;
  view?: ChannelConversation;
}

export interface Window {
  rows: Entry[];
  selected?: Entry;
  loaded?: boolean;
  oldest?: boolean;
  newest?: number;
  top?: string | null;
}

export interface Page {
  direction: "before" | "after" | "around";
  anchor?: string;
  jump?: boolean;
}

export function viewport(feed: Window, changed: boolean, last?: string | null): Page | undefined {
  const { top, rows, newest } = feed;
  const after = newest == null || Date.now() - newest > 3_600_000;
  if (!changed && (top != null || !after)) return;
  if (!feed.loaded || !rows.length && after) {
    return top == null ? { direction: "before", jump: true } : { direction: "around", anchor: top, jump: true };
  }
  const anchor = top ?? last;
  const final = rows.at(-1)?.row;
  if (!anchor || !final) return;
  const first = rows[0].row;
  if ((top != null || changed) && (compareIds(anchor, first.startId) < 0 || compareIds(anchor, final.endId) > 0)) {
    return { direction: "around", anchor, jump: true };
  }
  if (top == null) return after ? { direction: "after", anchor: final.id } : undefined;
  let above = 0, below = 0;
  for (const { row } of rows) {
    const order = compareIds(row.startId, anchor);
    if (order < 0) above++;
    if (order > 0) below++;
  }
  if (above < 10 && !feed.oldest) {
    return below < 10 && after ? { direction: "around", anchor } : { direction: "before", anchor: first.id };
  }
  if (below < 10 && after) return { direction: "after", anchor: final.id };
}

export function mergePage(feed: Window, page: Page, incoming: Entry[]) {
  const { anchor, direction, jump } = page;
  const merged = new Map<string, Entry>();
  if (jump) {
    feed.oldest = feed.newest = undefined;
    if (feed.selected && feed.rows.includes(feed.selected)) merged.set(feed.selected.row.id, feed.selected);
  } else {
    for (const entry of feed.rows) merged.set(entry.row.id, entry);
  }
  const previous = merged.size;
  for (const entry of incoming) merged.set(entry.row.id, entry);
  if (direction === "before" && !anchor) feed.newest = Date.now();
  else if (merged.size === previous) {
    if (direction === "before") feed.oldest = true;
    if (direction === "after") feed.newest = Date.now();
  }
  const rows = [...merged.values()].sort((a, b) => compareIds(a.row.startId, b.row.startId));
  feed.loaded = true;
  if (rows.length <= 50) {
    feed.rows = rows;
    return;
  }
  let start = 0;
  if (direction === "after") start = rows.length - 50;
  else if (direction === "around") {
    const index = rows.findIndex(({ row }) => compareIds(row.startId, anchor) >= 0);
    start = Math.max(0, Math.min((index < 0 ? rows.length : index) - 25, rows.length - 50));
  }
  if (start > 0) feed.oldest = undefined;
  if (start + 50 < rows.length) feed.newest = undefined;
  feed.rows = rows.slice(start, start + 50);
}
