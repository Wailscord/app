import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { cx } from "./cx";
import "./tooltip.css";
import "./slider.css";

export interface SliderMark {
  value: number;
  label?: string;
}

export interface SliderProps {
  value: number;
  onChange: (value: number) => void;
  onChangeEnd?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  mini?: boolean;
  marks?: readonly SliderMark[];
  snapToMarks?: boolean;
  defaultMark?: number;
  formatValue?: (value: number) => string;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-valuetext"?: string;
  className?: string;
}

export function useSettledChange(value: number, change: (value: number) => void, wait = Infinity) {
  const [moved, setMoved] = useState<number>();
  const timer = useRef<number>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return {
    value: moved ?? value,
    onChange(next: number) {
      setMoved(next);
      clearTimeout(timer.current);
      if (Number.isFinite(wait)) timer.current = window.setTimeout(change, wait, next);
    },
    onChangeEnd(next: number) {
      clearTimeout(timer.current);
      setMoved(undefined);
      if (next !== value) change(next);
    },
  };
}

function nearestMark(marks: readonly SliderMark[], value: number) {
  let nearest = 0;
  for (let i = 1; i < marks.length; i++) if (Math.abs(marks[i].value - value) < Math.abs(marks[nearest].value - value)) nearest = i;
  return nearest;
}

function markAfterKey(key: string, rtl: boolean, index: number, last: number): number | undefined {
  const page = Math.max(1, Math.round((last + 1) / 10));
  const forward = rtl ? -1 : 1;
  switch (key) {
    case "ArrowRight": return index + forward;
    case "ArrowLeft": return index - forward;
    case "ArrowUp": return index + 1;
    case "ArrowDown": return index - 1;
    case "PageUp": return index + page;
    case "PageDown": return index - page;
    case "Home": return 0;
    case "End": return last;
  }
}

function SliderBubble({ children }: { children: string }) {
  return <div className="sliderBubble tooltip tooltipTop tooltipPrimary">
    <div className="tooltipPointer tooltipPointerBg" />
    <div className="tooltipPointer" />
    <div className="tooltipContent">{children}</div>
  </div>;
}

export function Slider({ value, onChange, onChangeEnd, min = 0, max = 100, step = 1, disabled = false, mini = false, marks = [], snapToMarks = false, defaultMark, formatValue, className, ...aria }: SliderProps) {
  const snaps = snapToMarks && marks.length > 1;
  const place = (v: number) => max === min ? 0 : Math.min(Math.max((v - min) / (max - min) * 100, 0), 100);
  const input = useRef<HTMLInputElement>(null);
  const grabber = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const snap = (v: number) => snaps ? marks[nearestMark(marks, v)].value : v;
  const shown = snap(value);
  const text = formatValue?.(shown) ?? aria["aria-valuetext"];
  const end = useEffectEvent((next: number) => onChangeEnd?.(snap(next)));
  useEffect(() => {
    const node = input.current;
    const release = () => { if (node) end(node.valueAsNumber); };
    node?.addEventListener("change", release);
    return () => node?.removeEventListener("change", release);
  }, []);
  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!snaps) return;
    const last = marks.length - 1;
    const index = markAfterKey(event.key, event.currentTarget.matches(":dir(rtl)"), nearestMark(marks, value), last);
    if (index == null) return;
    event.preventDefault();
    const next = marks[Math.min(Math.max(index, 0), last)].value;
    if (next === value) return;
    onChange(next);
    onChangeEnd?.(next);
  }
  function pointerMove(event: PointerEvent) {
    const rect = grabber.current?.getBoundingClientRect();
    if (rect) setNear(event.clientX >= rect.left && event.clientX <= rect.right);
  }
  return (
    <div className={cx("slider", mini && "mini", marks.length > 0 && "hasMarks", disabled && "disabled", className)}
      onPointerMove={pointerMove} onPointerLeave={() => setNear(false)}>
      <div className="sliderTrack" aria-hidden>
        {marks.map((mark) => <div key={mark.value} className={cx("sliderMark", mark.value === defaultMark && "sliderMarkDefault")} style={{ insetInlineStart: `${place(mark.value)}%` }}>
          <div className="sliderMarkValue">{mark.label}</div>
          {mark.label != null && <div className="sliderMarkDash" />}
        </div>)}
      </div>
      <div className="sliderBar"><div className="sliderBarFill" style={{ width: `${place(shown)}%` }} /></div>
      <input
        ref={input}
        id={aria.id}
        type="range"
        className="sliderInput"
        min={min}
        max={max}
        step={snaps ? "any" : step}
        value={shown}
        disabled={disabled}
        aria-label={aria["aria-label"]}
        aria-labelledby={aria["aria-labelledby"]}
        aria-describedby={aria["aria-describedby"]}
        aria-valuetext={text}
        onKeyDown={keyDown}
        onChange={(e) => {
          const next = snap(Number(e.currentTarget.value));
          if (!snaps || next !== value) onChange(next);
        }}
      />
      <div className="sliderTrack" aria-hidden>
        <div ref={grabber} className={cx("sliderGrabber", near && "near")} style={{ insetInlineStart: `${place(shown)}%` }}>
          {!snaps && !mini && text != null && <SliderBubble>{text}</SliderBubble>}
        </div>
      </div>
    </div>
  );
}
