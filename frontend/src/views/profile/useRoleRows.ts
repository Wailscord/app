import { useLayoutEffect, useRef, useState } from "react";

const rows = 2, gap = 4;

export function useRoleRows(key: string, count: number, expanded: boolean, addable: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ key, visible: count });
  const measuring = fit.key !== key;
  if (measuring) setFit({ key, visible: count });
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || expanded) return;
    const width = root.clientWidth, items = Array.from(root.children).slice(0, count);
    if (!width || items.length < count) return;
    const reserved = 36 + (addable ? 24 : 0);
    let row = 1, used = 0, visible = 0;
    for (const item of items) {
      const size = item.getBoundingClientRect().width + gap;
      if (used + size > width + gap) { row++; used = 0; }
      if (row > rows) break;
      if (row === rows && used + size > width - reserved && visible < count - 1) break;
      used += size;
      visible++;
    }
    if (visible < count) setFit({ key, visible: Math.max(1, visible) });
  }, [key, count, expanded, addable]);
  return { ref, visible: expanded ? count : fit.visible };
}
