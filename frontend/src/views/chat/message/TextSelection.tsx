import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { create } from "zustand";
import { Layer, useEscapeLayer, type MenuEntry } from "@/components/common";
import { t } from "@/i18n";
import { LettersIcon } from "@/icons";
import { selectAllText, selectBetween, selectedRange, textEdges, textPointAt, type TextEdges, type TextPoint } from "./textRange";
import "./textSelection.css";

const HANDLE = 22;
const BAR = 44;
const GAP = 8;

const useSelecting = create<{ content?: HTMLElement }>(() => ({}));

export function endTextSelection() { useSelecting.setState({ content: undefined }); }

export function messageTextElement(messageId: string): HTMLElement | null | undefined {
  const content = document.getElementById(`message-content-${messageId}`);
  return content?.textContent ? content : document.getElementById(`message-accessories-${messageId}`)
    ?.querySelector<HTMLElement>(".forwardedContent > .markup, .isComponentsV2");
}

export function selectTextItem(content: HTMLElement | null | undefined): MenuEntry[] {
  return content?.textContent ? [{ type: "item", id: "select-text", label: "Select Text", icon: LettersIcon,
    action: () => useSelecting.setState({ content }) }] : [];
}

interface Placement extends TextEdges { clip: DOMRect }

function useTextSelection(content: HTMLElement, layer: RefObject<HTMLDivElement | null>) {
  const [placement, setPlacement] = useState<Placement>();
  useEffect(() => {
    const update = () => {
      const range = selectedRange(content);
      if (!range) return endTextSelection();
      const edges = textEdges(range);
      const clip = (content.closest(".scroller-base") ?? document.documentElement).getBoundingClientRect();
      setPlacement(edges && { ...edges, clip });
    };
    const inside = ({ target }: Event) => target instanceof Node && !!layer.current?.contains(target);
    const controller = new AbortController();
    const { signal } = controller;
    content.dataset.selecting = "";
    selectAllText(content);
    content.addEventListener("selectstart", (event) => event.preventDefault(), { signal });
    document.addEventListener("selectionchange", update, { signal });
    window.addEventListener("resize", update, { signal });
    window.addEventListener("scroll", update, { capture: true, passive: true, signal });
    window.addEventListener("contextmenu", (event) => {
      if (inside(event)) event.preventDefault();
      else endTextSelection();
    }, { capture: true, signal });
    window.addEventListener("click", (event) => {
      if (inside(event)) return;
      event.preventDefault();
      event.stopPropagation();
      endTextSelection();
    }, { capture: true, signal });
    const observer = new ResizeObserver(update);
    observer.observe(content);
    return () => {
      controller.abort();
      observer.disconnect();
      delete content.dataset.selecting;
      if (selectedRange(content)) document.getSelection()?.removeAllRanges();
    };
  }, [content, layer]);
  return placement;
}

function barTop({ start, end, clip }: Placement): number {
  const above = start.top - BAR - GAP;
  const below = end.bottom + HANDLE + GAP;
  const top = above >= clip.top ? above : below + BAR <= clip.bottom ? below : clip.top;
  return Math.max(clip.top + GAP, Math.min(top, clip.bottom - BAR - GAP));
}

function TextSelection({ content }: { content: HTMLElement }) {
  const layer = useRef<HTMLDivElement>(null);
  const placement = useTextSelection(content, layer);
  const [held, setHeld] = useState<{ x: number; y: number; anchor: TextPoint }>();
  useEscapeLayer(endTextSelection);
  const grab = (event: PointerEvent, end: boolean) => {
    const range = selectedRange(content);
    if (!range || !placement) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const edge = end ? placement.end : placement.start;
    setHeld({ x: edge.x - event.clientX, y: (edge.top + edge.bottom) / 2 - event.clientY,
      anchor: end ? [range.startContainer, range.startOffset] : [range.endContainer, range.endOffset] });
  };
  const drag = (event: PointerEvent) => {
    const point = held && textPointAt(content, event.clientX + held.x, event.clientY + held.y);
    if (point) selectBetween(held.anchor, point);
  };
  const handle = ({ clip, ...edges }: Placement, end: boolean) => {
    const { x, bottom, rtl } = end ? edges.end : edges.start;
    const right = end === rtl ? x < HANDLE : x + HANDLE <= window.innerWidth;
    return <div className="textSelectionHandle" data-side={right ? "right" : "left"}
      style={{ left: x, top: bottom, visibility: held || bottom > clip.top && bottom <= clip.bottom ? undefined : "hidden" }}
      onPointerDown={(event) => grab(event, end)} onPointerMove={drag} onLostPointerCapture={() => setHeld(undefined)} />;
  };
  return <Layer><div ref={layer} className="textSelection" data-held={!!held} onMouseDown={(event) => event.preventDefault()}>
    {placement && <>
      {handle(placement, false)}
      {handle(placement, true)}
      {!held && <div className="textSelectionBar" role="toolbar" style={{ left: (placement.clip.left + placement.clip.right) / 2, top: barTop(placement) }}>
        <button type="button" onClick={() => { document.execCommand("copy"); endTextSelection(); }}>{t("OpuAlK")}</button>
        <button type="button" onClick={() => selectAllText(content)}>{t("mKxGpP")}</button>
      </div>}
    </>}
  </div></Layer>;
}

export function TextSelectionHost() {
  const content = useSelecting((state) => state.content);
  return content ? <TextSelection content={content} /> : null;
}
