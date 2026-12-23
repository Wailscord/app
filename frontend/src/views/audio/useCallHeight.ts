import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { setLocalPrefs, useLocalPrefs } from "@/views/settings/prefs";

const minimum = 230;
const chatSpace = 200;

export function useCallHeight(enabled: boolean, compact: boolean) {
  const ref = useRef<HTMLElement>(null);
  const saved = useLocalPrefs((s) => s.callHeaderHeight);
  const [drag, setDrag] = useState<number>();
  const [available, setAvailable] = useState(0);
  const origin = useRef<{ id: number; offset: number }>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!enabled || !node?.parentElement) return;
    const parent = node.parentElement;
    const measure = () => setAvailable(parent.clientHeight - node.offsetTop);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    if (node.previousElementSibling) observer.observe(node.previousElementSibling);
    return () => observer.disconnect();
  }, [enabled]);
  const max = Math.max(0, available - chatSpace);
  const clamp = (value: number) => Math.min(max, Math.max(minimum, value));
  const height = clamp(drag ?? saved ?? (compact ? 240 : available / 2));
  const reset = () => setLocalPrefs({ callHeaderHeight: null });
  const save = (value: number) => setLocalPrefs({ callHeaderHeight: clamp(value) });
  const separator = enabled && max > minimum ? {
    "aria-valuenow": height, "aria-valuemin": minimum, "aria-valuemax": max,
    onDoubleClick: reset,
    onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
      switch (event.key) {
        case "ArrowUp": save(height - 10); break;
        case "ArrowDown": save(height + 10); break;
        case "Home": save(minimum); break;
        case "End": save(max); break;
        case "Enter": reset(); break;
        default: return;
      }
      event.preventDefault();
    },
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (event.button !== 0 || !event.isPrimary) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      origin.current = { id: event.pointerId, offset: height - event.clientY };
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      if (origin.current?.id === event.pointerId) setDrag(origin.current.offset + event.clientY);
    },
    onPointerUp(event: PointerEvent<HTMLDivElement>) {
      if (origin.current?.id === event.pointerId) save(origin.current.offset + event.clientY);
    },
    onLostPointerCapture() {
      origin.current = null;
      setDrag(undefined);
    },
  } : null;
  return { ref, height: enabled && available ? height : undefined, separator };
}
