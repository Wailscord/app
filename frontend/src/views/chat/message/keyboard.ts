import { useSyncExternalStore } from "react";
import type { MessageKey } from "@/i18n";

export const messageShortcuts = [
  { label: "fsBWmS", next: "1oZAMF", shortcut: "E" },
  { label: "xwMqD7", next: "p4zl+q", shortcut: "Backspace" },
  { label: "CvQ18w", next: "wDVhGx", shortcut: "P" },
  { label: "lfIHs4", next: "FVI1xH", shortcut: "Plus" },
  { label: "5IEsGx", shortcut: "R" },
  { label: "zSyDdA", shortcut: "F" },
  { label: "yGLjXF", next: "nb0XvB", shortcut: "S" },
  { label: "JrGD7E", next: "AJDWNe", shortcut: "mod+C" },
  { label: "RpE9k7", next: "DFqV7a", shortcut: "alt+return" },
  { label: "rrYBEu", shortcut: "esc" },
] as const satisfies readonly { label: MessageKey; next?: MessageKey; shortcut: string }[];

type MessageKeyEvent = Pick<KeyboardEvent, "key" | "repeat" | "isComposing" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey" | "getModifierState">;

export function messageKey(event: MessageKeyEvent) {
  const { key, altKey, ctrlKey, metaKey, shiftKey } = event;
  if (event.repeat || event.isComposing || event.getModifierState("AltGraph")) return;
  if (ctrlKey || metaKey) {
    if (ctrlKey !== metaKey && !altKey && !shiftKey && key.toLowerCase() === "c") return "mod+C";
    return;
  }
  if (altKey) {
    if (!shiftKey && key === "Enter") return "alt+return";
    return;
  }
  if (key === "+") return "Plus";
  const shifted = key.toUpperCase();
  if (shiftKey) return shifted === "P" || shifted === "R" || shifted === "F" || shifted === "T" ? shifted : undefined;
  if (key === "ArrowUp" || key === "ArrowDown" || key === "Backspace") return key;
  if (key === "Escape") return "esc";
  if (key.length === 1) {
    return shifted === "T" ? "T" : messageShortcuts.find(({ shortcut }) => shortcut === shifted)?.shortcut;
  }
}

let shiftHeld = false;
const listeners = new Set<() => void>();
export function trackShiftKey(event: { shiftKey: boolean }) {
  if (event.shiftKey === shiftHeld) return;
  shiftHeld = event.shiftKey;
  for (const listener of listeners) listener();
}
function update(event: KeyboardEvent | FocusEvent) {
  trackShiftKey({ shiftKey: event instanceof KeyboardEvent && event.shiftKey });
}
function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    window.addEventListener("keydown", update);
    window.addEventListener("keyup", update);
    window.addEventListener("blur", update);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size !== 0) return;
    window.removeEventListener("keydown", update);
    window.removeEventListener("keyup", update);
    window.removeEventListener("blur", update);
  };
}
export function useShiftHeld() {
  return useSyncExternalStore(subscribe, () => shiftHeld);
}
