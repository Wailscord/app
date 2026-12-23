import { useState, type DragEvent, type KeyboardEvent } from "react";
import { useEscapeLayer } from "@/components/common";

interface Selection<T> { from: number; to: number; items: T[]; keyboard: boolean }

export function useBoardOrder<T>(items: T[], disabled: boolean, update: (items: T[]) => void, axis: "vertical" | "horizontal") {
  const [selection, select] = useState<Selection<T>>();
  const [nodes] = useState(() => new Map<number, HTMLButtonElement>());
  const move = !disabled && items === selection?.items ? selection : undefined;
  const enabled = !disabled && items.length > 1;
  const focus = (index: number) => requestAnimationFrame(() => nodes.get(index)?.focus());
  useEscapeLayer(() => { select(undefined); if (move) focus(move.from); }, move?.keyboard === true);

  function finish(to: number) {
    select(undefined);
    if (!move || !enabled) return;
    if (move.from !== to) {
      const next = [...items];
      next.splice(to, 0, ...next.splice(move.from, 1));
      update(next);
    }
    if (move.keyboard) focus(to);
  }
  function keyboard(event: KeyboardEvent, index: number) {
    if (!enabled) return;
    const toggle = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d";
    if (!move?.keyboard && !toggle) return;
    if (toggle || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (event.repeat) return;
      if (move) finish(move.to);
      else select({ items, from: index, to: index, keyboard: true });
      return;
    }
    if (!move) return;
    let next = move.to;
    const rtl = axis === "horizontal" && getComputedStyle(event.currentTarget).direction === "rtl";
    switch (event.key) {
      case "Home": next = 0; break;
      case "End": next = items.length - 1; break;
      case "ArrowUp": next--; break;
      case "ArrowDown": next++; break;
      case "ArrowLeft": next += rtl ? 1 : -1; break;
      case "ArrowRight": next += rtl ? -1 : 1; break;
      case "Tab": select(undefined); return;
      default: return;
    }
    event.preventDefault();
    const to = Math.max(0, Math.min(items.length - 1, next));
    select({ ...move, to });
    nodes.get(to)?.parentElement?.scrollIntoView({ block: "nearest" });
  }
  function handle(index: number) {
    return {
      ref: (node: HTMLButtonElement | null) => { if (node) nodes.set(index, node); else nodes.delete(index); },
      draggable: enabled,
      "aria-keyshortcuts": enabled ? "Control+D Meta+D" : undefined,
      "aria-pressed": enabled ? !!move?.keyboard && move.from === index : undefined,
      onKeyDown: (event: KeyboardEvent) => keyboard(event, index),
      onDragStart: (event: DragEvent) => {
        event.stopPropagation();
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("application/x-discord-board-index", String(index));
        select({ items, from: index, to: index, keyboard: false });
      },
      onDragEnd: () => select(undefined),
    };
  }
  function target(index: number) {
    return {
      "data-drag": move?.from === index ? "source" : move?.to === index ? move.from < index ? "after" : "before" : undefined,
      onDragOver: (event: DragEvent) => {
        if (!move || move.keyboard) return;
        event.preventDefault(); event.stopPropagation();
        event.dataTransfer.dropEffect = "move";
        if (move.to !== index) select({ ...move, to: index });
      },
      onDrop: (event: DragEvent) => {
        if (!move || move.keyboard) return;
        event.preventDefault(); event.stopPropagation();
        finish(index);
      },
    };
  }
  return { handle, target, focus, destination: move?.keyboard ? move.to : undefined };
}
