import type { Slide } from "./slide";
import { swipeAxis, swipeCompletes, swipeVelocity, type TouchSample } from "./swipe";

export interface SwipeTarget {
  slide: Slide;
  home: 0 | 1;
  sign: 1 | -1;
  size: number;
  finish(target: 0 | 1, velocity: number): void;
}

interface Options {
  axis: "x" | "y";
  blocked(target: Element): boolean;
  pick(target: Element, delta: number): SwipeTarget | undefined;
}

export function trackSwipes(root: HTMLElement, { axis, blocked, pick }: Options): () => void {
  let start: { x: number; y: number; target: Element; blocked?: boolean } | undefined;
  let drag: { by: SwipeTarget; origin: number; shown: number; samples: TouchSample[] } | undefined;

  function cancel() {
    const by = drag?.by;
    start = drag = undefined;
    by?.finish(by.home, 0);
  }
  function begin({ touches, target }: TouchEvent) {
    if (touches.length !== 1 || !(target instanceof Element)) return cancel();
    start = { x: touches[0].clientX, y: touches[0].clientY, target };
  }
  function lock(event: TouchEvent, x: number, y: number) {
    if (!start) return;
    const moved = swipeAxis(x - start.x, y - start.y);
    if (moved && moved !== axis || !event.cancelable || (start.blocked ??= blocked(start.target))) return void (start = undefined);
    if (!moved) return axis === "x" ? event.preventDefault() : undefined;
    const by = pick(start.target, axis === "x" ? x - start.x : y - start.y);
    if (!by) return void (start = undefined);
    drag = { by, origin: axis === "x" ? x : y, shown: by.slide.position(), samples: [] };
  }
  function move(event: TouchEvent) {
    if (!start) return;
    const [{ clientX: x, clientY: y }] = event.touches;
    if (!drag) lock(event, x, y);
    if (!drag) return;
    event.preventDefault();
    const { by, origin, shown, samples } = drag;
    const at = axis === "x" ? x : y;
    samples.push({ x: at, time: event.timeStamp });
    by.slide.place(Math.min(1, Math.max(0, shown + (at - origin) * by.sign / by.size)));
  }
  function end({ timeStamp }: TouchEvent) {
    const current = drag;
    start = drag = undefined;
    if (!current) return;
    const { by, samples } = current;
    const velocity = swipeVelocity(samples, timeStamp) * by.sign;
    const toward = by.home ? -1 : 1;
    const complete = swipeCompletes(toward * (by.slide.position() - by.home), toward * velocity);
    by.finish(complete === (by.home === 0) ? 1 : 0, velocity * 1000 / by.size);
  }

  const controller = new AbortController();
  const { signal } = controller;
  root.addEventListener("touchstart", begin, { passive: true, signal });
  root.addEventListener("touchmove", move, { passive: false, signal });
  root.addEventListener("touchend", end, { signal });
  root.addEventListener("touchcancel", cancel, { signal });
  root.addEventListener("contextmenu", cancel, { capture: true, signal });
  return () => {
    cancel();
    controller.abort();
  };
}
