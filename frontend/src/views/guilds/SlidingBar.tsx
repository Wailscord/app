import { useState, type ReactNode } from "react";
import { cx } from "@/components/common";

interface SlidingBarProps {
  target: HTMLElement | null;
  bottom?: boolean;
  className?: string;
  label?: string;
  children: (mentions: boolean) => ReactNode;
}

export function SlidingBar({ target, bottom = false, className, label, children }: SlidingBarProps) {
  const [last, setLast] = useState(target);
  if (target && target !== last) setLast(target);
  if (!last) return null;
  const mentions = Number(last.dataset.mentions) > 0;
  return <button type="button" className={cx("ubar_slide", className)} data-side={bottom ? "bottom" : "top"} data-hidden={!target || undefined}
    aria-hidden={!target} tabIndex={target ? undefined : -1} aria-label={label}
    onClick={() => target?.scrollIntoView({ block: "center", behavior: "smooth" })}>{children(mentions)}</button>;
}
