import { useEffect, useRef, type ReactNode, type RefObject } from "react";

export function useShake(ref: RefObject<HTMLElement | null>, shaking: boolean, intensity = 5) {
  const strength = useRef(intensity);
  useEffect(() => { strength.current = intensity; }, [intensity]);
  useEffect(() => {
    const node = ref.current;
    if (!shaking || !node) return;
    let frame = 0, draw = true;
    const offset = () => (Math.random() * 2 - 1) * strength.current;
    const animate = () => {
      const still = document.documentElement.classList.contains("reduce-motion");
      if (draw) node.style.transform = still ? "" : `translate3d(${offset()}px,${offset()}px,0)`;
      draw = !draw;
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => { cancelAnimationFrame(frame); node.style.transform = ""; };
  }, [ref, shaking]);
}

export function Shaker({ shaking, intensity, className, children }: { shaking: boolean; intensity?: number; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useShake(ref, shaking, intensity);
  return <div ref={ref} className={className}>{children}</div>;
}
