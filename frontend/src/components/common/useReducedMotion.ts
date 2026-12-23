import { useLocalPrefs } from "@/views/settings/prefs";
import { useState, useEffect } from "react";

export function useReducedMotion(): boolean {
  const reduced = useLocalPrefs((state) => state.reducedMotion);
  const sync = useLocalPrefs((state) => state.syncReducedMotion);
  const [systemReduced, setSystemReduced] = useState(
    () =>
      globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ??
      false,
  );
  useEffect(() => {
    if (!sync) return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => setSystemReduced(media.matches);
    change();
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, [sync]);
  return sync ? systemReduced : reduced;
}
