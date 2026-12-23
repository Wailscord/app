import { useEffect, useState } from "react";
import { MinusIcon, PlusSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { Button } from "./Button";
import "./stepper.css";

interface StepperProps {
  value: number;
  min: number;
  max: number;
  onChange(value: number): void;
  disabled?: boolean;
  "aria-label"?: string;
}

export function Stepper({ value, min, max, onChange, disabled, ...aria }: StepperProps) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  function choose(next: number) {
    const count = Math.min(max, Math.max(min, next));
    setText(String(count));
    if (count !== value) onChange(count);
  }
  function type(next: string) {
    if (next === "") return setText(next);
    const count = Number.parseInt(next, 10);
    if (!Number.isNaN(count)) choose(count);
  }
  const empty = text === "";
  return <div className="stepper">
    <Button variant="icon-only" size="small" icon={MinusIcon} aria-label={t("k+ohJm")} disabled={disabled || empty || value <= min} onClick={() => choose(value - 1)} />
    <input {...aria} inputMode="numeric" value={text} disabled={disabled} onChange={(event) => type(event.currentTarget.value)}
      onBlur={() => { if (empty) setText(String(value)); }} />
    <Button variant="icon-only" size="small" icon={PlusSmallIcon} aria-label={t("w8Sc4B")} disabled={disabled || empty || value >= max} onClick={() => choose(value + 1)} />
  </div>;
}
