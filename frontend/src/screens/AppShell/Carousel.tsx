import { Children, useEffect, useRef, useState, type ReactNode } from "react";
import { Button, cx } from "@/components/common";
import { t } from "@/i18n";
import { ArrowLargeLeftIcon, ArrowLargeRightIcon } from "@/icons";
import "./carousel.css";

interface CarouselProps { label?: string; step?: "page" | "item"; className?: string; variant?: "overlay-secondary" | "secondary"; children: ReactNode }

export function Carousel({ label, step = "page", className, variant = "overlay-secondary", children }: CarouselProps) {
  const rail = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ previous: false, next: false });
  const count = Children.count(children);
  useEffect(() => {
    const node = rail.current;
    if (!node) return;
    const measure = () => {
      const x = Math.abs(node.scrollLeft);
      const previous = x > 1, next = x + node.clientWidth < node.scrollWidth - 1;
      setPosition((old) => old.previous === previous && old.next === next ? old : { previous, next });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    node.addEventListener("scroll", measure);
    return () => { observer.disconnect(); node.removeEventListener("scroll", measure); };
  }, [count]);
  function scroll(direction: number) {
    const node = rail.current, first = node?.firstElementChild;
    if (!node || !first) return;
    const style = getComputedStyle(node), item = first.clientWidth + Number.parseFloat(style.columnGap);
    const items = step === "item" ? 1 : Math.max(1, Math.floor(node.clientWidth / item));
    node.scrollBy({ left: direction * items * item * (style.direction === "rtl" ? -1 : 1) });
  }
  return <div className={cx("carousel", className)} role={label ? "region" : undefined} aria-label={label}>
    <div className="carousel-rail" ref={rail}>{children}</div>
    {(position.previous || position.next) && <div className="carousel-actions">
      <Button variant={variant} icon={ArrowLargeLeftIcon} aria-label={t("FQx1Ru")} disabled={!position.previous} onClick={() => scroll(-1)} />
      <Button variant={variant} icon={ArrowLargeRightIcon} aria-label={t("H4hwjn")} disabled={!position.next} onClick={() => scroll(1)} />
    </div>}
  </div>;
}
