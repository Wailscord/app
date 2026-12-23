import { useLayoutEffect, useRef, useState, type FocusEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { isMac } from "@/keybinds";
import { moveTab, type ChannelTab } from "@/router/channelTabs";

const duration = 150;
const item = "[data-channel-tab-id]";

export function focusCurrent(strip: HTMLElement) {
  strip.querySelector<HTMLElement>('[aria-current="page"]')?.focus();
}

interface Position { node: HTMLElement; left: number; width: number }
interface Drag { move(x: number): void; finish(commit: boolean): Position[] }

function measure(list: HTMLElement): Position[] {
  const origin = list.getBoundingClientRect().left - list.scrollLeft;
  return Array.from(list.querySelectorAll<HTMLElement>(item), (node) => {
    const { left, width } = node.getBoundingClientRect();
    return { node, left: left - origin, width };
  });
}

function freezeWidths(strip: HTMLElement, list: HTMLElement, reduced: boolean) {
  const controller = new AbortController();
  const { signal } = controller;
  for (const { node, width } of measure(list)) node.style.setProperty("--tab-width", `${width}px`);
  function release(animate = false) {
    controller.abort();
    const before = measure(list);
    for (const { node } of before) node.style.removeProperty("--tab-width");
    if (!animate || reduced) return;
    const after = measure(list);
    for (const [index, { node, width }] of before.entries()) {
      const end = after[index].width;
      if (Math.abs(width - end) < 0.5) continue;
      node.animate([width, end].map((w) => ({ flex: `0 0 ${w}px`, maxWidth: `${w}px` })), { duration, easing: "ease-out" });
    }
  }
  window.addEventListener("mousemove", ({ clientX: x, clientY: y }) => {
    const rect = strip.getBoundingClientRect();
    if (x < rect.left - 32 || x > rect.right + 32 || y < rect.top - 32 || y > rect.bottom + 32) release(true);
  }, { signal });
  window.addEventListener("resize", () => release(), { signal });
  window.addEventListener("blur", () => release(true), { signal });
  return (animate?: boolean) => { if (!signal.aborted) release(animate); };
}

function dragTabs(list: HTMLElement, target: HTMLElement, startX: number, reduced: boolean): Drag {
  const slots = measure(list);
  const from = slots.findIndex(({ node }) => node === target);
  const source = slots[from];
  const sign = getComputedStyle(list).direction === "rtl" ? -1 : 1;
  const gap = Number.parseFloat(getComputedStyle(list).columnGap);
  const group = slots.filter(({ node }) => node.dataset.pinned === target.dataset.pinned);
  const min = Math.min(...group.map(({ left }) => left)) - source.left;
  const max = Math.max(...group.map(({ left, width }) => left + width)) - source.left - source.width;
  const startScroll = list.scrollLeft;
  const bounds = list.getBoundingClientRect();
  let to = from;
  let frame = 0;
  target.classList.add("ct_dragging");
  function move(x: number) {
    cancelAnimationFrame(frame);
    const dx = Math.max(min, Math.min(max, x - startX + list.scrollLeft - startScroll));
    target.style.transform = `translateX(${dx}px)`;
    const edge = dx < 0 ? source.left + dx : source.left + source.width + dx;
    let next = from;
    for (const { node, left, width } of group) {
      if (node === target) continue;
      const crossed = dx < 0 ? left < source.left && left + width / 2 > edge : left > source.left && left + width / 2 < edge;
      if (crossed) next += sign * Math.sign(dx);
    }
    if (next !== to) {
      to = next;
      for (const [index, { node }] of slots.entries()) {
        if (index === from) continue;
        const step = index > from && index <= to ? -1 : index < from && index >= to ? 1 : 0;
        if (!reduced) node.style.transition = `transform ${duration}ms ease-out`;
        node.style.transform = step ? `translateX(${step * sign * (source.width + gap)}px)` : "";
      }
    }
    const delta = x < bounds.left + 24 ? -8 : x > bounds.right - 24 ? 8 : 0;
    if (delta) frame = requestAnimationFrame(() => {
      const before = list.scrollLeft;
      list.scrollLeft += delta;
      if (list.scrollLeft !== before) move(x);
    });
  }
  function finish(commit: boolean) {
    cancelAnimationFrame(frame);
    const positions = measure(list);
    for (const { node } of slots) {
      node.style.transition = "";
      node.style.transform = "";
    }
    target.classList.remove("ct_dragging");
    const id = target.dataset.channelTabId;
    if (commit && id && from !== to) moveTab(id, to);
    return positions;
  }
  return { move, finish };
}

interface Slot { tab: ChannelTab; animation?: "enter" | "exit" }

export function useTabLayout(tabs: ChannelTab[], activeId: string | null) {
  const reduced = useReducedMotion();
  const strip = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const release = useRef<((animate?: boolean) => void) | undefined>(undefined);
  const positions = useRef<Position[]>([]);
  const keyboard = useRef(false);
  const focused = useRef<string | undefined>(undefined);
  const [shown, setShown] = useState(() => ({ tabs, slots: tabs.map<Slot>((tab) => ({ tab })) }));
  if (shown.tabs !== tabs) {
    const slots = tabs.map<Slot>((tab) => ({ tab, animation: reduced ? undefined :
      shown.slots.find((s) => s.tab.id === tab.id && s.animation !== "exit") ? undefined : "enter" }));
    if (!reduced) shown.slots.forEach(({ tab }, index) => {
      if (!tabs.some((next) => next.id === tab.id)) slots.splice(index, 0, { tab, animation: "exit" });
    });
    setShown({ tabs, slots });
  }
  const { slots } = shown;
  const order = slots.map(({ tab, animation }) => `${tab.id}:${tab.pinned}:${animation ?? ""}`).join(",");
  const closing = slots.some((s) => s.animation === "exit");
  const animating = closing || slots.some((s) => s.animation === "enter");
  const { beginDrag, dragging } = useTabDrag(list, positions, order, reduced, animating || tabs.length === 1);
  useLayoutEffect(() => {
    const root = strip.current, row = list.current;
    if (!root || !row) return;
    if (focused.current && !tabs.some((tab) => tab.id === focused.current)) {
      focused.current = undefined;
      if (root.contains(document.activeElement) || document.activeElement === document.body) focusCurrent(root);
    }
    if (animating) {
      if (closing && root.matches(":hover")) {
        release.current?.();
        release.current = freezeWidths(root, row, reduced);
      } else if (!closing) release.current?.();
      const end = () => setShown((s) => ({ tabs: s.tabs, slots: s.tabs.map((tab) => ({ tab })) }));
      if (reduced) return end();
      const timer = setTimeout(end, duration);
      return () => clearTimeout(timer);
    }
  }, [order, reduced]);

  useLayoutEffect(() => {
    const previous = positions.current;
    if (!list.current) return;
    const next = measure(list.current);
    positions.current = next;
    if (reduced || animating || dragging || previous.length !== next.length) return;
    for (const { node, left } of next) {
      const before = previous.find((entry) => entry.node === node);
      if (before && Math.abs(before.left - left) > 0.5) {
        node.animate([{ transform: `translateX(${before.left - left}px)` }, { transform: "none" }], { duration, easing: "ease-out" });
      }
    }
  }, [order, reduced, dragging]);

  useLayoutEffect(() => {
    if (dragging || closing) return;
    const row = list.current;
    if (!row) return;
    const show = () => row.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
    show();
    const observer = new ResizeObserver(show);
    observer.observe(row);
    return () => observer.disconnect();
  }, [activeId, order, dragging]);
  useLayoutEffect(() => () => release.current?.(), []);

  function onFocus(e: FocusEvent<HTMLDivElement>) {
    if (!e.currentTarget.contains(e.target)) return;
    keyboard.current = e.target.matches(":focus-visible");
    focused.current = e.target.closest<HTMLElement>(item)?.dataset.channelTabId;
    if (keyboard.current) e.target.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function onBlur(e: FocusEvent<HTMLDivElement>) {
    if (!e.currentTarget.contains(e.target) || e.currentTarget.contains(e.relatedTarget)) return;
    if (e.relatedTarget != null) focused.current = undefined;
    if (keyboard.current) release.current?.(true);
  }
  return { strip, list, slots, beginDrag, dragging, onFocus, onBlur };
}

function useTabDrag(list: RefObject<HTMLDivElement | null>, positions: RefObject<Position[]>, order: string, reduced: boolean, disabled: boolean) {
  const [dragging, setDragging] = useState(false);
  const cancelDrag = useRef<(() => void) | undefined>(undefined);
  useLayoutEffect(() => () => cancelDrag.current?.(), [order]);
  function beginDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || (isMac && event.ctrlKey) || disabled) return;
    cancelDrag.current?.();
    const { pointerId, clientX, clientY } = event;
    const target = event.currentTarget.closest<HTMLElement>(item);
    const row = list.current;
    if (!target || !row) return;
    const controller = new AbortController();
    const { signal } = controller;
    let drag: Drag | undefined;
    function end(commit: boolean) {
      controller.abort();
      cancelDrag.current = undefined;
      if (!drag) return;
      positions.current = drag.finish(commit);
      setDragging(false);
    }
    cancelDrag.current = () => end(false);
    window.addEventListener("pointermove", (e) => {
      if (e.pointerId !== pointerId) return;
      if (!(e.buttons & 1)) return end(false);
      if (!drag) {
        if (Math.hypot(e.clientX - clientX, e.clientY - clientY) < 3) return;
        target.setPointerCapture(pointerId);
        drag = dragTabs(row, target, clientX, reduced);
        setDragging(true);
      }
      e.preventDefault();
      drag.move(e.clientX);
    }, { signal });
    window.addEventListener("pointerup", (e) => { if (e.pointerId === pointerId) end(e.button === 0); }, { signal });
    for (const type of ["lostpointercapture", "pointercancel"] as const) {
      window.addEventListener(type, (e) => { if (e.pointerId === pointerId) end(false); }, { signal });
    }
    window.addEventListener("blur", cancelDrag.current, { signal });
    window.addEventListener("resize", cancelDrag.current, { signal });
  }
  return { beginDrag, dragging };
}
