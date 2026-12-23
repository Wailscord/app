import { useLayoutEffect, useRef, type RefObject } from "react";
import { useChannelTabs } from "./channelTabs";

const offsets = new Map<string, number>();
useChannelTabs.subscribe((next, prev) => {
  if (!next.treatment || next.account !== prev.account) offsets.clear();
  else if (next.tabs.length < prev.tabs.length) {
    for (const key of offsets.keys()) if (!next.tabs.some((tab) => key.startsWith(tab.id + ":"))) offsets.delete(key);
  }
});

export function useTabScroll(ref: RefObject<HTMLDivElement | null>, slot: string | null = "main") {
  const key = useChannelTabs(({ tabs, activeId }) => {
    const tab = tabs.find((entry) => entry.id === activeId);
    return tab && slot ? `${tab.id}:${tab.index}:${tab.path}:${slot}` : undefined;
  });
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || !key) return;
    const saved = offsets.get(key);
    let frame: number | undefined;
    if (saved != null) {
      node.scrollTop = saved;
      frame = requestAnimationFrame(() => { node.scrollTop = saved; });
    }
    let top = saved ?? node.scrollTop;
    const remember = () => { top = node.scrollTop; };
    node.addEventListener("scroll", remember, { passive: true });
    return () => {
      node.removeEventListener("scroll", remember);
      if (frame != null) cancelAnimationFrame(frame);
      if (!useChannelTabs.getState().tabs.some((tab) => key.startsWith(tab.id + ":"))) return;
      offsets.delete(key);
      offsets.set(key, top);
      const oldest = offsets.keys().next().value;
      if (offsets.size > 200 && oldest) offsets.delete(oldest);
    };
  }, [ref, key]);
}

export function useTabScroller(slot?: string | null) {
  const ref = useRef<HTMLDivElement>(null);
  useTabScroll(ref, slot);
  return ref;
}
