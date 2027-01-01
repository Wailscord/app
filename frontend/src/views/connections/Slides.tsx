import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { springAnimation, springEasing } from "@/components/common";
import "./slides.css";

const spring = { mass: 1, tension: 300, friction: 28, clamp: true };
const { duration, easing } = springEasing(spring);

interface Leaving { key: number; forward: boolean; content: ReactNode }

export function Slides({ step, children }: { step: number; children: ReactNode }) {
  const current = useRef<HTMLDivElement>(null);
  const shown = useRef<{ step: number; content: ReactNode }>(undefined);
  const [active, setActive] = useState(step);
  const [leaving, setLeaving] = useState<Leaving>();
  const [height, setHeight] = useState<number>();
  if (active !== step) {
    setActive(step);
    setLeaving({ key: active, forward: step > active, content: shown.current?.content });
  }
  useLayoutEffect(() => { shown.current = { step, content: children }; });
  useLayoutEffect(() => {
    const slide = current.current;
    if (!slide) return;
    if (leaving) slide.closest<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
    const observer = new ResizeObserver(() => setHeight(slide.offsetHeight));
    observer.observe(slide);
    return () => observer.disconnect();
  }, [step]);
  const direction = leaving?.forward ? "forward" : "back";
  return <div className="slides" style={{ height, transition: leaving && `height ${duration}ms ${easing}` }}>
    {leaving && leaving.key !== step && <div key={leaving.key} className="slide" inert style={{ animation: springAnimation(`slide-out-${direction}`, spring) }}
      onAnimationEnd={(event) => { if (event.target === event.currentTarget) setLeaving((last) => last && { ...last, content: null }); }}>{leaving.content}</div>}
    <div key={step} ref={current} className="slide" style={{ animation: leaving && springAnimation(`slide-in-${direction}`, spring) }}>{children}</div>
  </div>;
}
