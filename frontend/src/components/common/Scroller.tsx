import type { CSSProperties, HTMLAttributes, ReactNode, Ref } from "react";
import { cx } from "./cx";

export interface ScrollerProps extends HTMLAttributes<HTMLDivElement> {
  type?: "thin" | "auto" | "none";
  fade?: boolean;
  orientation?: "vertical" | "horizontal" | "both";
  gutter?: boolean;
  ref?: Ref<HTMLDivElement>;
  children?: ReactNode;
}

export function Scroller({ type = "thin", fade = false, orientation = "vertical", gutter = false, className, style, children, ref, ...rest }: ScrollerProps) {
  const overflow: CSSProperties =
    orientation === "vertical"
      ? { overflowX: "hidden", overflowY: "scroll" }
      : orientation === "horizontal"
        ? { overflowX: "scroll", overflowY: "hidden" }
        : { overflow: "scroll" };
  return (
    <div
      ref={ref}
      className={cx("scroller-base", `scroller-${type}`, fade && "scroller-fade", gutter && "scroller-gutter", className)}
      style={{ ...overflow, ...style }}
      {...rest}
    >
      {children}
    </div>
  );
}
