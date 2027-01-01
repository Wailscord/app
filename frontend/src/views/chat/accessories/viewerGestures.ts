import { flushSync } from "react-dom";
import { swipeCompletes, swipeVelocity } from "@/platform/swipe";
import { MAX_ZOOM, TAP_ZOOM, clamp, glide, panRange, resist, resistZoom, spring, zoomView, type Curve, type Point, type Range } from "./viewerTransform";

const SLOP = 8;
const CLICK_SLOP = 20;
const TAP_MS = 280;
const TAP_DISTANCE = 40;
const PAGE_GAP = 16;
const REST = { scale: 1, x: 0, y: 0, left: 0, top: 0 };

type State = typeof REST;
type Mode = "pan" | "pinch" | "drag" | "page" | "dismiss";
interface Sample extends Point { time: number }
interface PinchEvent extends UIEvent, Point { scale: number; clientX: number; clientY: number }

export interface ViewerActions {
  close(): void;
  step?: (direction: -1 | 1) => void;
}

const reduced = () => document.documentElement.classList.contains("reduce-motion");

export class ViewerGestures {
  actions: ViewerActions = { close() {} };
  private state: State = REST;
  private dialog?: HTMLElement;
  private media: HTMLElement | null = null;
  private zoomed = false;
  private mode?: Mode;
  private pointers = new Map<number, Point>();
  private origin = { state: REST, center: { x: 0, y: 0 }, spread: 0 };
  private samples: Sample[] = [];
  private lastTap?: { at: Point; timer: ReturnType<typeof setTimeout> };
  private second = false;
  private caught = false;
  private swallow = false;
  private ticket = 0;
  private landing?: () => void;
  private middle: Point = { x: 0, y: 0 };

  constructor(private readonly onZoom: (zoomed: boolean) => void) {}

  attach(dialog: HTMLElement): () => void {
    this.dialog = dialog;
    const controller = new AbortController();
    const { signal } = controller;
    dialog.addEventListener("pointerdown", this.down, { signal });
    dialog.addEventListener("pointermove", this.move, { signal });
    dialog.addEventListener("pointerup", this.up, { signal });
    dialog.addEventListener("pointercancel", this.cancel, { signal });
    dialog.addEventListener("contextmenu", this.cancel, { capture: true, signal });
    dialog.addEventListener("click", this.click, { capture: true, signal });
    dialog.addEventListener("wheel", this.wheel, { passive: false, signal });
    dialog.addEventListener("gesturestart", this.pinchPad, { signal });
    dialog.addEventListener("gesturechange", this.pinchPad, { signal });
    dialog.addEventListener("gestureend", this.pinchPad, { signal });
    window.addEventListener("resize", this.resize, { signal });
    return () => {
      controller.abort();
      clearTimeout(this.lastTap?.timer);
      this.stop();
    };
  }

  reset(): void {
    this.stop();
    this.landing = undefined;
    this.pointers.clear();
    this.mode = undefined;
    if (this.media) this.media.style.transform = this.media.style.willChange = "";
    this.state = REST;
    this.measure();
    this.render();
  }

  readonly toggle = (clientX?: number, clientY?: number): void => {
    this.stop();
    this.measure();
    if (this.state.scale > 1.01) return this.animate(this.toView(REST));
    const focus = clientX == null || clientY == null ? { x: 0, y: 0 } : this.local({ x: clientX, y: clientY });
    const next = zoomView(this.state, TAP_ZOOM, focus);
    const { x, y } = this.ranges(TAP_ZOOM);
    this.animate(this.toView({ scale: TAP_ZOOM, x: clamp(next.x, x), y: clamp(next.y, y) }));
  };

  private get canvas() { return this.dialog?.querySelector<HTMLElement>(".mediaViewerCanvas"); }

  private measure() {
    const slot = this.dialog?.querySelector<HTMLElement>(".mediaViewerSlot[data-side=current]");
    this.media = slot?.querySelector<HTMLElement>(".mediaViewerImage img, .video") ?? null;
    if (!slot || this.state.left || this.state.top) return;
    const box = slot.getBoundingClientRect();
    this.middle = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  }

