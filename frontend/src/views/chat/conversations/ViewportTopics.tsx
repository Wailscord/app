import { useLayoutEffect, useState } from "react";
import type { Channel } from "@/discord/types";
import { previewConversation, updateConversationViewport } from "@/stores/conversations";
import type { useMessageViewport } from "../list/useMessageViewport";
import { ConversationRail } from "./ConversationRail";
import type { useConversationNavigator } from "./useConversationNavigator";

export function ViewportTopics({ channel, viewport, navigator }: {
  channel: Channel;
  viewport: ReturnType<typeof useMessageViewport>;
  navigator: ReturnType<typeof useConversationNavigator>;
}) {
  const { scroller, position } = viewport;
  const { id } = channel;
  const { scope, rows, selected, focused, choose } = navigator;
  const [anchorId, setAnchorId] = useState<string | null>(null);
  useLayoutEffect(() => {
    const view = scroller.current;
    if (!view) return;
    let pending = 0;
    let previous: string | null | undefined;
    function update() {
      pending = 0;
      const pos = position.current;
      if (!pos) return;
      const anchor = pos.atBottom ? null : pos.anchor?.messageId ?? null;
      if (anchor === previous) return;
      previous = anchor;
      setAnchorId(anchor);
      updateConversationViewport(id, anchor);
    }
    function schedule() {
      if (!pending) pending = requestAnimationFrame(update);
    }
    schedule();
    const resize = new ResizeObserver(schedule);
    resize.observe(view);
    if (view.firstElementChild) resize.observe(view.firstElementChild);
    view.addEventListener("scroll", schedule, { passive: true });
    return () => {
      cancelAnimationFrame(pending);
      resize.disconnect();
      view.removeEventListener("scroll", schedule);
    };
  }, [id, scroller, position, scope]);
  if (!rows.length) return null;
  return <ConversationRail channel={channel} rows={rows} anchorId={anchorId} selectedId={selected?.id} focused={!!focused}
    scroller={scroller} onPreview={(topic) => previewConversation(id, topic)} onChoose={choose} />;
}
