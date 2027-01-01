import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { usePickerRedesign } from "./pickerRedesign";

export type FoldPhase = "opening" | "closing" | "closed";

const EASE = "cubic-bezier(.22, 1, .36, 1)";
const FAST = "cubic-bezier(.3, .7, .4, 1)";
const WAIT = 300;

interface Before {
  id: string;
  next?: string;
  nextTop: number;
  height: number;
  closing: boolean;
  at: number;
}

interface Fold {
  isOpen(id: string): boolean;
  setOpen(id: string, open: boolean): void;
}

function shift(element: Element) {
  const { transform } = getComputedStyle(element);
  return transform === "none" ? 0 : new DOMMatrixReadOnly(transform).m42;
}

const restingTop = (element: Element) => element.getBoundingClientRect().top - shift(element);
const sectionsOf = (scroller: HTMLElement | null) => Array.from(scroller?.querySelectorAll<HTMLElement>("[data-fold]") ?? []);

function slide(element: Element, distance: number, closing: boolean, running: Map<Element, Animation>) {
  const length = Math.abs(distance);
  const from = distance + shift(element);
  running.get(element)?.cancel();
  running.set(element, element.animate([{ transform: `translateY(${from}px)` }, { transform: "none" }], {
    duration: closing ? Math.min(150 + Math.max(length - 100, 0) / 4, 160) : 250, easing: closing && length > 300 ? FAST : EASE, fill: "backwards",
  }));
}

function slideFollowing(scroller: HTMLElement, before: Before, running: Map<Element, Animation>) {
  const sections = sectionsOf(scroller);
  const index = sections.findIndex((section) => section.dataset.fold === before.id);
  const next = before.next === undefined ? undefined : sections.find((section) => section.dataset.fold === before.next);
  const moved = next ? restingTop(next) - before.nextTop : scroller.scrollHeight - before.height;
  if (!moved || index < 0) return false;
  const distance = Math.max(-scroller.clientHeight, Math.min(scroller.clientHeight, -moved));
  for (const element of [...sections[index].querySelectorAll(":scope > [data-fold-end]"), ...sections.slice(index + 1)]) {
    slide(element, distance, before.closing, running);
  }
  const gap = distance + (next ? shift(next) : 0);
  sections[index].animate([{ "--picker-slide-gap": `${gap}px` }, { "--picker-slide-gap": "0px" }], { duration: before.closing ? 160 : 250, easing: EASE, fill: "backwards" });
  return true;
}

export function useFoldMotion(scroller: RefObject<HTMLElement | null>, fold: Fold) {
  const enabled = usePickerRedesign().enabled;
  const reduced = useReducedMotion();
  const [phases, setPhases] = useState<ReadonlyMap<string, FoldPhase>>(new Map());
  const timers = useRef(new Map<string, number>());
  const running = useRef(new Map<Element, Animation>());
  const pending = useRef<Before>(undefined);
  const latest = useRef(fold);
  const closing = useRef<string[]>([]);

  function enter(id: string, phase: FoldPhase | undefined, duration = 0, done?: () => void) {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setPhases((current) => {
      const next = new Map(current);
      if (phase) next.set(id, phase);
      else next.delete(id);
      return next;
    });
    if (phase) timers.current.set(id, window.setTimeout(done ?? (() => enter(id, undefined)), duration));
  }

  function measure(id: string, closing: boolean) {
    const list = scroller.current;
    if (!list) return;
    const sections = sectionsOf(list);
    const next = sections[sections.findIndex((section) => section.dataset.fold === id) + 1];
    pending.current = { id, closing, next: next?.dataset.fold, nextTop: next ? restingTop(next) : 0, height: list.scrollHeight, at: performance.now() };
  }

  function collapse(id: string) {
    const list = scroller.current, section = sectionsOf(list).find((item) => item.dataset.fold === id);
    measure(id, true);
    const hidden = list && section ? section.getBoundingClientRect().top - list.getBoundingClientRect().top : 0;
    if (list && hidden < -1) list.scrollTop += hidden;
    latest.current.setOpen(id, false);
  }

  function toggle(id: string) {
    const phase = phases.get(id);
    if (phase === "closing") return enter(id, "opening", 370);
    const open = fold.isOpen(id);
    if (!enabled || reduced) return fold.setOpen(id, !open);
    if (!open) {
      measure(id, false);
      enter(id, "opening", 370);
      return fold.setOpen(id, true);
    }
    enter(id, "closing", 100, () => {
      collapse(id);
      enter(id, "closed", 190);
    });
  }

  useLayoutEffect(() => {
    latest.current = fold;
    closing.current = [...phases].filter(([, phase]) => phase === "closing").map(([id]) => id);
    const before = pending.current, list = scroller.current;
    if (before && list && (slideFollowing(list, before, running.current) || performance.now() - before.at > WAIT)) pending.current = undefined;
  });

  useEffect(() => {
    const live = timers.current, animations = running.current;
    return () => {
      for (const timer of live.values()) clearTimeout(timer);
      for (const animation of animations.values()) animation.cancel();
      for (const id of closing.current) latest.current.setOpen(id, false);
    };
  }, []);

  return { toggle, phase: (id: string) => phases.get(id), isOpen: (id: string) => fold.isOpen(id) && phases.get(id) !== "closing" };
}
