import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { getChannelMessages, type ChannelMessages } from "@/stores";
import { ensureMessages, loadMessages, type LoadOptions } from "@/stores/actions";
import { isHistoryMessage } from "../constants";
import { historyLoadDirection } from "./scrollMath";

export function useHistoryRequests(channelId: string) {
  const [error, setError] = useState<Error | null>(null);
  const lastOptions = useRef<LoadOptions | undefined>(undefined);
  const load = useCallback(async (options?: LoadOptions) => {
    lastOptions.current = options;
    setError(null);
    try {
      await loadMessages(channelId, options);
    } catch (reason) {
      setError(reason instanceof Error ? reason : new Error(String(reason)));
    }
  }, [channelId]);
  const ensure = useCallback(async () => {
    try {
      await ensureMessages(channelId);
    } catch (reason) {
      setError(reason instanceof Error ? reason : new Error(String(reason)));
    }
  }, [channelId]);
  const retry = useCallback(() => load(lastOptions.current), [load]);
  return { error, load, ensure, retry };
}

export function useHistoryLoading(
  channelId: string,
  messages: ChannelMessages | undefined,
  scroller: RefObject<HTMLDivElement | null>,
  placeholders: { topPlaceholderHeight: number; bottomPlaceholderHeight: number; hasUnread: boolean },
  load: (options?: LoadOptions) => Promise<void>,
  error: Error | null,
) {
  const { topPlaceholderHeight, bottomPlaceholderHeight, hasUnread } = placeholders;
  const maybeLoad = useCallback(() => {
    const node = scroller.current;
    const current = getChannelMessages(channelId);
    if (node == null || !current.ready || current.loading != null || current.error || error != null) return;
    const direction = historyLoadDirection(node, { ...current, topPlaceholderHeight, bottomPlaceholderHeight, hasUnread });
    if (direction == null) return;
    const edge = direction === "before" ? current.messages.find(isHistoryMessage) : current.messages.findLast(isHistoryMessage);
    if (edge) void load({ [direction]: edge.id });
  }, [channelId, scroller, load, error, topPlaceholderHeight, bottomPlaceholderHeight, hasUnread]);
  useEffect(() => {
    const frame = requestAnimationFrame(maybeLoad);
    return () => cancelAnimationFrame(frame);
  }, [messages, maybeLoad]);
  return maybeLoad;
}
