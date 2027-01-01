import { useEffect, useRef, useState, type CSSProperties } from "react";
import { cx } from "@/components/common";
import { t } from "@/i18n";
import { VoiceLowIcon, VoiceNormalIcon, VoiceXIcon } from "@/icons";
import { trackDrag } from "./trackDrag";
import "./volumeControl.css";

const CLOSE_DELAY = 150;

interface VolumeControlProps {
  value: number;
  max: number;
  muted: boolean;
  label: string;
  className?: string;
  buttonClassName?: string;
  onChange(value: number): void;
  onToggle(): void;
}

export function VolumeControl({ value, max, muted, label, className, buttonClassName, onChange, onToggle }: VolumeControlProps) {
  const [open, setOpen] = useState(false);
  const timer = useRef<number>(undefined);
  const dragging = useRef(false);
  const inside = useRef(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const shown = muted ? 0 : value;
  const step = max / 20;
  const Icon = !shown ? VoiceXIcon : shown < max / 2 ? VoiceLowIcon : VoiceNormalIcon;
  function show(next: boolean) {
    inside.current = next;
    window.clearTimeout(timer.current);
    if (next) setOpen(true);
    else if (!dragging.current) timer.current = window.setTimeout(() => setOpen(false), CLOSE_DELAY);
  }
  return <div className={cx("volumeControl", className)} onMouseEnter={() => show(true)} onMouseLeave={() => show(false)}
    onFocus={() => show(true)} onBlur={() => show(false)} onKeyDown={(event) => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      event.stopPropagation();
      onChange(Math.min(max, Math.max(0, value + (event.key === "ArrowUp" ? step : -step))));
    }}>
    {open && <div className="volumeControlSlider" style={{ "--volume": shown / max } as CSSProperties}>
      <div className="volumeControlBar">
        <div className="volumeControlFill" />
        <input type="range" min={0} max={max} value={shown} aria-label={label} aria-orientation="vertical" aria-valuetext={`${shown}%`}
          onPointerDown={(event) => {
            dragging.current = true;
            trackDrag(event.currentTarget, () => {
              dragging.current = false;
              if (!inside.current) show(false);
            });
          }} onChange={(event) => onChange(event.currentTarget.valueAsNumber)} />
      </div>
    </div>}
    <button type="button" className={cx("wc-focus-ring", buttonClassName)} aria-label={t("19lt24")} aria-pressed={muted} onClick={onToggle}><Icon size="md" /></button>
  </div>;
}
