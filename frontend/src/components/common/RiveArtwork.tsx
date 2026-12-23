import { useEffect, useRef, useState, type RefObject } from "react";
import type { Rive } from "@rive-app/canvas";
import riveWasmURL from "@rive-app/canvas/rive.wasm?url";
import { Button } from "./Button";
import { Spinner } from "./Spinner";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import "./riveArtwork.css";

export type RiveBindingValue = boolean | number | { color: string };
interface RiveArtworkProps {
  src: string; artboard: string; stateMachine: string; reducedMotion: boolean; className?: string;
  dataBinding?: Readonly<Record<string, RiveBindingValue>>;
  eventTarget?: RefObject<HTMLElement | null>;
  fit?: "contain" | "cover";
  decorative?: boolean;
}
const buffers = new Map<string, ArrayBuffer>();
const colors = new Map<string, number>();
let colorContext: CanvasRenderingContext2D | undefined;
function colorValue(element: HTMLElement, value: string): number | undefined {
  const previous = element.style.color;
  element.style.color = value;
  const resolved = getComputedStyle(element).color;
  element.style.color = previous;
  const cached = colors.get(resolved);
  if (cached != null) return cached;
  if (!colorContext) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return;
    colorContext = context;
  }
  colorContext.clearRect(0, 0, 1, 1);
  colorContext.fillStyle = resolved;
  colorContext.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = colorContext.getImageData(0, 0, 1, 1).data;
  const result = ((a << 24) | (r << 16) | (g << 8) | b) >>> 0;
  colors.set(resolved, result);
  return result;
}
function applyBinding(player: Rive, element: HTMLElement, reduced: boolean, stateMachine: string, values?: Readonly<Record<string, RiveBindingValue>>) {
  if (values) for (const [name, value] of Object.entries(values)) {
    if (typeof value === "boolean") {
      const binding = player.viewModelInstance?.boolean(name);
      if (binding) binding.value = value;
    } else if (typeof value === "number") {
      const binding = player.viewModelInstance?.number(name);
      if (binding) binding.value = value;
    } else {
      const binding = player.viewModelInstance?.color(name);
      if (binding) {
        const color = colorValue(element, value.color);
        if (color == null) return false;
        binding.value = color;
      }
    }
  }
  const motion = player.viewModelInstance?.boolean("reducedMotion");
  if (motion) motion.value = reduced;
  if (reduced) { player.pause(); player.drawFrame(); player.stopRendering(); }
  else { player.play(stateMachine); player.startRendering(); }
  return true;
}
async function artworkBuffer(src: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const cached = buffers.get(src);
  if (cached) return cached;
  const response = await fetch(proxied(src) ?? src, { signal });
  if (!response.ok) throw new Error(t("ZF3EfP"));
  const buffer = await response.arrayBuffer();
  buffers.set(src, buffer);
  return buffer;
}
export function RiveArtwork({ src, artboard, stateMachine, reducedMotion, className = "", dataBinding, eventTarget, fit = "contain", decorative = false }: RiveArtworkProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const animation = useRef<Rive | undefined>(undefined);
  const current = useRef({ reducedMotion, dataBinding });
  current.current.reducedMotion = reducedMotion;
  current.current.dataBinding = dataBinding;
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let disposed = false;
    let observer: ResizeObserver | undefined;
    let detachPointer: (() => void) | undefined;
    const controller = new AbortController();
    const resize = () => { animation.current?.resizeDrawingSurfaceToCanvas(); if (current.current.reducedMotion) animation.current?.drawFrame(); };
    setStatus("loading");
    const load = async () => {
      const [runtime, buffer] = await Promise.all([import("@rive-app/canvas"), artworkBuffer(src, controller.signal)]);
      if (disposed) return;
      runtime.RuntimeLoader.setWasmUrl(riveWasmURL);
      runtime.RuntimeLoader.setWasmFallbackUrl(null);
      runtime.RuntimeLoader.setWasmThreadsUrl(null);
      animation.current = new runtime.Rive({ canvas: element, buffer, artboard, stateMachines: stateMachine, autoBind: true,
        autoplay: !current.current.reducedMotion, layout: new runtime.Layout({ fit: fit === "cover" ? runtime.Fit.Cover : runtime.Fit.Contain, alignment: runtime.Alignment.Center }),
        shouldDisableGamepad: true, enableRiveAssetCDN: false, automaticallyHandleEvents: false,
        onLoad: () => {
          if (disposed || !animation.current) return;
          resize();
          if (!applyBinding(animation.current, element, current.current.reducedMotion, stateMachine, current.current.dataBinding)) {
            animation.current.cleanup(); animation.current = undefined; setStatus("error"); return;
          }
          setStatus("ready");
        },
        onLoadError: () => { if (!disposed) { buffers.delete(src); animation.current?.cleanup(); animation.current = undefined; setStatus("error"); } },
      });
      const target = eventTarget?.current;
      if (target && target !== element) {
        const events = ["mouseenter", "mouseleave", "mousemove", "mousedown", "mouseup"] as const;
        const forward = (event: MouseEvent) => element.dispatchEvent(new MouseEvent(event.type === "mouseenter" ? "mouseover" : event.type === "mouseleave" ? "mouseout" : event.type, { clientX: event.clientX, clientY: event.clientY, buttons: event.buttons, button: event.button, relatedTarget: event.relatedTarget, bubbles: false }));
        for (const type of events) target.addEventListener(type, forward);
        detachPointer = () => { for (const type of events) target.removeEventListener(type, forward); };
      }
      observer = new ResizeObserver(resize); observer.observe(element);
      window.addEventListener("resize", resize);
    };
    void load().catch(() => { if (!disposed) setStatus("error"); });
    return () => { disposed = true; controller.abort(); observer?.disconnect(); detachPointer?.(); window.removeEventListener("resize", resize); animation.current?.cleanup(); animation.current = undefined; };
  }, [src, artboard, stateMachine, attempt, eventTarget, fit]);
  useEffect(() => {
    if (status === "ready" && animation.current && canvas.current && !applyBinding(animation.current, canvas.current, reducedMotion, stateMachine, dataBinding)) {
      animation.current.cleanup(); animation.current = undefined; setStatus("error");
    }
  }, [reducedMotion, stateMachine, dataBinding, status]);
  return <div className={`riveArtwork ${className}`} data-rive-state={status}><canvas ref={canvas} aria-hidden tabIndex={-1} />
    {!decorative && status === "loading" && <div className="riveArtworkLoading"><Spinner /></div>}
    {!decorative && status === "error" && <div role="alert" className="riveArtworkError">{t("F8FvUy")}<Button size="small" variant="secondary" onClick={(event) => { event.stopPropagation(); setAttempt(attempt + 1); }}>{t("w3ND8L")}</Button></div>}
  </div>;
}
