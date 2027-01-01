import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { t } from "@/i18n";
import { RotateIcon } from "@/icons";
import type { ClipTrack } from "./editing";

const corners = ["topStart", "topEnd", "bottomEnd", "bottomStart"] as const;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const degrees = (value: number) => ((value + 180) % 360 + 360) % 360 - 180;

type Mode = "move" | "scale" | "rotate";
interface Drag { mode: Mode; x: number; y: number; grabX: number; grabY: number; distance: number; angle: number; track: ClipTrack }

interface Props {
  track: ClipTrack;
  image?: HTMLImageElement;
  selected: boolean;
  select(): void;
  change(track: ClipTrack): void;
}

function trackStyle(track: ClipTrack, image?: HTMLImageElement): CSSProperties {
  return {
    left: `${track.x * 100}%`, top: `${track.y * 100}%`, transform: `translate(-50%, -50%) rotate(${track.rotation}deg)`,
    ...(track.type === "text" ? { fontSize: `${track.fontSize * 100}cqh` } :
      { width: `${track.width * 100}cqw`, aspectRatio: image ? `${image.naturalWidth} / ${image.naturalHeight}` : undefined }),
  };
}

function dragged({ mode, track, x, y, grabX, grabY, distance, angle }: Drag, clientX: number, clientY: number, box: DOMRect): ClipTrack {
  if (mode === "move") return { ...track, x: clamp((clientX - box.left) / box.width - grabX, 0, 1), y: clamp((clientY - box.top) / box.height - grabY, 0, 1) };
  if (mode === "rotate") return { ...track, rotation: degrees(track.rotation + Math.atan2(clientY - y, clientX - x) * 180 / Math.PI - angle) };
  if (track.type !== "image" || !distance) return track;
  return { ...track, width: clamp(track.width * Math.hypot(clientX - x, clientY - y) / distance, 0.02, 1) };
}

export function ClipOverlay({ track, image, selected, select, change }: Props) {
  const box = useRef<HTMLDivElement>(null), drag = useRef<Drag>(undefined);
  function start(event: PointerEvent, mode: Mode) {
    const frame = box.current?.parentElement?.getBoundingClientRect();
    if (!frame || event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    select();
    box.current?.focus({ preventScroll: true });
    box.current?.setPointerCapture(event.pointerId);
    const x = frame.left + track.x * frame.width, y = frame.top + track.y * frame.height;
    drag.current = { mode, track, x, y, grabX: (event.clientX - frame.left) / frame.width - track.x, grabY: (event.clientY - frame.top) / frame.height - track.y,
      distance: Math.hypot(event.clientX - x, event.clientY - y), angle: Math.atan2(event.clientY - y, event.clientX - x) * 180 / Math.PI };
  }
  function move(event: PointerEvent) {
    const frame = box.current?.parentElement?.getBoundingClientRect();
    if (drag.current && frame) change(dragged(drag.current, event.clientX, event.clientY, frame));
  }
  function key(event: KeyboardEvent) {
    const sides: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const side = sides[event.key];
    if (!side || (event.altKey && !side[0])) return;
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? 0.05 : 0.01;
    change(event.altKey ? { ...track, rotation: degrees(track.rotation + 15 * side[0]) } :
      { ...track, x: clamp(track.x + side[0] * step, 0, 1), y: clamp(track.y + side[1] * step, 0, 1) });
  }
  return <div ref={box} className="clipTrackBox" role="button" tabIndex={0} data-selected={selected} style={trackStyle(track, image)}
    aria-label={track.type === "text" ? t("EDmwVf", { text: track.text }) : t("lZuIri", { fileName: track.fileName ?? t("heHHUW") })}
    aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight" onClick={(event) => { event.stopPropagation(); select(); }}
    onPointerDown={(event) => start(event, "move")} onPointerMove={move} onLostPointerCapture={() => { drag.current = undefined; }} onKeyDown={key}>
    {track.type === "text" && <span>{track.text}</span>}
    {selected && <>
      <div aria-hidden className="clipRotateStem" />
      <div aria-hidden className="clipRotate" onPointerDown={(event) => start(event, "rotate")}><RotateIcon size="xxs" color="currentColor" /></div>
      {track.type === "image" && corners.map((corner) => <div aria-hidden key={corner} className="clipScale" data-corner={corner} onPointerDown={(event) => start(event, "scale")} />)}
    </>}
  </div>;
}
