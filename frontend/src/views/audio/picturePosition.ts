import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { readJSON, writeJSON } from "@/stores/core";
import { create } from "zustand";

const KEY = "PictureInPictureStore";
export const pictureCorners = ["top-left", "top-right", "bottom-left", "bottom-right"] as const;
export type Corner = typeof pictureCorners[number];
interface Settings { openPosition: Corner; pipWidths: { 0: number } }
interface Area { width: number; height: number }
interface Point { x: number; y: number }
export const useOccupiedCorner = create<{ corner?: Corner }>(() => ({}));
interface MediaLayout {
  corner: Corner;
  aspect: number;
  fixedHeight?: number;
  bounds(area: Area): { min: number; max: number; initial: number };
  save(corner: Corner, width?: number): void;
}
interface Drag {
  id: number;
  resize: boolean;
  start: Point;
  last: Point;
  velocity: Point;
  time: number;
  moved: boolean;
}

const clamp = (n: number, max: number) => Math.min(Math.max(0, n), Math.max(0, max));
export const snapWidth = (width: number) => Math.min(960, Math.max(200, 40 * Math.round(width / 40)));
export function pictureSettings(saved?: Partial<Settings> | null): Settings {
  const corner = saved?.openPosition, width = saved?.pipWidths?.[0];
  return { openPosition: corner && pictureCorners.includes(corner) ? corner : "bottom-right",
    pipWidths: { 0: width != null && Number.isFinite(width) ? snapWidth(width) : 320 } };
}

export function pictureBounds(area: Area, corner: Corner, requested: number) {
  const maxWidth = Math.min(960, Math.max(200, area.width - 160), area.width, Math.floor(area.height * 16 / 9));
  const width = Math.min(maxWidth, requested);
  return { ...placement(area, corner, width, width * 9 / 16), minWidth: Math.min(200, maxWidth), maxWidth };
}

function placement(area: Area, corner: Corner, width: number, height: number) {
  const gap = area.width - width, vertical = area.height - Math.ceil(height);
  const left = Math.min(80, Math.floor(gap / 2));
  const top = Math.min(80, Math.floor(vertical / 2));
  const bottom = Math.max(top, vertical - 132);
  return { x: corner.endsWith("left") ? left : gap - left, y: corner.startsWith("top") ? top : bottom, width, height };
}

export function snapCorner(area: Area, point: Point, velocity: Point): Corner {
  const row = point.y + velocity.y * 200 > area.height / 2 ? 2 : 0;
  return pictureCorners[row + (point.x + velocity.x * 200 > area.width / 2 ? 1 : 0)];
}

function point(e: PointerEvent, area: Area) {
  const rect = e.currentTarget.parentElement?.getBoundingClientRect();
  if (!rect?.width || !rect.height) return;
  return { x: (e.clientX - rect.left) * area.width / rect.width, y: (e.clientY - rect.top) * area.height / rect.height };
}

function usePlacement(media: MediaLayout | undefined, area: Area) {
  const [settings, save] = useState(() => pictureSettings(media ? null : readJSON<Partial<Settings> | null>(KEY, null)));
  const corner = media?.corner ?? settings.openPosition;
  const occupied = media ? undefined : corner;
  useLayoutEffect(() => {
    if (!occupied) return;
    useOccupiedCorner.setState({ corner: occupied });
    return () => useOccupiedCorner.setState({ corner: undefined });
  }, [occupied]);
  const commit = (openPosition: Corner, size?: number) => {
    if (media) return media.save(openPosition, size);
    const next = { openPosition, pipWidths: { 0: snapWidth(size ?? settings.pipWidths[0]) } };
    writeJSON(KEY, next);
    save(next);
  };
  function layout(requested?: number) {
    if (!media) return pictureBounds(area, corner, requested ?? settings.pipWidths[0]);
    const { min, max, initial } = media.bounds(area);
    const width = Math.min(max, Math.max(min, requested ?? initial));
    return { ...placement(area, corner, width, media.fixedHeight ?? width / media.aspect), minWidth: min, maxWidth: max };
  }
  return { corner, commit, layout };
}

export function usePicturePosition(media?: MediaLayout) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [area, measure] = useState<Area>({ width: 0, height: 0 });
  const [motion, move] = useState<Point & { width: number; height: number }>();
  const { corner, commit, layout } = usePlacement(media, area);
  const bounds = layout();
  const { x, y, width, height } = motion ?? bounds;
  const direction = corner.endsWith("left") ? 1 : -1;
  useLayoutEffect(() => {
    const parent = ref.current?.parentElement;
    if (!parent) return;
    const resize = () => {
      drag.current = null;
      move(undefined);
      measure({ width: parent.clientWidth, height: parent.clientHeight });
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);
  function down(e: PointerEvent<HTMLDivElement>) {
    const target = e.target as Element;
    if (!e.isPrimary || e.button !== 0 || drag.current || target.closest("button,a")) return;
    if (media && !target.closest("[data-media-pip-drag],[data-resize]")) return;
    const start = point(e, area);
    if (!start) return;
    const resize = target.hasAttribute("data-resize");
    drag.current = { id: e.pointerId, resize, start, last: start, velocity: { x: 0, y: 0 }, time: e.timeStamp, moved: false };
    (resize ? target : e.currentTarget).setPointerCapture(e.pointerId);
  }
  function update(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const p = point(e, area);
    if (!p) return;
    const dx = p.x - d.start.x, dy = p.y - d.start.y;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
    d.moved = true;
    const dt = e.timeStamp - d.time;
    if (dt > 0) d.velocity = { x: (p.x - d.last.x) / dt, y: (p.y - d.last.y) / dt };
    d.last = p;
    d.time = e.timeStamp;
    if (d.resize) {
      move(layout(Math.max(bounds.minWidth, bounds.width + direction * dx)));
    } else move({ x: clamp(bounds.x + dx, area.width - width),
      y: Math.max(media ? 40 : 0, clamp(bounds.y + dy, area.height - height)), width, height });
  }
  function finish(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    move(undefined);
    if (!d.moved || e.type !== "pointerup") return;
    const end = point(e, area);
    if (!end) return;
    if (d.resize) commit(corner, layout(Math.max(bounds.minWidth, bounds.width + direction * (end.x - d.start.x))).width);
    else commit(snapCorner(area, end, e.timeStamp - d.time < 100 ? d.velocity : { x: 0, y: 0 }));
  }
  function key(e: KeyboardEvent<HTMLDivElement>) {
    const delta = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!delta && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    e.stopPropagation();
    const next = delta ? width + direction * delta * 40 : e.key === "Home" ? bounds.minWidth : bounds.maxWidth;
    commit(corner, Math.max(bounds.minWidth, Math.min(bounds.maxWidth, next)));
  }
  return { position: { ref, style: { width, height, transform: `translate3d(${x}px, ${y}px, 0)` }, "data-corner": corner, "data-moving": !!motion,
    onPointerDown: down, onPointerMove: update, onPointerUp: finish, onPointerCancel: finish, onLostPointerCapture: finish },
    handle: { onKeyDown: key, "aria-valuenow": width, "aria-valuemin": bounds.minWidth, "aria-valuemax": bounds.maxWidth } };
}
