import { useEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Button, cx, Text } from "@/components/common";
import { announce } from "@/components/common/announce";
import { useKeyboardDrag } from "@/components/common/keyboardDrag";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { CircleInformationIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { emojiImageURL } from "@/markdown";
import { emojiURL } from "@/utils";
import { EmojiCell, type EmojiCellProps } from "./EmojiCell";
import { emojiName, favoriteKey, type PickerEmoji } from "./emojiData";
import type { GridSize } from "./emojiGrid";
import { setPickerPrefs } from "./pickerRedesign";
import { moveFavoriteEmoji } from "./pickerSettings";
import { dragPoint, dragTo, indexAt, previewIndex, trackDrag, useReorder, type ReorderBlock } from "./reorder";
import "./favoriteReorder.css";

export interface FavoriteGrid {
  emojis: PickerEmoji[];
  count: number;
  columns: number;
  size: GridSize;
  scroller: HTMLElement | null;
  reveal(index: number): void;
}

const EDGE = 24;
const largeImage = (emoji: PickerEmoji) => emoji.type === "custom" ? emojiURL(emoji.id, emoji.animated, 96) : emojiImageURL(emoji.surrogates);

function drop({ emojis }: FavoriteGrid) {
  const { drag } = useReorder.getState();
  if (!drag || drag.from === drag.to) return;
  const moved = emojis.at(drag.from), target = emojis.at(drag.to);
  if (moved && target) moveFavoriteEmoji(favoriteKey(moved), favoriteKey(target));
}

const stop = () => useReorder.setState({ drag: undefined });

function useShift(index: number, { columns, size }: FavoriteGrid) {
  const preview = useReorder(({ drag }) => drag ? previewIndex(index, drag) : -1);
  const own = useReorder(({ drag }) => drag?.from === index);
  const [last, setLast] = useState<{ preview: number; run: number; wrapFrom?: number }>({ preview, run: 0 });
  const row = (at: number) => Math.floor(at / columns);
  if (last.preview !== preview) {
    const wraps = preview >= 0 && last.preview >= 0 && !own && row(preview) !== row(last.preview);
    setLast({ preview, run: last.run + Number(wraps), wrapFrom: wraps ? last.preview : undefined });
  }
  if (preview < 0) return;
  const direction = document.dir === "rtl" ? -1 : 1;
  const x = (at: number) => `${(at % columns - index % columns) * size.pitch * direction}px`;
  const y = (at: number) => `${(row(at) - row(index)) * size.pitch}px`;
  const { wrapFrom, run } = last;
  const style: CSSProperties & Record<`--${string}`, string> = { transform: `translate(${x(preview)}, ${y(preview)})` };
  if (wrapFrom !== undefined) {
    style["--wrap-from-x"] = x(wrapFrom);
    style["--wrap-from-y"] = y(wrapFrom);
    style["--wrap-to-x"] = x(preview);
    style["--wrap-to-y"] = y(preview);
    style["--wrap-exit"] = `${(preview > wrapFrom ? 0.5 : -0.5) * size.pitch * direction}px`;
  }
  return { style, className: cx("emojiCellShifting", wrapFrom !== undefined && (run % 2 ? "emojiCellWrapping" : "emojiCellWrappingBack")) };
}

function merge(base: HTMLAttributes<HTMLElement> | undefined, shift: ReturnType<typeof useShift>): HTMLAttributes<HTMLElement> | undefined {
  return shift ? { ...base, className: cx(base?.className, shift.className), style: { ...base?.style, ...shift.style } } : base;
}

export function FavoriteCell({ index, grid, ...cell }: EmojiCellProps & { index: number; grid: FavoriteGrid }) {
  const shift = useShift(index, grid);
  const held = useReorder(({ drag }) => drag?.from === index ? drag.image ? "carried" : "held" : undefined);
  const dragging = useReorder(({ drag }) => !!drag);
  function begin(event: PointerEvent<HTMLElement>) {
    const section = event.currentTarget.closest("[data-fold]");
    if (!section) return;
    const { count, columns, size } = grid;
    function aim() {
      if (!section) return;
      const { x, y } = dragPoint, box = section.getBoundingClientRect();
      dragTo(indexAt(document.dir === "rtl" ? box.right - x : x - box.left, y - box.top, { ...size, columns, count }) ?? index, count);
    }
    trackDrag(event, {
      start() {
        dragPoint.aim = aim;
        useReorder.setState({ drag: { from: index, to: index, image: largeImage(cell.emoji) } });
      },
      move(x, y) {
        dragPoint.x = x;
        dragPoint.y = y;
        aim();
      },
      end(dropped) {
        if (dropped) drop(grid);
        stop();
      },
    });
  }
  return <EmojiCell {...cell} hint={cell.hint && !dragging} drag={held} attributes={{ ...merge(cell.attributes, shift), onPointerDown: begin }} />;
}

export function BlockedCell({ reason, ...cell }: EmojiCellProps & { reason: ReorderBlock }) {
  const [shaking, shake] = useState(false);
  useEffect(() => {
    if (!shaking) return;
    const timer = setTimeout(() => shake(false), 400);
    return () => clearTimeout(timer);
  }, [shaking]);
  function begin(event: PointerEvent<HTMLElement>) {
    if (event.pointerType === "touch" && reason === "outside") return;
    let told = false;
    trackDrag(event, { move() {
      if (told) return;
      told = true;
      shake(true);
      useReorder.setState({ blocked: { reason } });
    } });
  }
  return <EmojiCell {...cell} drag={shaking ? "shaking" : undefined} attributes={{ ...cell.attributes, onPointerDown: begin }} />;
}

export function useFavoriteKeys(grid: FavoriteGrid | undefined, index: number | undefined) {
  return useKeyboardDrag<number>({
    begin(element) {
      if (!grid || index === undefined || index >= grid.count || !(element instanceof HTMLElement)) return;
      const named = grid.emojis.slice(0, grid.count).map((emoji, drop) => ({ element, name: emojiName(emoji), drop }));
      return { name: named[index].name, stops: named, index };
    },
    highlight(to) {
      if (to === undefined || index === undefined) return stop();
      useReorder.setState({ drag: { from: index, to } });
      grid?.reveal(to);
    },
    drop(to) {
      if (!grid || index === undefined) return;
      useReorder.setState({ drag: { from: index, to } });
      drop(grid);
      stop();
    },
  });
}

function scrollNearEdge(scroller: HTMLElement | null) {
  if (!scroller) return;
  const { top, bottom } = scroller.getBoundingClientRect();
  const step = dragPoint.y > bottom - EDGE ? 6 : dragPoint.y < top + EDGE ? -6 : 0;
  if (!step) return;
  scroller.scrollTop += step;
  dragPoint.aim();
}

export function DragPreview({ scroller }: { scroller: HTMLElement | null }) {
  const image = useReorder(({ drag }) => drag?.image);
  const reduced = useReducedMotion();
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => stop, []);
  useEffect(() => {
    if (!scroller) return;
    const ready = () => undefined;
    scroller.addEventListener("touchmove", ready, { passive: false });
    return () => scroller.removeEventListener("touchmove", ready);
  }, [scroller]);
  useEffect(() => {
    if (!image) return;
    let frame = 0, angle = 0, lean = 0, last = dragPoint.x, movedAt = performance.now();
    function draw(now: number) {
      frame = requestAnimationFrame(draw);
      scrollNearEdge(scroller);
      if (!reduced) {
        if (dragPoint.x !== last) {
          lean = Math.max(-26, Math.min(26, (dragPoint.x - last) * 2));
          movedAt = now;
          last = dragPoint.x;
        } else if (now - movedAt > 80) lean = 0;
        angle += (lean - angle) * 0.18;
      }
      if (layer.current) layer.current.style.transform = `translate3d(${dragPoint.x}px, ${dragPoint.y - dragPoint.raised}px, 0) translate(-50%, -50%) rotate(${angle}deg)`;
    }
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [image, scroller, reduced]);
  return image && createPortal(<div ref={layer} className="emojiDragPreview" aria-hidden
    style={{ transform: `translate3d(${dragPoint.x}px, ${dragPoint.y - dragPoint.raised}px, 0) translate(-50%, -50%)` }}><img src={image} alt="" /></div>, document.body);
}

const hide = () => useReorder.setState({ blocked: undefined });

export function ReorderNotice() {
  const blocked = useReorder((state) => state.blocked);
  const [reason, setReason] = useState<ReorderBlock>("outside");
  if (blocked && blocked.reason !== reason) setReason(blocked.reason);
  const message = t(reason === "sort" ? "zkXn2B" : "jRSNUe");
  useEffect(() => hide, []);
  useEffect(() => {
    if (!blocked) return;
    announce(message, "polite");
    const timer = setTimeout(hide, 5000);
    return () => clearTimeout(timer);
  }, [blocked, message]);
  return <div className="reorderNotice" data-hidden={!blocked} inert={!blocked}><div><div className="reorderNoticeBox">
    <div className="reorderNoticeText">
      <CircleInformationIcon size="xs" color="var(--icon-feedback-info)" />
      <Text variant="body-sm/normal" color="text-strong">{message}</Text>
    </div>
    {reason === "sort" && <Button size="small" variant="secondary" onClick={() => {
      setPickerPrefs({ sort: "default" });
      hide();
    }}>{t("4w8hVb")}</Button>}
    <button type="button" className="reorderNoticeClose wc-focus-ring" aria-label={t("WAI6xu")} onClick={hide}><XSmallIcon size="xs" color="currentColor" /></button>
  </div></div></div>;
}
