import { useCallback, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { Slider, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { MagnifyingGlassMinusIcon, MagnifyingGlassPlusIcon } from "@/icons";
import type { StreamDetail } from "./callVideo";
import { WatchDrawing } from "./drawing/Overlay";
import { identity, indicator, maxZoom, pan, wheelZoom, zoomAt, type StreamTransform } from "./streamTransform";
import "./streamZoom.css";

interface Props {
  watch: number;
  canvas: RefObject<HTMLCanvasElement | null>;
  surface: RefObject<HTMLButtonElement | null>;
  detail: StreamDetail;
  altered?: boolean;
}

type Change = (next: (previous: StreamTransform) => StreamTransform) => void;

function useWheel(surface: Props["surface"], change: Change, moving: () => void) {
  useLayoutEffect(() => {
    const node = surface.current;
    if (!node) return;
    let delta = 0;
    let pending: ReturnType<typeof setTimeout> | undefined;
    function wheel(event: WheelEvent) {
      event.preventDefault();
      event.stopPropagation();
      moving();
      delta += event.deltaY * (event.deltaMode === 0 ? 1 : 100);
      if (pending !== undefined) return;
      const box = (event.currentTarget as HTMLButtonElement).getBoundingClientRect();
      const x = (event.clientX - box.left) / box.width - .5;
      const y = (event.clientY - box.top) / box.height - .5;
      pending = setTimeout(() => {
        const distance = delta;
        pending = undefined;
        delta = 0;
        change(view => wheelZoom(view, distance, x, y));
      }, 40);
    }
    node.addEventListener("wheel", wheel, { passive: false });
    return () => { clearTimeout(pending); node.removeEventListener("wheel", wheel); };
  }, [surface, change, moving]);
}

function usePan(surface: Props["surface"], view: StreamTransform, change: Change) {
  const [dragging, setDragging] = useState(false);
  const origin = useRef(view);
  useLayoutEffect(() => { origin.current = view; }, [view]);
  useLayoutEffect(() => {
    const node = surface.current;
    if (!node) return;
    let start: { pointer: number; x: number; y: number; time: number; view: StreamTransform } | undefined;
    let moved = false;
    const down = (e: globalThis.PointerEvent) => {
      moved = false;
      if (e.button !== 0 || !e.isPrimary || origin.current.scale <= 1) return;
      e.preventDefault();
      node.setPointerCapture(e.pointerId);
      start = { pointer: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, view: origin.current };
      setDragging(true);
    };
    const move = (e: globalThis.PointerEvent) => {
      if (!start || e.pointerId !== start.pointer) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      moved = Math.hypot(dx, dy) > .01;
      const { x, y } = start.view;
      const left = x + dx / node.clientWidth, top = y + dy / node.clientHeight;
      change(current => pan(current.scale, left, top));
    };
    const end = (e: globalThis.PointerEvent) => {
      if (!start || e.pointerId !== start.pointer) return;
      moved ||= e.timeStamp - start.time >= 500;
      start = undefined;
      setDragging(false);
    };
    const click = (e: MouseEvent) => {
      if (moved && e.detail) { e.preventDefault(); e.stopPropagation(); }
      moved = false;
    };
    const events = new AbortController();
    const { signal } = events;
    node.addEventListener("pointerdown", down, { signal });
    node.addEventListener("pointermove", move, { signal });
    node.addEventListener("pointerup", end, { signal });
    node.addEventListener("lostpointercapture", end, { signal });
    node.addEventListener("click", click, { signal });
    return () => events.abort();
  }, [surface, change]);
  return dragging;
}

function useMagnification({ canvas, surface, detail }: Props) {
  const [view, change] = useState(identity);
  const [linger, keep] = useState(false);
  const [moving, setMoving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const interact = useCallback(() => {
    clearTimeout(timer.current);
    setMoving(true);
    timer.current = setTimeout(() => setMoving(false), 100);
  }, []);
  useWheel(surface, change, interact);
  const dragging = usePan(surface, view, change);
  const { scale, x, y } = view;
  useLayoutEffect(() => {
    const element = canvas.current;
    if (element) element.style.transform = `translate(${x * 100}%, ${y * 100}%) scale(${scale})`;
  }, [canvas, scale, x, y]);
  useLayoutEffect(() => {
    const element = canvas.current;
    return () => {
      clearTimeout(timer.current);
      element?.style.removeProperty("transform");
      detail.setZoom?.(1);
    };
  }, [canvas, detail]);
  useLayoutEffect(() => {
    if (scale > 1) keep(true);
    const update = setTimeout(() => detail.setZoom?.(scale), 500);
    const collapse = scale === 1 && linger ? setTimeout(() => keep(false), 2000) : undefined;
    return () => { clearTimeout(update); clearTimeout(collapse); };
  }, [detail, scale, linger]);
  return { view, change, expanded: scale > 1 || linger, dragging, moving, interact };
}

function Minimap({ canvas, detail, view, change }: Pick<Props, "canvas" | "detail"> & { view: StreamTransform; change: Change }) {
  const preview = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const mini = preview.current, full = canvas.current;
    const window = mini?.ownerDocument.defaultView;
    if (!mini || !full || !window) return;
    const observer = new window.IntersectionObserver(([entry]) => {
      if (!mini.isConnected) return;
      if (!entry.isIntersecting) {
        detail.draw = undefined;
        return;
      }
      const context = mini.getContext("2d", { alpha: false });
      if (!context) return;
      let width = 0, height = 0, sourceWidth = 0, sourceHeight = 0;
      const draw = (source: HTMLCanvasElement | VideoFrame) => {
        if (sourceWidth !== full.width || sourceHeight !== full.height) {
          sourceWidth = full.width;
          sourceHeight = full.height;
          width = Math.round(120 * Math.min(sourceWidth / sourceHeight, 32 / 9));
          height = Math.min(120, Math.round(width * sourceHeight / sourceWidth));
          mini.width = width;
        }
        context.drawImage(source, 0, (120 - height) / 2, width, height);
      };
      draw(full);
      detail.draw = draw;
    });
    observer.observe(mini);
    return () => {
      observer.disconnect();
      detail.draw = undefined;
    };
  }, [canvas, detail]);
  function center(e: PointerEvent<HTMLDivElement>) {
    const node = e.currentTarget;
    if (!node.hasPointerCapture(e.pointerId)) return;
    const box = node.getBoundingClientRect();
    const x = .5 - (e.clientX - box.left) / box.width, y = .5 - (e.clientY - box.top) / box.height;
    change(({ scale }) => pan(scale, x * scale, y * scale));
  }
  return <div className="streamMinimap" aria-hidden onPointerDown={e => {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    center(e);
  }} onPointerMove={center}>
    <canvas ref={preview} height={120} />
    <span style={indicator(view)} />
  </div>;
}

export function StreamZoom(props: Props) {
  const { view, change, expanded, dragging, moving, interact } = useMagnification(props);
  const { scale } = view;
  const percent = `${Math.round(scale * 100)}%`;
  return <><WatchDrawing watch={props.watch} surface={props.canvas} focused zoomed={scale > 1 || props.altered} />
  <div className="streamZoom" data-expanded={expanded} data-scaled={scale > 1} data-dragging={dragging} data-moving={moving}>
    {expanded && <Minimap canvas={props.canvas} detail={props.detail} view={view} change={change} />}
    <div className="streamZoomRow">
      {expanded && <>
        <Tooltip text={t("M6Cmwy")}><button type="button" className="wc-focus-ring" disabled={scale <= 1}
          aria-label={t("M6Cmwy")} onClick={() => change(zoomAt(view, scale - .25))}><MagnifyingGlassMinusIcon size="xs" /></button></Tooltip>
        <div className="streamZoomLevel" data-label={percent}>
          <Slider mini value={scale} min={1} max={maxZoom} step={.01} aria-label={t("grzPmr")} aria-valuetext={percent}
            onChange={value => { interact(); change(zoomAt(view, value)); }} />
        </div>
      </>}
      <Tooltip text={t("9hMafy")}><button type="button" className="wc-focus-ring" disabled={scale >= maxZoom}
        aria-label={t("9hMafy")} onClick={() => change(zoomAt(view, scale + .25))}><MagnifyingGlassPlusIcon size="xs" /></button></Tooltip>
    </div>
  </div></>;
}