  private onCanvas(target: Element) { return target === this.dialog || !!target.closest(".mediaViewerCanvas"); }

  private local({ x, y }: Point): Point { return { x: x - this.middle.x, y: y - this.middle.y }; }

  private ranges(scale: number): { x: Range; y: Range } {
    const { media, middle } = this;
    let width = media?.offsetWidth ?? 0, height = media?.offsetHeight ?? 0;
    if (media instanceof HTMLVideoElement) {
      const [boxWidth, boxHeight] = [width, height];
      const fit = Math.min(width / media.videoWidth, height / media.videoHeight);
      if (Number.isFinite(fit)) [width, height] = [media.videoWidth * fit, media.videoHeight * fit];
      return { x: panRange(scale, width, boxWidth), y: panRange(scale, height, boxHeight) };
    }
    return {
      x: panRange(scale, width, innerWidth, innerWidth / 2 - middle.x),
      y: panRange(scale, height, innerHeight, innerHeight / 2 - middle.y),
    };
  }

  private render() {
    const { canvas, dialog, media, state: { scale, x, y, left, top } } = this;
    if (media) media.style.transform = scale === 1 && !x && !y ? "" : `translate(${x}px, ${y}px) scale(${scale})`;
    const gone = Math.min(1, Math.abs(top) / innerHeight);
    if (canvas) {
      canvas.style.transform = left || top ? `translate(${left}px, ${top}px) scale(${1 - gone * .4})` : "";
      if (left) canvas.style.setProperty("--neighbor-side", left > 0 ? "-1" : "1");
    }
    dialog?.toggleAttribute("data-dismissing", top !== 0);
    const scrim = dialog?.parentElement?.previousElementSibling;
    if (scrim instanceof HTMLElement && (top || scrim.style.opacity)) {
      scrim.style.animation = "none";
      scrim.style.opacity = top ? String(Math.max(0, 1 - gone * 1.6)) : "";
    }
    const zoomed = scale > 1.01;
    if (zoomed !== this.zoomed) this.onZoom(this.zoomed = zoomed);
  }

  private stop() {
    cancelAnimationFrame(this.ticket);
    this.ticket = 0;
  }

  private animate(curves: Partial<Record<keyof State, Curve>>, landing?: () => void) {
    this.stop();
    this.landing = landing;
    const start = performance.now();
    const step = (now: number) => {
      const seconds = reduced() ? Infinity : Math.max(0, now - start) / 1000;
      const next = { ...this.state };
      let running = false;
      for (const key of ["scale", "x", "y", "left", "top"] as const) {
        const curve = curves[key];
        if (!curve) continue;
        const done = seconds >= curve.duration;
        next[key] = done ? curve.end : curve.at(seconds);
        running ||= !done;
      }
      this.state = next;
      this.render();
      if (running) this.ticket = requestAnimationFrame(step);
      else this.land();
    };
    this.ticket = requestAnimationFrame(step);
  }

  private land() {
    this.stop();
    if (this.media) this.media.style.willChange = "";
    const { landing } = this;
    this.landing = undefined;
    landing?.();
  }

  private toView({ scale, x, y }: Pick<State, "scale" | "x" | "y">) {
    const { state } = this;
    return { scale: spring(state.scale, scale), x: spring(state.x, x), y: spring(state.y, y), left: spring(state.left, 0), top: spring(state.top, 0) };
  }

  private settle(velocity: Point = { x: 0, y: 0 }) {
    const { state } = this;
    const scale = clamp(state.scale, { min: 1, max: MAX_ZOOM });
    const ranges = this.ranges(scale);
    if (scale !== state.scale) {
      const { x, y } = zoomView(state, scale, this.local(this.origin.center));
      return this.animate(this.toView({ scale, x: clamp(x, ranges.x), y: clamp(y, ranges.y) }));
    }
    this.animate({ x: glide(state.x, velocity.x, ranges.x), y: glide(state.y, velocity.y, ranges.y), left: spring(state.left, 0), top: spring(state.top, 0) });
  }

  private rebase() {
    const [first, other] = [...this.pointers.values()];
    const center = other ? { x: (first.x + other.x) / 2, y: (first.y + other.y) / 2 } : { ...first };
    this.origin = { state: this.state, center, spread: other ? Math.hypot(first.x - other.x, first.y - other.y) : 0 };
    this.samples = [];
  }

