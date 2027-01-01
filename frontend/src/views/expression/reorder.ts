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
export const dragPoint = { x: 0, y: 0, raised: 0, aim: () => undefined as void };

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
  start?(): void;
  move?(x: number, y: number): void;
  end?(drop: boolean): void;
}

const HOLD = 300;
const SLOP = 10;
const RAISED = 44;

function swallowClick(view: Window) {
  function stop(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
  }
  view.addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => view.removeEventListener("click", stop, true));
}

function trackHold({ target, clientX, clientY }: PointerEvent<HTMLElement>, { start, move, end }: Track) {
  if (!(target instanceof Element)) return;
  const controller = new AbortController();
  const { signal } = controller;
  const options = { passive: false, signal };
  let lifted = false, moved = false;
  function finish(drop: boolean) {
    clearTimeout(timer);
    controller.abort();
    if (lifted) end?.(drop);
  }
  function lift() {
    if (lifted) return;
    lifted = true;
    Object.assign(dragPoint, { x: clientX, y: clientY, raised: RAISED });
    start?.();
  }
  function keep(event: Event) {
    event.preventDefault();
    event.stopPropagation();
  }
  const timer = setTimeout(lift, HOLD);
  target.addEventListener("touchmove", (event) => {
    if (!(event instanceof TouchEvent)) return;
    const [{ clientX: x, clientY: y }] = event.touches;
    const far = Math.hypot(x - clientX, y - clientY) >= SLOP;
    if (!lifted) return far ? finish(false) : undefined;
    keep(event);
    moved ||= far;
    if (moved) move?.(x, y);
  }, options);
  target.addEventListener("touchend", (event) => {
    if (lifted) keep(event);
    const held = lifted && !moved;
    finish(moved);
    if (held) target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, view: window, clientX, clientY }));
  }, options);
  target.addEventListener("touchcancel", () => finish(false), options);
  window.addEventListener("touchstart", ({ touches }) => { if (touches.length > 1) finish(false); }, { capture: true, signal });
  window.addEventListener("contextmenu", (event) => {
    keep(event);
    lift();
  }, { capture: true, signal });
}

export function trackDrag(event: PointerEvent<HTMLElement>, track: Track) {
  if (event.button !== 0 || !event.isPrimary) return;
  if (event.pointerType === "touch") return trackHold(event, track);
  const { start, move, end } = track;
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
      Object.assign(dragPoint, { x: next.clientX, y: next.clientY, raised: 0 });
      start?.();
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
