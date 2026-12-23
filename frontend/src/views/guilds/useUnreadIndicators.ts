import { useLayoutEffect, useState, type RefObject } from "react";

interface Indicators {
  top: HTMLElement | null;
  bottom: HTMLElement | null;
  topMentions: number;
  bottomMentions: number;
}

export function useOnScreen(scroller: RefObject<HTMLElement | null>, target: RefObject<HTMLElement | null>, enabled: boolean) {
  const [visible, setVisible] = useState(true);
  useLayoutEffect(() => {
    const node = target.current;
    if (!enabled || !node || !scroller.current) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { root: scroller.current });
    observer.observe(node);
    return () => { observer.disconnect(); setVisible(true); };
  }, [scroller, target, enabled]);
  return visible;
}

export function useUnreadIndicators(scroller: RefObject<HTMLDivElement | null>, revision: number, layout?: unknown) {
  const [targets, setTargets] = useState<Indicators>({ top: null, bottom: null, topMentions: 0, bottomMentions: 0 });
  useLayoutEffect(() => {
    const root = scroller.current;
    if (root == null) return;
    let frame = 0;
    function measure() {
      frame = 0;
      if (root == null) return;
      const rect = root.getBoundingClientRect();
      let top: HTMLElement | null = null;
      let bottom: HTMLElement | null = null;
      let topMentions = 0;
      let bottomMentions = 0;
      for (const row of root.querySelectorAll<HTMLElement>('[data-unread="true"], [data-mentions]:not([data-mentions="0"])')) {
        const box = row.getBoundingClientRect();
        if (box.height === 0 || row.closest('[aria-hidden="true"]') != null) continue;
        if (box.bottom < rect.top) topMentions += Number(row.dataset.mentions) || 0;
        if (box.top > rect.bottom) bottomMentions += Number(row.dataset.mentions) || 0;
        if (box.bottom < rect.top && (top == null || Number(row.dataset.mentions) > 0)) top = row;
        if (box.top > rect.bottom && (bottom == null || (Number(bottom.dataset.mentions) === 0 && Number(row.dataset.mentions) > 0))) bottom = row;
      }
      setTargets((old) => old.top === top && old.bottom === bottom && old.topMentions === topMentions && old.bottomMentions === bottomMentions
        ? old : { top, bottom, topMentions, bottomMentions });
    }
    function schedule() { if (frame === 0) frame = requestAnimationFrame(measure); }
    root.addEventListener("scroll", schedule, { passive: true });
    const observer = new ResizeObserver(schedule);
    observer.observe(root);
    measure();
    return () => { root.removeEventListener("scroll", schedule); observer.disconnect(); cancelAnimationFrame(frame); };
  }, [scroller, revision, layout]);
  return targets;
}