  private readonly down = (event: PointerEvent) => {
    const { target, pointerType, pointerId, clientX: x, clientY: y } = event;
    const mouse = pointerType === "mouse";
    if (!this.pointers.size) this.swallow = false;
    if (mouse && (event.button !== 0 || !this.zoomed) || !(target instanceof Element) ||
      !this.onCanvas(target) || target.closest(".videoControls, input") || this.pointers.size > 1) return;
    if (!this.pointers.size) {
      if (this.landing) {
        this.land();
        this.dialog?.setPointerCapture(pointerId);
      }
      this.caught = this.ticket !== 0;
      const { lastTap } = this;
      this.second = !mouse && !!lastTap && Math.hypot(x - lastTap.at.x, y - lastTap.at.y) < TAP_DISTANCE;
      if (this.second) {
        clearTimeout(lastTap?.timer);
        this.lastTap = undefined;
      }
      this.mode = mouse ? "pan" : undefined;
      this.measure();
    } else if (this.mode === "page" || this.mode === "dismiss") return;
    this.stop();
    this.pointers.set(pointerId, { x, y });
    if (this.pointers.size === 2) {
      this.mode = "pinch";
      this.second = false;
      this.swallow = true;
    }
    if (this.media) this.media.style.willChange = "transform";
    this.rebase();
    if (mouse) (target.closest(".mediaViewerImage") ?? target).setPointerCapture(pointerId);
  };

  private pick(dx: number, dy: number): Mode | undefined {
    if (this.state.left) return "page";
    if (this.state.top) return "dismiss";
    if (Math.hypot(dx, dy) < SLOP) return;
    if (this.second) return "drag";
    if (this.zoomed) return "pan";
    if (Math.abs(dx) <= Math.abs(dy)) return "dismiss";
    return this.actions.step ? "page" : undefined;
  }

  private readonly move = ({ pointerId, clientX, clientY, timeStamp: time }: PointerEvent) => {
    const pointer = this.pointers.get(pointerId);
    if (!pointer) return;
    pointer.x = clientX;
    pointer.y = clientY;
    const [first, other] = [...this.pointers.values()];
    const x = other ? (first.x + other.x) / 2 : first.x;
    const y = other ? (first.y + other.y) / 2 : first.y;
    if (!this.mode) {
      this.mode = this.pick(x - this.origin.center.x, y - this.origin.center.y);
      if (!this.mode) return;
      this.swallow = true;
      for (const id of this.pointers.keys()) this.dialog?.setPointerCapture(id);
      if (this.mode !== "drag") this.rebase();
    }
    this.samples.push({ x, y, time });
    this.state = this.dragged({ x, y }, other ? Math.hypot(first.x - other.x, first.y - other.y) : 0);
    this.render();
  };

  private dragged(center: Point, spread: number): State {
    const { origin, state } = this;
    const dx = center.x - origin.center.x, dy = center.y - origin.center.y;
    if (this.mode === "page") return { ...state, left: origin.state.left + dx };
    if (this.mode === "dismiss") return { ...state, left: 0, top: origin.state.top + dy };
    if (this.mode === "pan") {
      const { x, y } = this.ranges(origin.state.scale);
      return { ...state, x: resist(origin.state.x + dx, x, innerWidth), y: resist(origin.state.y + dy, y, innerHeight) };
    }
    const focus = this.local(origin.center);
    const factor = this.mode === "drag" ? 2 ** (dy / 120) : spread / Math.max(1, origin.spread);
    const scale = resistZoom(origin.state.scale * factor);
    return { ...state, ...zoomView(origin.state, scale, focus, this.mode === "pinch" ? this.local(center) : focus) };
  }

