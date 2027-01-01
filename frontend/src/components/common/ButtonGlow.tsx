import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import { mountGlow } from "./glowPlayer";
import { useReducedMotion } from "./useReducedMotion";

export function ButtonGlow({ settle }: { settle: boolean }) {
  const backdrop = useRef<HTMLCanvasElement>(null), hover = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const still = useReducedMotion();
  const light = useSyncExternalStore(subscribeAppearance, getEffectiveTheme, () => "dark") === "light";
  useEffect(() => {
    const canvas = backdrop.current, button = canvas?.closest("button");
    if (!canvas || !button || !globalThis.IntersectionObserver || !globalThis.ResizeObserver) return;
    const unmount = mountGlow({ button, backdrop: canvas, hover: hover.current, light, still, settle, onReady: () => setReady(true) });
    return () => { setReady(false); unmount(); };
  }, [light, still, settle]);
  return <span className="expressiveGlow" data-ready={ready || undefined} aria-hidden>
    <canvas ref={backdrop} className="expressiveBackdrop" tabIndex={-1} />
    {!still && <canvas ref={hover} className="expressiveHover" tabIndex={-1} />}
  </span>;
}
