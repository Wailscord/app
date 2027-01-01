import { useLayoutEffect, useState, type RefObject } from "react";

const TIMEOUT = 2000;

export function useCallIdle(ref: RefObject<HTMLElement | null>, enabled: boolean) {
  const [idle, setIdle] = useState(false);
  useLayoutEffect(() => {
    const node = ref.current;
    const view = node?.ownerDocument.defaultView;
    if (!enabled || !node || !view) return setIdle(false);
    const events = new AbortController();
    const options = { signal: events.signal, passive: true };
    let timer: number;
    function active() {
      setIdle(false);
      view?.clearTimeout(timer);
      timer = view?.setTimeout(() => setIdle(true), TIMEOUT) ?? 0;
    }
    active();
    for (const type of ["pointermove", "pointerdown", "keydown"]) node.addEventListener(type, active, options);
    node.addEventListener("pointerleave", () => setIdle(true), options);
    return () => {
      view.clearTimeout(timer);
      events.abort();
    };
  }, [ref, enabled]);
  return enabled && idle;
}
