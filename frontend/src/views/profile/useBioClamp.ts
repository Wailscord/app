import { useLayoutEffect, useRef, useState } from "react";

const THREE_LINES = 57.75;

function fourthLineTop(root: HTMLElement) {
  const rects: DOMRect[] = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE) {
      range.selectNodeContents(node);
      rects.push(...range.getClientRects());
    } else if (node instanceof HTMLImageElement) rects.push(node.getBoundingClientRect());
  }
  rects.sort((a, b) => a.top - b.top);
  let lines = 0;
  let bottom = -Infinity;
  for (const rect of rects) {
    if (!rect.height) continue;
    if (rect.top < bottom - 1) bottom = Math.max(bottom, rect.bottom);
    else if (lines === 3) return rect.top - root.getBoundingClientRect().top + root.scrollTop;
    else {
      lines++;
      bottom = rect.bottom;
    }
  }
  return null;
}

export function useBioClamp(bio: string, enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [clamp, setClamp] = useState<{ maxHeight: number | null; overflows: boolean }>({ maxHeight: null, overflows: false });
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || !enabled) return;
    const measure = () => {
      const { scrollTop, style } = root;
      const previous = style.maxHeight;
      style.maxHeight = "";
      const maxHeight = root.getBoundingClientRect().height > THREE_LINES ? fourthLineTop(root) : null;
      const overflows = maxHeight === null && root.scrollHeight - root.clientHeight > 1;
      style.maxHeight = previous;
      root.scrollTop = scrollTop;
      setClamp((old) => old.maxHeight === maxHeight && old.overflows === overflows ? old : { maxHeight, overflows });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root.firstElementChild ?? root);
    return () => observer.disconnect();
  }, [bio, enabled]);
  return { ref, maxHeight: clamp.maxHeight ?? undefined, truncated: enabled && (clamp.overflows || clamp.maxHeight !== null) };
}
