import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Channel } from "@/discord/types";
import { getRoute, useRoute, type Route } from "@/router";
import { clearConversation, selectConversation, useChannelConversations } from "@/stores/conversations";
import type { ChannelMessages } from "@/stores/message";
import type { useMessageJump } from "../list/useMessageJump";
import { highlightColors } from "./presentation";
import { useHighlighting } from "./visibility";

interface Focus {
  route: Route;
  scope: object;
  id: string;
  messageId?: string;
}

const usedLinks = new WeakSet<Route>();

export function useConversationNavigator(channel: Channel, history: ChannelMessages | undefined, jump: ReturnType<typeof useMessageJump>["jump"]) {
  const channelId = channel.id;
  const route = useRoute();
  const here = route.name === "channel" && route.channelId === channelId && route.guildId === channel.guild_id && !route.inbox && !route.threadId;
  const { rows, selected, scope, mode } = useChannelConversations(channelId, here);
  const enabled = here && !!mode;
  const highlighting = useHighlighting() && enabled && mode === "highlights";
  const colors = useMemo(() => highlighting && rows.length ? highlightColors(rows) : undefined, [rows, highlighting]);
  const [focus, setFocus] = useState<Focus>();
  const focused = enabled && focus?.route === route && focus.scope === scope && focus.id === selected?.id ? selected : undefined;
  const scroller = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  const dismiss = useCallback(() => {
    request.current++;
    setFocus(undefined);
  }, []);
  const choose = useCallback(async (id: string, messageId?: string) => {
    if (!enabled || getRoute() !== route) return;
    const token = ++request.current;
    const row = await selectConversation(channelId, id, messageId);
    if (!row || token !== request.current || route !== getRoute()) return;
    jump(row.startId, "conversation");
    setFocus({ route, scope, id, messageId });
  }, [channelId, enabled, jump, scope, route]);

  useLayoutEffect(() => {
    if (!here) return;
    dismiss();
    clearConversation(channelId);
    const { conversationId, messageId } = route;
    if (!conversationId || !messageId || usedLinks.has(route)) return;
    if (!enabled) {
      usedLinks.add(route);
      return;
    }
    const token = request.current;
    queueMicrotask(() => {
      if (token !== request.current || getRoute() !== route || usedLinks.has(route)) return;
      usedLinks.add(route);
      void choose(conversationId, messageId);
    });
    return () => { request.current++; };
  }, [channelId, route, here, enabled, scope, choose, dismiss]);

  const lastJump = useRef(history?.jumpSequence);
  const lastSend = useRef(history?.lastSendId);
  useLayoutEffect(() => {
    const target = history?.jumpTargetId;
    const moved = lastJump.current !== history?.jumpSequence && target != null && !focused?.messageIds.includes(target);
    const sent = lastSend.current !== history?.lastSendId && history?.lastSendId != null;
    lastJump.current = history?.jumpSequence;
    lastSend.current = history?.lastSendId;
    if (focused && (moved || sent)) dismiss();
  }, [focused, history?.jumpSequence, history?.jumpTargetId, history?.lastSendId, dismiss]);

  function collapse() {
    dismiss();
    if (focused) jump(focused.startId, "conversation");
  }

  return { enabled, rows, scope, colors, selected: enabled ? selected : undefined, focused, target: focus?.messageId, scroller, choose, collapse, dismiss };
}
