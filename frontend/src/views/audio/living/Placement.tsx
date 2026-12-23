import { createContext, useContext, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { useEscapeLayer } from "@/components/common";
import { t } from "@/i18n";
import { RoomArt } from "./RoomArt";
import type { Position } from "./scene";

export const pinStyle = ({ x, y }: Position) => ({ left: `${x}%`, top: `${y}%` });

export function Pin() {
  return <RoomArt className="livingPin" art="47695e10ca39ef7c0be8615e52696aa347758d47e623683147aa8e3b7ade0873.png" />;
}

type Target = (at: Position, label: string) => {
  "aria-label": string;
  "aria-describedby": string;
  onFocus(): void;
  onClick(event: MouseEvent): void;
};
const Targets = createContext<Target | null>(null);
export function useNoteTargets() { return useContext(Targets); }

const clamp = (n: number) => Math.min(100, Math.max(0, n));
function pointer(node: HTMLElement, x: number, y: number) {
  const box = node.getBoundingClientRect();
  return { x: clamp((x - box.left) * 100 / box.width), y: clamp((y - box.top) * 100 / box.height) };
}

function offset() {
  const shift = Math.random() * 10 - 5;
  return Math.random() < 0.5 ? { x: 5, y: shift } : { x: shift, y: -5 };
}

function PointerCover({ place, keyboard }: { place(at: Position): void; keyboard(): void }) {
  const ghost = useRef<HTMLDivElement>(null);
  return <div className="livingPlacement" tabIndex={-1} ref={node => { node?.focus({ preventScroll: true }); }}
    onKeyDown={event => {
      if (event.key === "Tab") { event.preventDefault(); keyboard(); }
    }} onPointerMove={event => {
      if (ghost.current) Object.assign(ghost.current.style, pinStyle(pointer(event.currentTarget, event.clientX, event.clientY)));
    }} onClick={event => {
      event.stopPropagation();
      if (event.isTrusted) place(pointer(event.currentTarget, event.clientX, event.clientY));
    }}>
    <div className="livingGhost" ref={ghost}><Pin /></div>
  </div>;
}

type Mode = "pointer" | "keyboard";
export type Draft = Mode | Position | null;

interface PlacementProps {
  mode: Mode | null;
  pad: RefObject<HTMLButtonElement | null>;
  set(value: Draft): void;
  children: ReactNode;
}

const selector = "button[aria-describedby]:enabled";
export function Placement({ mode, pad, set, children }: PlacementProps) {
  const area = useRef<HTMLDivElement>(null);
  const id = useId();
  const [notice, announce] = useState("");
  const [preview, show] = useState<Position>();
  const keyboard = mode === "keyboard";
  const delta = useMemo(() => keyboard ? offset() : null, [keyboard]);
  useEscapeLayer(() => {
    set(null);
    announce(t("bUGP71"));
    pad.current?.focus();
  }, !!mode);
  useLayoutEffect(() => {
    if (mode) announce("");
    if (keyboard) area.current?.querySelector<HTMLButtonElement>(selector)?.focus({ preventScroll: true });
    else show(undefined);
  }, [mode]);
  const target: Target | null = !delta ? null : (at, label) => {
    const position = { x: clamp(at.x + delta.x), y: clamp(at.y + delta.y) };
    return {
      "aria-label": t("NBm6jz", { targetLabel: label }), "aria-describedby": id,
      onFocus: () => show(position),
      onClick: event => { if (event.isTrusted) set(position); },
    };
  };
  return <div ref={area} onKeyDown={keyboard ? event => {
    if (event.key !== "Tab") return;
    const nodes = event.currentTarget.querySelectorAll<HTMLButtonElement>(selector);
    const first = nodes[0], last = nodes.item(nodes.length - 1);
    if (event.target !== (event.shiftKey ? first : last)) return;
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus({ preventScroll: true });
  } : undefined}>
    <div className="hiddenVisually" role="alert">{notice}</div>
    <Targets value={target}>{children}</Targets>
    {mode === "pointer" && <PointerCover keyboard={() => set("keyboard")} place={set} />}
    {keyboard && <>
      <div id={id} className="livingInstructions body-sm/medium">{t("xyO7AD")}</div>
      {preview && <div className="livingGhost" style={pinStyle(preview)}><Pin /></div>}
    </>}
  </div>;
}
