import { useState, type ReactNode } from "react";
import { cx } from "@/components/common";
import { Scroller, type ScrollerProps } from "@/components/common/Scroller";
import "./modalList.css";

export function ModalList({ overlay, className, onScroll, children, ...rest }: ScrollerProps & { overlay?: ReactNode }) {
  const [scrolled, setScrolled] = useState(false);
  return <div className="modalListFrame" data-scrolled={scrolled}>
    <Scroller type="auto" {...rest} className={cx("modalList", className)} onScroll={(event) => {
      onScroll?.(event);
      setScrolled(event.currentTarget.scrollTop > 12);
    }}>{children}</Scroller>
    {overlay}
  </div>;
}
