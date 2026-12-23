import { useEffect, useRef, useState } from "react";
import { cx } from "./cx";
import "./text.css";
import "./switch.css";

export interface SwitchProps {
  checked: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  className?: string;
}

export function Switch({ checked, onChange, disabled = false, id, className, ...aria }: SwitchProps) {
  const [pressed, setPressed] = useState(false);
  const [travel, setTravel] = useState<"on" | "off" | null>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setTravel(checked ? "on" : "off");
    const t = window.setTimeout(() => setTravel(null), 300);
    return () => clearTimeout(t);
  }, [checked]);
  return (
    <label
      className={cx("switchContainer", className)}
      data-disabled={disabled || undefined}
      onPointerDown={() => setPressed(!disabled)}
      onPointerUp={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
    >
      <div
        className={cx("switchIndicator", checked && "checked", pressed && "pressed", travel != null && `travel-${travel}`)}
        data-size="md"
        data-mana-component="switch"
      >
        <svg className="switchThumb" viewBox="0 0 24 24" preserveAspectRatio="xMidYMin meet" aria-hidden>
          <rect className="switchThumbRect" x="4" y="4" width="16" height="16" rx="8" />
          <path className="switchThumbIcon" transform="translate(4 4)" fill="none" strokeWidth="1.8"
            d={checked ? "M3.9 8.2 6.3 10.6 12.1 4.8" : "M4.75 4.75 11.25 11.25 M11.25 4.75 4.75 11.25"} />
        </svg>
      </div>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="hiddenVisually"
        checked={checked}
        disabled={disabled}
        aria-checked={checked}
        onChange={(e) => onChange?.(e.currentTarget.checked)}
        {...aria}
      />
    </label>
  );
}
