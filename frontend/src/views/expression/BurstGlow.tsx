import { useEffect, useState } from "react";
import { useReducedMotion } from "@/components/common/useReducedMotion";

export function useBurstGlow(burst: boolean) {
  const reduced = useReducedMotion();
  const [shown, show] = useState(burst);
  if (burst && !shown) show(true);
  const closing = shown && !burst && !reduced;
  useEffect(() => {
    if (burst) return;
    const timer = setTimeout(() => show(false), 300);
    return () => clearTimeout(timer);
  }, [burst]);
  return burst ? "on" : closing ? "closing" : undefined;
}

export function BurstGlow() {
  return <>
    <div className="burstGlowBack" aria-hidden><span /></div>
    <div className="burstGlowFront" aria-hidden>
      <div className="burstRim"><span /><span /></div>
      <div className="burstPulse"><span /><span /></div>
    </div>
  </>;
}
