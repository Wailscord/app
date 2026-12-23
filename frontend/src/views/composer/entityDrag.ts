import { useEffect, useState, type RefObject } from "react";
import type { DropItem } from "@/extensions/api";
import { applyHooks, useHasHook } from "@/extensions/hooks";
import { snowflake } from "@/utils/snowflake";
import { insertComposerText } from "./store";

const mime = "application/x-wailscord-entity";
const rows = "[data-user-id],[data-channel-row],[data-rail-item]";

function draggedRow(event: Event): { row: HTMLElement; item: DropItem } | undefined {
  const row = event.target instanceof Element ? event.target.closest<HTMLElement>(rows) : null;
  if (!row) return;
  const { userId, channelRow, railItem } = row.dataset;
  const id = userId ?? channelRow ?? railItem;
  if (!id || !snowflake(id)) return;
  return { row, item: { kind: userId ? "user" : channelRow ? "channel" : "guild", id } };
}

let restore: (() => void) | undefined;

function allowDrag(event: PointerEvent) {
  restore?.();
  if (event.button !== 0 || event.pointerType !== "mouse") return;
  const found = draggedRow(event);
  if (!found) return;
  const changed: [HTMLElement, string | null][] = [];
  const set = (element: HTMLElement, value: string) => {
    changed.push([element, element.getAttribute("draggable")]);
    element.setAttribute("draggable", value);
  };
  if (event.target instanceof HTMLImageElement && event.target !== found.row) set(event.target, "false");
  if (!(event.target as Element).closest("[draggable=true]")) set(found.row, "true");
  restore = () => {
    restore = undefined;
    for (const [element, value] of changed) {
      if (value == null) element.removeAttribute("draggable");
      else element.setAttribute("draggable", value);
    }
  };
}

function describe(event: DragEvent) {
  const found = draggedRow(event);
  if (found) event.dataTransfer?.setData(mime, JSON.stringify(found.item));
}

function watchSources(signal: AbortSignal) {
  const options = { capture: true, signal };
  const end = () => restore?.();
  document.addEventListener("pointerdown", allowDrag, options);
  document.addEventListener("pointerup", end, options);
  document.addEventListener("dragstart", describe, options);
  document.addEventListener("dragend", end, options);
  signal.addEventListener("abort", end);
}

async function insertDropped(channelId: string, item: DropItem) {
  const text = await applyHooks("composer.drop", undefined, { channelId, item });
  if (text) insertComposerText({ channelId, plainText: text });
}

export function useEntityDrop(form: RefObject<HTMLElement | null>, enabled: boolean, channelId: string) {
  const active = useHasHook("composer.drop") && enabled;
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    const target = form.current?.parentElement;
    if (!active || !target) return;
    const controller = new AbortController();
    const { signal } = controller;
    watchSources(signal);
    const accepts = (event: DragEvent) => event.dataTransfer?.types.includes(mime) === true;
    target.addEventListener("dragover", (event) => {
      if (!accepts(event) || !event.dataTransfer) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = event.dataTransfer.effectAllowed === "move" ? "move" : "copy";
      setDragging(true);
    }, { signal });
    target.addEventListener("dragleave", (event) => {
      if (!(event.relatedTarget instanceof Node && target.contains(event.relatedTarget))) setDragging(false);
    }, { signal });
    target.addEventListener("drop", (event) => {
      setDragging(false);
      if (!accepts(event)) return;
      event.preventDefault();
      event.stopPropagation();
      void insertDropped(channelId, JSON.parse(event.dataTransfer?.getData(mime) ?? "") as DropItem);
    }, { signal });
    return () => {
      controller.abort();
      setDragging(false);
    };
  }, [form, active, channelId]);
  return dragging;
}
