import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { setAtBottom } from "@/stores";
import { on } from "@/stores/dispatcher";
import { useRoute } from "@/router";
import { useChannelTabs } from "@/router/channelTabs";
import type { ChannelMessages } from "@/stores";
import { indexOfMessage, type StreamItem } from "../grouping";
import { anchoredScrollTop, isAtBottom, visibleEdgeIndex, type MessageAnchor, type ScrollPosition } from "./scrollMath";

const positions = new Map<string, ScrollPosition>();
on("LOGOUT", () => positions.clear());
useChannelTabs.subscribe((next, prev) => {
  if (next.tabs.length >= prev.tabs.length) return;
  for (const key of positions.keys()) {
    if (key.includes(":") && !next.tabs.some((tab) => key.startsWith(tab.id + ":"))) positions.delete(key);
  }
});

export function messageRow(rows: HTMLCollection, from: number, channelId: string) {
  const prefix = `chat-messages-${channelId}-`;
  for (let i = from; i < rows.length; i++) {
    const row = rows[i];
    if (row.tagName === "LI" && row.id.startsWith(prefix)) return { row, messageId: row.id.slice(prefix.length) };
  }
}

function visibleAnchor(scroller: HTMLDivElement, channelId: string): MessageAnchor | null {
  const rows = scroller.querySelector("ol")?.children;
  if (!rows) return null;
  const top = scroller.getBoundingClientRect().top;
  const first = messageRow(rows, visibleEdgeIndex(rows, top), channelId);
  return first ? { messageId: first.messageId, offset: first.row.getBoundingClientRect().top - top } : null;
}

export function useMessageViewport(channelId: string, messages: ChannelMessages | undefined, oldestUnreadId: string | null, rows: StreamItem[]) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const route = useRoute();
  const inbox = route.name === "channel" && route.inbox && route.channelId === channelId;
  const tabId = useChannelTabs((s) => s.activeId);
  const positionKey = tabId ? `${tabId}:${channelId}` : channelId;
  const position = useRef<ScrollPosition | null>(positions.get(positionKey) ?? null);
  const initialized = useRef(false);
  const ackFrame = useRef<number | null>(null);
  const [atBottom, updateAtBottom] = useState(position.current?.atBottom ?? true);
  const [unreadVisible, setUnreadVisible] = useState(true);
  const messageNode = useCallback((id: string) => {
    const prefix = `chat-messages-${channelId}-`;
    let node = document.getElementById(prefix + id);
    if (!node) {
      const row = rows[indexOfMessage(rows, id)];
      if (row?.kind === "restricted") node = document.getElementById(prefix + row.key);
    }
    return node && scroller.current?.contains(node) ? node : null;
  }, [channelId, rows]);
  const remember = useCallback((automaticAck = true) => {
    const node = scroller.current;
    if (node == null || !messages?.ready) return;
    const previous = position.current;
    if (automaticAck && previous?.scrollTop === node.scrollTop && previous.scrollHeight !== node.scrollHeight) return;
    const bottom = isAtBottom(node, messages.hasMoreAfter);
    position.current = { scrollTop: node.scrollTop, scrollHeight: node.scrollHeight, atBottom: bottom, anchor: visibleAnchor(node, channelId) };
    positions.set(positionKey, position.current);
    updateAtBottom(bottom);
    setAtBottom(channelId, automaticAck && bottom && !inbox);
    const divider = node.querySelector<HTMLElement>("[data-unread-id]");
    const rect = divider?.getBoundingClientRect();
    const viewport = node.getBoundingClientRect();
    setUnreadVisible(rect != null && rect.top >= viewport.top && rect.top <= viewport.bottom);
  }, [channelId, positionKey, messages?.ready, messages?.hasMoreAfter, inbox]);
  const restore = useCallback(() => {
    const node = scroller.current;
    if (node == null || !messages?.ready) return;
    const anchor = position.current?.anchor;
    const row = anchor && messageNode(anchor.messageId);
    if (position.current != null && (initialized.current || position.current.atBottom || row)) {
      const offset = row ? row.getBoundingClientRect().top - node.getBoundingClientRect().top : null;
      node.scrollTop = anchoredScrollTop(position.current, node, offset);
    } else {
      const unread = oldestUnreadId && messageNode(oldestUnreadId);
      node.scrollTop = unread
        ? node.scrollTop + unread.getBoundingClientRect().top - node.getBoundingClientRect().top - node.clientHeight / 2
        : node.scrollHeight;
    }
    initialized.current = true;
    remember(false);
    if (ackFrame.current != null) cancelAnimationFrame(ackFrame.current);
    ackFrame.current = requestAnimationFrame(() => remember());
  }, [messageNode, messages?.ready, oldestUnreadId, remember]);
  useLayoutEffect(restore, [messages, restore]);
  useEffect(() => {
    const observer = new ResizeObserver(() => { if (initialized.current) restore(); });
    if (scroller.current != null) observer.observe(scroller.current);
    if (content.current != null) observer.observe(content.current);
    return () => observer.disconnect();
  }, [restore]);
  useEffect(() => () => {
    if (ackFrame.current != null) cancelAnimationFrame(ackFrame.current);
    setAtBottom(channelId, false);
  }, [channelId]);
  return { scroller, content, position, remember, atBottom, unreadVisible, messageNode };
}
