import type { PointerEvent } from "react";
import { create } from "zustand";

export interface Drag {
  from: number;
  to: number;
  image?: string;
}

export type ReorderBlock = "sort" | "outside";

interface ReorderState {
  drag?: Drag;
  blocked?: { reason: ReorderBlock };
}

export const useReorder = create<ReorderState>(() => ({}));
export const dragPoint = { x: 0, y: 0 };

export function dragTo(index: number, count: number) {
  const { drag } = useReorder.getState();
  const to = Math.max(0, Math.min(index, count - 1));
  if (drag && drag.to !== to) useReorder.setState({ drag: { ...drag, to } });
}

export function previewIndex(index: number, { from, to }: Drag) {
  if (index === from) return to;
  if (from < to) return index > from && index <= to ? index - 1 : index;
  return index >= to && index < from ? index + 1 : index;
}

interface Pitch {
  columns: number;
  count: number;
  pitch: number;
  cell: number;
  inset: number;
  header: number;
}

export function indexAt(x: number, y: number, { columns, count, pitch, cell, inset, header }: Pitch) {
  const row = Math.floor((y - header) / pitch);
  if (row < 0 || row > Math.floor((count - 1) / columns)) return;
  const column = Math.max(0, Math.min(Math.round((x - inset - cell / 2) / pitch), columns - 1));
  return Math.min(row * columns + column, count - 1);
}

interface Track {
  start(): void;
  move?(x: number, y: number): void;
  end?(drop: boolean): void;
}

function swallowClick(view: Window) {
  function stop(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
  }
  view.addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => view.removeEventListener("click", stop, true));
}

export function trackDrag(event: PointerEvent<HTMLElement>, { start, move, end }: Track) {
  if (event.button !== 0 || !event.isPrimary || event.pointerType === "touch") return;
  const { clientX, clientY, pointerId } = event;
  const view = event.currentTarget.ownerDocument.defaultView ?? window;
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  let active = false;
  function finish(drop: boolean) {
    controller.abort();
    if (active) end?.(drop);
  }
  view.addEventListener("pointermove", (next) => {
    if (next.pointerId !== pointerId) return;
    if (!active) {
      if (Math.hypot(next.clientX - clientX, next.clientY - clientY) < 4) return;
      active = true;
      dragPoint.x = next.clientX;
      dragPoint.y = next.clientY;
      start();
    }
    move?.(next.clientX, next.clientY);
  }, options);
  view.addEventListener("pointerup", (next) => {
    if (next.pointerId !== pointerId) return;
    if (active) swallowClick(view);
    finish(true);
  }, options);
  view.addEventListener("pointercancel", () => finish(false), options);
  view.addEventListener("keydown", (key) => {
    if (!active || key.key !== "Escape") return;
    key.preventDefault();
    key.stopPropagation();
    finish(false);
  }, options);
}
