import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "./cx";
import "./buttonGroup.css";

export function ButtonGroup({ fullWidth = false, className, children }: { fullWidth?: boolean; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [stacked, setStacked] = useState(false);
  useLayoutEffect(() => {
    const group = ref.current;
    if (!group || stacked) return;
    const check = () => {
      if (Array.from(group.querySelectorAll(".buttonText")).some((label) => label.scrollWidth > label.clientWidth)) setStacked(true);
    };
    const observer = new MutationObserver(check);
    check();
    observer.observe(group, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [stacked]);
  return <div ref={ref} className={cx("buttonGroup", fullWidth && "fullWidthGroup", stacked && "stacked", className)}>{children}</div>;
}
