import { useEffect, useRef, useState } from "react";

export type ToggleAnimation = "animateIn" | "animateOut" | null;

export function useToggleAnimation(on: boolean | undefined): ToggleAnimation {
  const [anim, setAnim] = useState<ToggleAnimation>(null);
  const previous = useRef(on);
  useEffect(() => {
    if (previous.current === on) return;
    previous.current = on;
    setAnim(on ? "animateIn" : "animateOut");
  }, [on]);
  return anim;
}
