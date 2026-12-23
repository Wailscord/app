const SLOP = 10;
const EDGE = 24;
const FLICK = 0.3;
const DISTANCE = 0.35;
const RECENT_MS = 100;

export interface TouchSample { x: number; time: number }

export function swipeAxis(x: number, y: number): "x" | "y" | undefined {
  if (Math.hypot(x, y) < SLOP) return;
  return Math.abs(x) > 1.5 * Math.abs(y) ? "x" : "y";
}

export function startsAtEdge(x: number, width: number): boolean {
  return x < EDGE || x > width - EDGE;
}

export function swipeVelocity(samples: readonly TouchSample[], now: number): number {
  const recent = samples.filter(({ time }) => now - time <= RECENT_MS);
  const first = recent.at(0);
  const last = recent.at(-1);
  return first && last && last.time > first.time ? (last.x - first.x) / (last.time - first.time) : 0;
}

export function swipeCompletes(progress: number, velocity: number): boolean {
  return Math.abs(velocity) >= FLICK ? velocity > 0 : progress >= DISTANCE;
}

export function ownsSwipe(target: Element, root: Element): boolean {
  for (let element: Element | null = target; element && element !== root; element = element.parentElement) {
    if (element.matches('input[type="range"], [role="slider"], [role="scrollbar"], video[controls], audio[controls]')) return true;
    const { overflowX, touchAction } = getComputedStyle(element);
    if (touchAction === "none") return true;
    if ((overflowX === "auto" || overflowX === "scroll") && element.scrollWidth > element.clientWidth + 1) return true;
  }
  return false;
}