  private readonly up = (event: PointerEvent) => {
    const { pointerId, pointerType, timeStamp, clientX: x, clientY: y } = event;
    if (!this.pointers.delete(pointerId)) return;
    if (this.pointers.size) {
      this.mode = "pan";
      return this.rebase();
    }
    const { mode, samples } = this;
    this.mode = undefined;
    const speed = {
      x: swipeVelocity(samples, timeStamp),
      y: swipeVelocity(samples.map((sample) => ({ x: sample.y, time: sample.time })), timeStamp),
    };
    if (mode === "page") return this.releasePage(speed.x);
    if (mode === "dismiss") return this.releaseDismiss(speed.y);
    if (pointerType === "mouse") this.swallow = Math.hypot(x - this.origin.center.x, y - this.origin.center.y) >= CLICK_SLOP;
    else if (!mode && this.tapped({ x, y }, event.target)) return;
    this.settle(mode === "pan" && pointerType !== "mouse" ? { x: speed.x * 1000, y: speed.y * 1000 } : undefined);
  };

  private tapped(at: Point, target: EventTarget | null): boolean {
    if (!(target instanceof Element) || target !== this.dialog && !target.closest(".mediaViewerImage")) return false;
    this.swallow = true;
    if (this.second) {
      this.toggle(at.x, at.y);
      return true;
    }
    clearTimeout(this.lastTap?.timer);
    this.lastTap = undefined;
    if (this.caught) return false;
    this.lastTap = { at, timer: setTimeout(() => {
      this.lastTap = undefined;
      this.dialog?.toggleAttribute("data-bare");
    }, TAP_MS) };
    return false;
  }

  private releasePage(speed: number) {
    const { left } = this.state;
    const side = Math.sign(left) || 1;
    if (!swipeCompletes(Math.abs(left) / innerWidth, speed * side)) return this.animate({ left: spring(left, 0, speed * 1000) });
    this.animate({ left: spring(left, side * (innerWidth + PAGE_GAP), speed * 1000) }, () => flushSync(() => this.actions.step?.(side > 0 ? -1 : 1)));
  }

  private releaseDismiss(speed: number) {
    const { top } = this.state;
    const side = Math.sign(top) || 1;
    if (!swipeCompletes(2 * Math.abs(top) / innerHeight, speed * side)) return this.animate({ top: spring(top, 0, speed * 1000) });
    this.animate({ top: spring(top, side * innerHeight, speed * 1000) }, () => this.actions.close());
  }

  private readonly cancel = () => {
    if (!this.pointers.size) return;
    this.pointers.clear();
    this.mode = undefined;
    this.swallow = true;
    this.settle();
  };

  private readonly click = (event: MouseEvent) => {
    if (!this.swallow || !event.detail) return;
    this.swallow = false;
    event.preventDefault();
    event.stopPropagation();
  };

  private zoomBy(scale: number, at: Point) {
    const next = zoomView(this.state, scale, this.local(at));
    const { x, y } = this.ranges(scale);
    this.state = { ...this.state, scale, x: clamp(next.x, x), y: clamp(next.y, y) };
    this.render();
  }

  private readonly wheel = (event: WheelEvent) => {
    if (!(event.target instanceof Element) || !this.onCanvas(event.target) || event.metaKey || !event.ctrlKey && !this.zoomed) return;
    event.preventDefault();
    this.stop();
    this.measure();
    if (event.ctrlKey) {
      const factor = Math.exp(-clamp(event.deltaY, { min: -25, max: 25 }) / 100);
      return this.zoomBy(clamp(this.state.scale * factor, { min: 1, max: MAX_ZOOM }), { x: event.clientX, y: event.clientY });
    }
    const { x, y } = this.ranges(this.state.scale);
    this.state = { ...this.state, x: clamp(this.state.x - event.deltaX, x), y: clamp(this.state.y - event.deltaY, y) };
    this.render();
  };

  private readonly pinchPad = (event: Event) => {
    if (this.pointers.size || !("scale" in event)) return;
    const { type, scale, clientX, clientY } = event as PinchEvent;
    event.preventDefault();
    if (type === "gesturestart") {
      this.stop();
      this.measure();
      this.origin = { ...this.origin, state: this.state };
    } else if (type === "gesturechange") this.zoomBy(clamp(this.origin.state.scale * scale, { min: 1, max: MAX_ZOOM }), { x: clientX, y: clientY });
  };

  private readonly resize = () => {
    if (!this.pointers.size && !this.landing) {
      this.measure();
      this.settle();
    }
  };
}
