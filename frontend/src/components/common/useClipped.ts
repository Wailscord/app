import { useLayoutEffect, useState, type RefObject } from "react";

export function useClipped(ref: RefObject<HTMLElement | null>, axis: "x" | "y", ...content: unknown[]): boolean {
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => setClipped(axis === "x" ? node.scrollWidth > node.clientWidth : node.scrollHeight > node.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref, axis, ...content]);
  return clipped;
}
