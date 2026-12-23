import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { readJSON, writeJSON } from "@/stores/core";

interface Position { x: number; y: number }
const KEY = "IncomingCallStore";
const WIDTH = 232;
const HEIGHT = 315;

function initialPosition(index: number, width: number, height: number) {
  const saved = readJSON<Position | null>(KEY, null);
  const valid = saved && Number.isFinite(saved.x) && Number.isFinite(saved.y) && saved.x + WIDTH <= width && saved.y + HEIGHT <= height;
  return {
    x: (valid ? saved.x : (width - WIDTH) / 2) + index * 10,
    y: (valid ? saved.y : (height - HEIGHT) / 2) + index * 10,
  };
}

export function useRingPosition(index: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [origin, setOrigin] = useState<Position>();
  const [position, setPosition] = useState<Position>();
  const drag = useRef<{ id: number; dx: number; dy: number } | null>(null);
  useLayoutEffect(() => {
    const card = ref.current;
    const area = card?.offsetParent;
    if (!card || !area) return;
    const place = () => {
      const { clientWidth: width, clientHeight: height } = area;
      const start = origin ?? initialPosition(index, width, height);
      const x = Math.max(0, Math.min(start.x - (card.offsetWidth - WIDTH) / 2, width - card.offsetWidth));
      const y = Math.max(0, Math.min(start.y, height - card.offsetHeight));
      setPosition({ x, y });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(card);
    observer.observe(area);
    return () => observer.disconnect();
  }, [index, origin]);

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    const card = e.currentTarget;
    const target = e.target as Element;
    if (!e.isPrimary || e.button !== 0 || !card.contains(target) || target.closest("button,a")) return;
    const box = card.getBoundingClientRect();
    drag.current = { id: e.pointerId, dx: e.clientX - box.left, dy: e.clientY - box.top };
    card.setPointerCapture(e.pointerId);
  }
  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const card = e.currentTarget;
    const area = card.offsetParent;
    if (!area || drag.current?.id !== e.pointerId) return;
    const box = area.getBoundingClientRect();
    const scale = area.clientWidth / box.width;
    const x = Math.max(0, Math.min((e.clientX - box.left - drag.current.dx) * scale, area.clientWidth - card.offsetWidth));
    const y = Math.max(0, Math.min((e.clientY - box.top - drag.current.dy) * scale, area.clientHeight - card.offsetHeight));
    setPosition({ x, y });
  }
  function onLostPointerCapture(e: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== e.pointerId || !position) return;
    drag.current = null;
    const next = { x: position.x + (e.currentTarget.offsetWidth - WIDTH) / 2, y: position.y };
    setOrigin(next);
    writeJSON(KEY, next);
  }
  return { ref, style: { left: position?.x, top: position?.y }, onPointerDown, onPointerMove, onLostPointerCapture };
}
