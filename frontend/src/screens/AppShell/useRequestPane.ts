import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { setLocalPrefs, useLocalPrefs } from "@/views/settings/prefs";

const listWidth = 650;
const minimum = 450;

export function useRequestPane(open: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const saved = useLocalPrefs((s) => s.messageRequestSidebarWidth);
  const [available, setAvailable] = useState(0);
  const [drag, setDrag] = useState<number>();
  const origin = useRef<{ id: number; offset: number }>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || !open) return;
    const measure = () => setAvailable(node.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [open]);
  const max = available - listWidth;
  const floating = open && max <= minimum;
  useLayoutEffect(() => {
    if (!open || floating) {
      origin.current = null;
      setDrag(undefined);
    }
  }, [open, floating]);
  const clamp = (value: number) => Math.max(minimum, Math.min(value, max));
  const width = clamp(drag ?? saved);
  const save = (value: number) => setLocalPrefs({ messageRequestSidebarWidth: clamp(value) });
  const separator = open && !floating ? {
    "aria-valuenow": width, "aria-valuemin": minimum, "aria-valuemax": max,
    onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
      switch (event.key) {
        case "ArrowLeft": save(width + 10); break;
        case "ArrowRight": save(width - 10); break;
        case "Home": save(minimum); break;
        case "End": save(max); break;
        default: return;
      }
      event.preventDefault();
    },
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (event.button !== 0 || !event.isPrimary) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      origin.current = { id: event.pointerId, offset: width + event.clientX };
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      if (origin.current?.id === event.pointerId) setDrag(origin.current.offset - event.clientX);
    },
    onPointerUp(event: PointerEvent<HTMLDivElement>) {
      if (origin.current?.id === event.pointerId) save(origin.current.offset - event.clientX);
    },
    onLostPointerCapture() {
      origin.current = null;
      setDrag(undefined);
    },
  } : null;
  return { ref, width, floating, separator };
}
