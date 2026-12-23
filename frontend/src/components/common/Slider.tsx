import { useEffect, useEffectEvent, useRef, useState, type CSSProperties } from "react";
import { cx } from "./cx";
import "./slider.css";

export interface SliderProps {
  value: number;
  onChange: (value: number) => void;
  onChangeEnd?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  mini?: boolean;
  "aria-label"?: string;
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

export function Slider({ value, onChange, onChangeEnd, min = 0, max = 100, step = 1, disabled = false, mini = false, className, ...aria }: SliderProps) {
  const pct = max === min ? 0 : ((value - min) / (max - min)) * 100;
  const input = useRef<HTMLInputElement>(null);
  const end = useEffectEvent((next: number) => onChangeEnd?.(next));
  useEffect(() => {
    const node = input.current;
    const release = () => { if (node) end(node.valueAsNumber); };
    node?.addEventListener("change", release);
    return () => node?.removeEventListener("change", release);
  }, []);
  return (
    <div className={cx("slider", mini && "mini", disabled && "disabled", className)} style={{ "--slider-fill": `${pct}%` } as CSSProperties}>
      <input
        ref={input}
        type="range"
        className="sliderInput"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={aria["aria-label"]}
        aria-valuetext={aria["aria-valuetext"]}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
      />
    </div>
  );
}
