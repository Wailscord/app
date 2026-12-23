import { Fragment, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Layer, useLayerAnchor } from "@/components/common/layer/Layer";
import { AngleBracketsIcon, BoldIcon, EyeIcon, ItalicIcon, QuoteIcon, StrikethroughIcon, UnderlineIcon } from "@/icons";
import { t } from "@/i18n";
import { selectionRange } from "./dom";
import { activeFormats, type Format } from "./formatting";
import "./formatToolbar.css";

const buttons = [
  ["bold", "XI2CUr", BoldIcon],
  ["italics", "a96YKu", ItalicIcon],
  ["underline", "PdIYwI", UnderlineIcon],
  ["strikethrough", "63uDvE", StrikethroughIcon],
  ["blockQuote", "svB7eY", QuoteIcon],
  ["inlineCode", "iBerkZ", AngleBracketsIcon],
  ["spoiler", "F+x38C", EyeIcon],
] as const;

interface ToolbarSelection {
  left: number;
  top: number;
  offsets: [number, number];
}

function selectedText(editor: HTMLElement, range: Range, offsets: [number, number]): ToolbarSelection | null {
  const bounds = range.getBoundingClientRect();
  const container = editor.closest(".scrollableContainer") ?? editor;
  const clip = container.getBoundingClientRect();
  const scroller = container.closest(".scroller-base")?.getBoundingClientRect();
  const top = Math.max(bounds.top, clip.top, scroller?.top ?? 0);
  const bottom = Math.min(bounds.bottom, clip.bottom, scroller?.bottom ?? editor.ownerDocument.documentElement.clientHeight);
  if (bottom <= top) return null;
  const edge = range.cloneRange();
  edge.collapse(true);
  const start = edge.getBoundingClientRect();
  edge.setStart(range.endContainer, range.endOffset);
  edge.collapse(true);
  const end = edge.getBoundingClientRect();
  const left = start.height && end.height && start.left !== end.left
    ? (start.left + end.left) / 2
    : bounds.left + bounds.width / 2;
  return { left, top, offsets };
}

interface FormatToolbarProps {
  root: RefObject<HTMLDivElement | null>;
  value: string;
  onFormat: (format: Format) => void;
}

function useToolbarSelection(root: FormatToolbarProps["root"], value: string) {
  const [selection, setSelection] = useState<ToolbarSelection | null>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const refresh = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    const container = root.current?.parentElement;
    if (!container) return;
    const doc = container.ownerDocument;
    const view = doc.defaultView ?? window;
    let controller: AbortController | undefined;
    let timer: number | undefined;
    function stop() {
      controller?.abort();
      view.clearTimeout(timer);
      refresh.current = null;
    }
    function close() {
      stop();
      setSelection(null);
    }
    function begin(event: MouseEvent) {
      const editor = root.current;
      if (event.button !== 0 || !editor?.isContentEditable || !editor.contains(event.target as Node)) return;
      controller = new AbortController();
      const { signal } = controller;
      const update = () => {
        const selection = doc.getSelection();
        if (doc.activeElement !== editor || !selection || selection.isCollapsed) return close();
        const offsets = selectionRange(editor);
        if (!offsets || offsets[0] === offsets[1]) return close();
        setSelection(selectedText(editor, selection.getRangeAt(0), offsets));
      };
      doc.addEventListener("mouseup", (up) => {
        if (up.button !== 0) return close();
        timer = view.setTimeout(() => {
          refresh.current = update;
          doc.addEventListener("selectionchange", update, { signal });
          doc.addEventListener("scroll", (e) => {
            if (e.target instanceof view.Node && e.target.contains(editor)) update();
          }, { capture: true, signal });
          view.addEventListener("resize", update, { signal });
          update();
        }, 100);
      }, { once: true, capture: true, signal });
      doc.addEventListener("mousedown", (down) => {
        if (!toolbar.current?.contains(down.target as Node)) close();
      }, { capture: true, signal });
      doc.addEventListener("keydown", close, { capture: true, signal });
      editor.addEventListener("blur", close, { signal });
      view.addEventListener("blur", close, { signal });
      view.addEventListener("focus", close, { signal });
    }
    container.addEventListener("mousedown", begin);
    return () => {
      container.removeEventListener("mousedown", begin);
      stop();
    };
  }, [root]);

  useLayoutEffect(() => {
    if (!refresh.current) return;
    const frame = requestAnimationFrame(() => refresh.current?.());
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return { toolbar, selection };
}

export function FormatToolbar({ root, value, onFormat }: FormatToolbarProps) {
  const { toolbar, selection } = useToolbarSelection(root, value);
  useLayerAnchor(toolbar, root, selection != null);
  if (selection == null) return null;
  const active = activeFormats(value, ...selection.offsets);
  return (
    <Layer>
      <div
        ref={toolbar}
        id="slate-toolbar"
        role="toolbar"
        className="layer formatToolbar"
        style={{ left: selection.left, top: selection.top }}
        onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
        onMouseUp={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        {buttons.map(([format, label, Icon]) => (
          <Fragment key={format}>
            {format === "blockQuote" && <div className="formatDivider" />}
            <button type="button" aria-label={t(label)} aria-pressed={active.has(format)} onClick={() => onFormat(format)}>
              <Icon size="refresh_sm" />
            </button>
          </Fragment>
        ))}
      </div>
    </Layer>
  );
}
