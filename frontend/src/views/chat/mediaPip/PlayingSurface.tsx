import { useLayoutEffect, useState } from "react";
import { useStore } from "zustand";
import { inlineVisible } from "./geometry";
import { FloatingPlayer } from "./FloatingPlayer";
import { movePlayer, type Session } from "./session";
import { useReadable } from "./source";

function scroller(slot: Element) {
  for (let p = slot.parentElement; p; p = p.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  }
}

function useVisibility(session: Session, target: HTMLElement | null, retained: boolean) {
  const [floating, float] = useState(!target);
  useLayoutEffect(() => {
    if (!target?.isConnected) { float(true); return; }
    const list = scroller(target);
    const controller = new AbortController();
    let pending = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function measure() {
      pending = 0;
      if (timer || document.fullscreenElement || !target?.isConnected || controller.signal.aborted) return;
      const viewport = list?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight);
      float(!inlineVisible(!retained, target.getBoundingClientRect(), viewport));
    }
    function schedule() { if (!pending) pending = requestAnimationFrame(measure); }
    function settle() {
      clearTimeout(timer);
      timer = setTimeout(() => { timer = undefined; schedule(); }, 500);
    }
    const observer = new ResizeObserver(schedule);
    observer.observe(target);
    if (list) observer.observe(list);
    const intersection = new IntersectionObserver(schedule, { threshold: [0, 0.5, 1] });
    intersection.observe(target);
    (list ?? window).addEventListener("scroll", schedule, controller);
    window.addEventListener("resize", settle, controller);
    document.addEventListener("fullscreenchange", settle, controller);
    measure();
    return () => {
      controller.abort();
      clearTimeout(timer);
      cancelAnimationFrame(pending);
      observer.disconnect();
      intersection.disconnect();
    };
  }, [session, target, retained]);
  return floating;
}

export function PlayingSurface({ session }: { session: Session }) {
  const { target, retained, origin, audio, frame, aspect } = useStore(session.store);
  const allowed = useReadable(origin);
  const floating = useVisibility(session, target, retained);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    if (!allowed) { session.close(); return; }
    if (target && !floating && target.contains(session.node)) {
      const size = target.offsetHeight;
      if (size) {
        if (audio) setHeight(size);
        target.style.minHeight = `${size}px`;
        if (!audio && !target.closest(".mosaicItem")) target.style.width = `${target.offsetWidth}px`;
      }
    }
    if (floating !== retained) session.store.setState({ retained: floating });
    if (!floating && target?.isConnected && !movePlayer(session.node, target)) session.close();
  }, [session, allowed, target, retained, audio, floating]);
  useLayoutEffect(() => () => {
    if (target) { target.style.minHeight = ""; target.style.width = ""; }
  }, [target]);
  if (!allowed || !floating) return null;
  const video = session.node.querySelector("video");
  const ratio = video?.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : aspect;
  return <FloatingPlayer session={session} frame={frame} aspect={ratio} height={audio ? Math.max(height, 48) : undefined} />;
}
