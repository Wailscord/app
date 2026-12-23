import { useEffect, useReducer, useRef } from "react";

const MAX_DELAY = 2_147_483_647;

export function useDeadline(at: number) {
  const passed = useRef<number>(undefined);
  const [revision, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!Number.isFinite(at) || passed.current === at) return;
    const timer = window.setTimeout(() => {
      if (Date.now() >= at) passed.current = at;
      tick();
    }, Math.min(MAX_DELAY, Math.max(0, at - Date.now())));
    return () => clearTimeout(timer);
  }, [at, revision]);
}
