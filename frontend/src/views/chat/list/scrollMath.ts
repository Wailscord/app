import { KEPT_MESSAGES, LOADED_LIMIT } from "@/stores/messageList";

export interface ScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

export interface MessageAnchor {
  messageId: string;
  offset: number;
}

export interface ScrollPosition {
  scrollTop: number;
  scrollHeight: number;
  atBottom: boolean;
  anchor: MessageAnchor | null;
}

type Bounds = Pick<DOMRect, "top" | "bottom">;

export function visibleEdgeIndex(children: ArrayLike<{ getBoundingClientRect(): Bounds }>, edge: number, fromBottom = false) {
  let start = 0;
  let end = children.length;
  while (start < end) {
    const middle = (start + end) >>> 1;
    const rect = children[middle].getBoundingClientRect();
    if (fromBottom ? rect.top < edge : rect.bottom <= edge) start = middle + 1;
    else end = middle;
  }
  return fromBottom ? start - 1 : start;
}

export function focusScrollDelta(row: Bounds, viewport: Bounds) {
  const above = row.top - viewport.top;
  const below = row.bottom - viewport.bottom;
  if (above < 0 && below < 0) return Math.max(above, below);
  if (above > 0 && below > 0) return Math.min(above, below);
  return 0;
}

export function isAtBottom(metrics: ScrollMetrics, hasMoreAfter: boolean): boolean {
  return !hasMoreAfter && metrics.scrollHeight - metrics.clientHeight - metrics.scrollTop <= 2;
}

export function anchoredScrollTop(
  position: ScrollPosition,
  metrics: ScrollMetrics,
  anchorOffset: number | null,
): number {
  const maximum = Math.max(0, metrics.scrollHeight - metrics.clientHeight);
  if (position.atBottom) return maximum;
  const top = position.anchor != null && anchorOffset != null
    ? metrics.scrollTop + anchorOffset - position.anchor.offset
    : position.scrollTop + metrics.scrollHeight - position.scrollHeight;
  return Math.max(0, Math.min(maximum, top));
}

export function keptHistory(count: number, near: { start: number; end: number }, held: number[]) {
  if (count <= LOADED_LIMIT) return { start: 0, end: count };
  if (near.start >= count - near.end) return { start: Math.min(near.start, count - KEPT_MESSAGES, ...held), end: count };
  return { start: 0, end: Math.max(near.end, KEPT_MESSAGES, ...held.map((index) => index + 1)) };
}

export function historyLoadDirection(
  metrics: ScrollMetrics,
  options: { hasMoreBefore: boolean; hasMoreAfter: boolean; topPlaceholderHeight: number; bottomPlaceholderHeight: number; hasUnread: boolean },
): "before" | "after" | null {
  const { scrollTop, scrollHeight, clientHeight } = metrics;
  const topThreshold = options.topPlaceholderHeight + (options.hasUnread ? -18 : 500);
  if (options.hasMoreBefore && scrollHeight > clientHeight && scrollTop <= topThreshold) return "before";
  const bottomThreshold = scrollHeight - clientHeight - options.bottomPlaceholderHeight - 500;
  if (options.hasMoreAfter && scrollTop >= bottomThreshold) return "after";
  return null;
}
