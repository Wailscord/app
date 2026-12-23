import { useLayoutEffect, type RefObject } from "react";
import { getChannelMessages, type ChannelMessages } from "@/stores";
import { emit } from "@/stores/dispatcher";
import { holdHistory } from "@/stores/message";
import { LOADED_LIMIT } from "@/stores/messageList";
import { compareIds } from "@/utils/snowflake";
import { useUIState } from "@/views/uiState";
import { usePlayers } from "../mediaPip/session";
import { keptHistory, visibleEdgeIndex } from "./scrollMath";
import { messageRow } from "./useMessageViewport";

function heldMessages(channelId: string) {
  const { editing, replies } = useUIState.getState();
  const held = new Set([editing[channelId], replies[channelId]?.messageId]);
  for (const { store } of usePlayers.getState()) {
    const { origin, playing, retained } = store.getState();
    if ((playing || retained) && origin.channelId === channelId) held.add(origin.messageId);
  }
  return held;
}

function firstFrom(messages: ChannelMessages["messages"], id: string) {
  const index = messages.findIndex((m) => compareIds(m.id, id) >= 0);
  return index < 0 ? messages.length : index;
}

function nearbyHistory(scroller: HTMLDivElement, channelId: string, { messages }: ChannelMessages) {
  const rows = scroller.querySelector("ol")?.children;
  if (!rows) return { start: 0, end: messages.length };
  const { top, bottom } = scroller.getBoundingClientRect();
  const margin = 2 * scroller.clientHeight + 500;
  const indexFrom = (row: number) => {
    const id = messageRow(rows, row, channelId)?.messageId;
    return id == null ? messages.length : firstFrom(messages, id);
  };
  return {
    start: indexFrom(visibleEdgeIndex(rows, top - margin)),
    end: indexFrom(visibleEdgeIndex(rows, bottom + margin, true) + 1),
  };
}

export function useHistoryWindow(channelId: string, history: ChannelMessages | undefined, scroller: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => holdHistory(channelId), [channelId]);
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node || !history?.ready || history.loading != null || history.messages.length <= LOADED_LIMIT || getChannelMessages(channelId) !== history) return;
    const ids = heldMessages(channelId);
    const held = history.messages.flatMap((m, index) => ids.has(m.id) ? index : []);
    emit("TRIM_MESSAGES", { channelId, ...keptHistory(history.messages.length, nearbyHistory(node, channelId, history), held) });
  }, [channelId, history, scroller]);
}
