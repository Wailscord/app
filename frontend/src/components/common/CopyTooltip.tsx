import { useEffect, useRef, useState, type ReactElement } from "react";
import { t, type MessageKey } from "@/i18n";
import { Shaker } from "./Shaker";
import { Tooltip } from "./Tooltip";

const praise: MessageKey[] = ["MSaeTe", "UmrCw7", "gKE0Jq", "4DSKbi", "+8ENdT", "GlWHv8", "hIzxU9", "26uMPL", "uFs7R2", "bLXdcY", "gPg9fS"];

interface Props {
  text: string;
  value: string;
  delay?: number;
  labelChild?: boolean;
  children(copy: () => void): ReactElement;
}

export function CopyTooltip({ text, value, delay = 500, labelChild, children }: Props) {
  const [streak, setStreak] = useState(0);
  const [open, setOpen] = useState(false);
  const timers = useRef<{ close?: number; reset?: number }>({});
  useEffect(() => () => { clearTimeout(timers.current.close); clearTimeout(timers.current.reset); }, []);
  async function copy() {
    try { await navigator.clipboard.writeText(value); }
    catch (error) { console.error("clipboard write failed", error); return; }
    clearTimeout(timers.current.close);
    clearTimeout(timers.current.reset);
    if (!open) setStreak(streak + 1);
    setOpen(true);
    timers.current = { close: window.setTimeout(() => setOpen(false), 1000), reset: window.setTimeout(() => setStreak(0), 2000) };
  }
  const label = open ? <Shaker shaking={streak >= praise.length - 1}>{t(praise[Math.min(Math.max(streak, 1), praise.length) - 1])}</Shaker> : text;
  return <Tooltip text={label} color={open ? "green" : "primary"} delay={delay} forceOpen={open} hideOnClick={false} labelChild={labelChild}>
    {children(() => void copy())}
  </Tooltip>;
}
