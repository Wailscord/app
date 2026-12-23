import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { create } from "zustand";
import { t } from "@/i18n";
import { announce } from "./announce";

export const useKeyboardDragging = create(() => false);

export interface DragStop<T> {
  element: HTMLElement;
  name: string;
  drop: T;
}

interface KeyboardDrag<T> {
  begin(row: Element): { name: string; stops: DragStop<T>[]; index: number } | undefined;
  highlight(stop?: T): void;
  drop(value: T): void;
}

export function useKeyboardDrag<T>(drag: KeyboardDrag<T>) {
  const active = useRef<() => void>(undefined);
  useEffect(() => () => active.current?.(), []);
  return function onKeyDown(event: ReactKeyboardEvent) {
    if (event.key.toLowerCase() !== "d" || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.repeat || active.current) return;
    const focused = event.target instanceof HTMLElement ? event.target : null;
    const session = focused && drag.begin(focused);
    if (!focused || !session?.stops.length) return;
    event.preventDefault();
    event.stopPropagation();
    const { stops } = session;
    const view = focused.ownerDocument.defaultView ?? window;
    let current: DragStop<T> | undefined;
    let position = session.index - 0.5;
    function finish() {
      active.current = undefined;
      useKeyboardDragging.setState(false, true);
      view.removeEventListener("keydown", onKey, true);
      view.removeEventListener("pointerdown", cancel, true);
      drag.highlight();
    }
    function cancel() {
      finish();
      announce(t("u4d/eC"));
    }
    function move(step: 1 | -1) {
      const next = Number.isInteger(position) ? position + step : position + step / 2;
      if (next < 0 || next >= stops.length) return;
      position = next;
      current = stops[next];
      current.element.scrollIntoView({ block: "nearest" });
      drag.highlight(current.drop);
      announce(current.name);
    }
    function onKey(key: KeyboardEvent) {
      const step = key.key === "ArrowDown" || key.key === "ArrowRight" ? 1 : key.key === "ArrowUp" || key.key === "ArrowLeft" ? -1 : 0;
      const release = key.key === "Enter" || key.key === " ";
      if (key.key === "Tab") return cancel();
      if (!step && !release && key.key !== "Escape") return;
      key.preventDefault();
      key.stopPropagation();
      if (step) return move(step);
      if (key.repeat) return;
      if (!release || !current) return cancel();
      const { drop } = current;
      finish();
      drag.drop(drop);
      announce(t("lMkmz7"));
    }
    active.current = finish;
    useKeyboardDragging.setState(true, true);
    view.addEventListener("keydown", onKey, true);
    view.addEventListener("pointerdown", cancel, true);
    announce(t("vHD/Je", { itemName: session.name }));
  };
}
