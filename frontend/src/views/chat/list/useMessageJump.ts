import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { channelPath, navigate, splitThreadPath, useRoute, type Route } from "@/router";
import { getChannelMessages, type ChannelMessages } from "@/stores";
import type { LoadOptions } from "@/stores/actions";
import { compareIds } from "@/utils";
import { useUIState } from "@/views/uiState";
import { isHistoryMessage } from "../constants";
import type { useMessageViewport } from "./useMessageViewport";

function destination(id: string, find: ReturnType<typeof useMessageViewport>["messageNode"], page?: ChannelMessages) {
  const node = find(id);
  if (node || !page) return { id, node };
  const nearest = page.messages.find((m) => isHistoryMessage(m) && compareIds(m.id, id) >= 0) ?? page.messages.findLast(isHistoryMessage);
  return nearest ? { id: nearest.id, node: find(nearest.id) } : { id, node };
}

function useHighlight() {
  const [highlighted, setHighlighted] = useState<string | null>(null);
  useEffect(() => {
    if (highlighted == null) return;
    const timer = setTimeout(() => setHighlighted(null), 2600);
    return () => clearTimeout(timer);
  }, [highlighted]);
  return [highlighted, setHighlighted] as const;
}

function viewedPath(route: Extract<Route, { name: "channel" }>, channelId: string, messageId?: string) {
  return route.threadId && route.guildId && route.channelId ? splitThreadPath(route.guildId, route.channelId, route.threadId, messageId)
    : channelPath(route.inbox ? "@inbox" : route.guildId, channelId, messageId);
}

function useReplyReturn(route: Route, routeId: string | null, channelId: string) {
  const reply = useUIState((s) => s.replyReturns[channelId]);
  if (route.name !== "channel" || !reply || reply.target !== routeId) return;
  return () => navigate(viewedPath(route, channelId, reply.from));
}

export function useMessageJump(
  channelId: string,
  messages: ChannelMessages | undefined,
  { scroller, remember, messageNode }: ReturnType<typeof useMessageViewport>,
  load: (options?: LoadOptions) => Promise<void>,
  ensure: () => Promise<void>,
  pinnedId?: string,
) {
  const route = useRoute();
  const routeId = route.name === "channel" && (route.threadId ?? route.channelId) === channelId ? route.messageId : null;
  const [target, setTarget] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useHighlight();
  const [seenSequence, setSeenSequence] = useState(messages?.jumpSequence ?? 0);
  const storeJump = messages != null && messages.jumpSequence !== seenSequence;
  const requestedId = messages?.loading == null ? target ?? (storeJump ? messages.jumpTargetId : null) : null;
  const seenSend = useRef(messages?.lastSendId);
  const presenting = useRef(false);
  const topicTarget = useRef<{ id: string; flash: boolean } | null>(null);
  const jump = useCallback((id: string, position?: "summary" | "conversation") => {
    topicTarget.current = position ? { id, flash: position === "summary" } : null;
    presenting.current = false;
    setTarget(id);
    if (id === pinnedId) return void ensure();
    const current = getChannelMessages(channelId);
    if (!current.cached && current.messages.some((message) => message.id === id)) return;
    if (current.loading === "around" && current.jumpTargetId === id) return;
    void load({ around: id });
  }, [channelId, load, pinnedId, ensure]);
  const request = routeId == null ? null : route;
  useLayoutEffect(() => {
    if (routeId != null) jump(routeId);
    else void ensure();
  }, [request, routeId, jump, ensure]);
  const present = useCallback(() => {
    topicTarget.current = null;
    const current = getChannelMessages(channelId);
    setTarget(null);
    setHighlighted(null);
    setSeenSequence(current.jumpSequence);
    if (route.name === "channel" && routeId != null) {
      navigate(viewedPath(route, channelId), { replace: true });
    }
    if (current.hasMoreAfter || current.loading === "around") {
      presenting.current = true;
      if (current.loading !== "initial") void load();
      return;
    }
    presenting.current = false;
    const viewport = scroller.current;
    if (viewport != null) {
      viewport.scrollTop = viewport.scrollHeight;
      remember();
    }
  }, [channelId, load, route, routeId, scroller, remember]);
  useLayoutEffect(() => {
    if (messages?.lastSendId !== seenSend.current) {
      seenSend.current = messages?.lastSendId;
      if (seenSend.current != null) return present();
    }
    if (messages?.loading != null) return;
    if (presenting.current && messages?.ready && !messages.hasMoreAfter && !messages.error) return present();
    if (requestedId == null) return;
    if (requestedId === pinnedId) {
      if (!messages?.ready || messages.cached) return;
      if (storeJump) setSeenSequence(messages.jumpSequence);
      setTarget(null);
      setHighlighted(pinnedId);
      return;
    }
    const viewport = scroller.current;
    const { id, node } = destination(requestedId, messageNode, storeJump ? messages : undefined);
    if (storeJump) {
      setSeenSequence(messages.jumpSequence);
      setTarget(null);
    }
    if (!viewport || !node) return;
    const topic = requestedId === topicTarget.current?.id ? topicTarget.current : null;
    const inset = topic ? 64 : (viewport.clientHeight - node.clientHeight) / 2;
    topicTarget.current = null;
    viewport.scrollTop += node.getBoundingClientRect().top - viewport.getBoundingClientRect().top - inset;
    setTarget(null);
    setHighlighted(topic?.flash === false || storeJump && messages.jumpFlash === false ? null : id);
    remember();
  }, [messages, requestedId, storeJump, scroller, messageNode, remember, present, pinnedId, setHighlighted]);
  const returnTo = useReplyReturn(route, routeId, channelId);
  return { jump, present, highlighted, requestedId, returnTo };
}
