import { useEffect, useRef, type ReactNode } from "react";

const SIZE = 180, THRESHOLD = 48;
const EASING = [[0, 0], [.19, .262], [.34, .459], [.47, .618], [.57, .722], [.65, .806], [.73, .874], [.8, .925], [.86, .958], [.91, .979], [.95, .992], [.98, .998], [1, 1]];

export function fadeMask(top: number, bottom: number, height: number) {
  if (top <= 0 && bottom <= 0) return "";
  const edge = (distance: number, place: (position: number) => number) => {
    if (distance <= 0) return [];
    const base = 1 - Math.min(THRESHOLD, distance) / THRESHOLD;
    return EASING.map(([position, alpha]) => `rgb(0 0 0 / ${base + alpha * (1 - base)}) ${place(position).toFixed(2)}px`);
  };
  const stops = [...edge(top, (position) => position * SIZE), ...edge(bottom, (position) => height - position * SIZE).reverse()];
  return `linear-gradient(${stops.join(",")})`;
}

export function FadingScroller({ className, children }: { className: string; children: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = scroller.current;
    if (!element || !content.current) return;
    const update = () => {
      element.style.maskImage = fadeMask(element.scrollTop, element.scrollHeight - element.clientHeight - Math.ceil(element.scrollTop), element.clientHeight);
    };
    const observer = new ResizeObserver(update);
    observer.observe(element);
    observer.observe(content.current);
    element.addEventListener("scroll", update, { passive: true });
    return () => { observer.disconnect(); element.removeEventListener("scroll", update); };
  }, []);
  return <div ref={scroller} className={className}><div ref={content}>{children}</div></div>;
}
