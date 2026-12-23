import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Text } from "@/components/common";
import type { Component } from "@/discord/types";
import { ChevronLargeDownIcon } from "@/icons";
import { ObscuredMedia } from "./attachments";
import "./ComponentPanels.css";

export interface PanelItem {
  label: string;
  description?: string;
  expanded?: boolean;
  spoiler?: boolean;
  components: Component[];
}

type RenderChildren = (children: Component[]) => ReactNode;

function revealPanel(scroller: HTMLElement, item: HTMLElement, motion: boolean) {
  let { top, bottom } = scroller.getBoundingClientRect();
  bottom -= 16;
  for (let bar = scroller.nextElementSibling; bar; bar = bar.nextElementSibling) {
    if (bar.classList.contains("newMessagesBar")) top = bar.getBoundingClientRect().bottom;
    if (bar.classList.contains("bottomBar")) bottom = Math.min(bottom, bar.getBoundingClientRect().top);
  }
  const bounds = item.getBoundingClientRect();
  const delta = Math.min(bounds.bottom - bottom, bounds.top - top - 16);
  if (delta > 0) scroller.scrollBy({ top: delta, behavior: motion ? "smooth" : "instant" });
}

function moveFocus(event: KeyboardEvent<HTMLButtonElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const item = event.currentTarget.closest(".componentPanelItem");
  const group = item?.parentElement;
  if (!item || !group) return;
  let target: Element | null;
  switch (event.key) {
    case "ArrowUp": target = item.previousElementSibling ?? group.lastElementChild; break;
    case "ArrowDown": target = item.nextElementSibling ?? group.firstElementChild; break;
    case "Home": target = group.firstElementChild; break;
    case "End": target = group.lastElementChild; break;
    default: return;
  }
  event.preventDefault();
  event.stopPropagation();
  target?.querySelector("button")?.focus();
}

function Panel({ item, render }: { item: PanelItem; render: RenderChildren }) {
  const id = useId();
  const [expanded, setExpanded] = useState(item.expanded ?? false);
  const panel = useRef<HTMLDivElement>(null);
  const before = useRef<DOMRect | null>(null);

  useLayoutEffect(() => {
    const start = before.current;
    before.current = null;
    const body = panel.current;
    const row = body?.parentElement;
    if (!start || !body || !row) return;
    const scroller = row.closest<HTMLElement>(".chatMessageList > .scroller");
    const motion = document.documentElement.classList.contains("full-motion");
    const lock = scroller && new ResizeObserver(() => {
      const shift = body.getBoundingClientRect().top - start.top;
      if (shift) scroller.scrollTop += shift;
    });
    lock?.observe(body);
    let frame: number;
    const finish = () => {
      frame = requestAnimationFrame(() => {
        lock?.disconnect();
        if (expanded && scroller) revealPanel(scroller, row, motion);
      });
    };
    let animation: Animation | undefined;
    if (motion) {
      animation = body.animate([
        { height: `${start.height}px`, overflow: "clip" },
        { height: `${body.offsetHeight}px`, overflow: "clip" },
      ], { duration: 200, easing: "ease-in-out" });
      animation.onfinish = finish;
    } else {
      frame = requestAnimationFrame(finish);
    }
    return () => {
      animation?.cancel();
      cancelAnimationFrame(frame);
      lock?.disconnect();
    };
  }, [expanded]);

  return <>
    <button type="button" className="componentPanelTrigger wc-focus-ring" id={id} aria-controls={`${id}-panel`} aria-expanded={expanded}
      onKeyDown={moveFocus} onClick={(event) => {
        event.currentTarget.focus({ preventScroll: true });
        before.current = panel.current?.getBoundingClientRect() ?? null;
        setExpanded(!expanded);
      }}>
      <span className="componentPanelText">
        <Text tag="span" variant="body-sm/medium" lineClamp={1}>{item.label}</Text>
        {item.description != null && <Text tag="span" variant="body-xs/normal" color="text-muted" lineClamp={2}>{item.description}</Text>}
      </span>
      <ChevronLargeDownIcon className="componentPanelChevron" size="sm" />
    </button>
    <div className="componentPanelBody" ref={panel} id={`${id}-panel`} role="group" aria-labelledby={id} inert={!expanded}>
      <div className="componentPanelContent">{render(item.components)}</div>
    </div>
  </>;
}

export function ComponentPanels({ component, render }: { component: Component; render: RenderChildren }) {
  const items = component.items as PanelItem[] | undefined;
  if (!items?.length) return null;
  return <div className="componentPanels">
    {items.map((item, index) => {
      const panel = <Panel item={item} render={render} />;
      return <div key={index} className="componentPanelItem">
        {item.spoiler ? <ObscuredMedia spoiler>{panel}</ObscuredMedia> : panel}
      </div>;
    })}
  </div>;
}
