import { flushSync } from "react-dom";
import { captureFocus, closeTopLayer } from "@/components/common/layer/Layer";
import { ownsSwipe, swipeAxis, swipeCompletes, swipeVelocity, type TouchSample } from "@/platform/swipe";
import { getSideOpener, showPane, usePanes } from "@/router/panes";
import { endTextSelection } from "@/views/chat/message/TextSelection";

const SETTLE_MS = 200;
const SIDE_PANELS = ".chatPage > .content > :not(.chat), .forumMain > :not(.forumScroller), .hubMain > :not(.hubScroller), .voice-room-body > .searchResultsPanel";

interface Drag {
  move(progress: number): void;
  settle(complete: boolean): Promise<void> | void;
}

const direction = () => document.documentElement.dir === "rtl" ? -1 : 1;

function place(element: HTMLElement, percent: number): void {
  element.style.transition = "none";
  element.style.translate = `${percent * direction()}%`;
  element.style.visibility = "visible";
}

function release(element: HTMLElement): void {
  element.style.transition = element.style.translate = element.style.visibility = "";
}

function openPanel(content: HTMLElement): HTMLElement | undefined {
  return [...content.querySelectorAll<HTMLElement>(SIDE_PANELS)].filter((panel) => panel.offsetWidth > 0).at(-1);
}

let restoreFocus: (() => void) | undefined;

function switchPane(to: "list" | "page", page: HTMLElement): void {
  const restore = restoreFocus;
  const focus = to === "list" && page.contains(document.activeElement) ? captureFocus() : undefined;
  flushSync(() => showPane(to));
  restoreFocus = focus;
  if (to === "page") restore?.();
}

function dragPane(content: HTMLElement, to: "list" | "page"): Drag | undefined {
  const page = content.querySelector<HTMLElement>(":scope > .lay_page");
  const sidebar = content.querySelector<HTMLElement>(":scope > .lay_sidebar");
  if (!page || !sidebar) return;
  return {
    move(progress) {
      const shown = to === "page" ? progress : 1 - progress;
      place(page, 100 * (1 - shown));
      place(sidebar, -30 * shown);
    },
    settle(complete) {
      if (complete && usePanes.getState().pane !== to) switchPane(to, page);
      release(page);
      release(sidebar);
    },
  };
}

function dragPanel(content: HTMLElement, opening: boolean): Drag | undefined {
  if (opening) flushSync(() => getSideOpener()?.());
  const panel = openPanel(content);
  if (!panel) return;
  return {
    move(progress) { place(panel, 100 * (opening ? 1 - progress : progress)); },
    async settle(complete) {
      const shown = opening === complete;
      if (!document.documentElement.classList.contains("reduce-motion")) {
        panel.style.transition = `translate ${SETTLE_MS}ms ease-out`;
        panel.style.translate = shown ? "0%" : `${100 * direction()}%`;
        await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
      }
      if (!shown && panel.isConnected) flushSync(closeTopLayer);
      release(panel);
    },
  };
}

function pickDrag(content: HTMLElement, forward: boolean): Drag | undefined {
  if (usePanes.getState().pane === "list") return forward ? dragPane(content, "page") : undefined;
  if (openPanel(content)) return forward ? undefined : dragPanel(content, false);
  if (!forward) return dragPane(content, "list");
  return getSideOpener() ? dragPanel(content, true) : undefined;
}

export function installSwipePanes(content: HTMLElement): () => void {
  let start: { x: number; y: number; target: Element; held?: boolean } | undefined;
  let drag: { by: Drag; origin: number; sign: number; progress: number; samples: TouchSample[] } | undefined;
  let settling = false;

  async function finish(complete: boolean) {
    const current = drag;
    start = drag = undefined;
    if (!current) return;
    settling = true;
    try { await current.by.settle(complete); } finally { settling = false; }
  }
  function begin({ touches, target }: TouchEvent) {
    if (touches.length !== 1) return void finish(false);
    const [{ clientX: x, clientY: y }] = touches;
    if (settling || !(target instanceof Element)) return;
    start = { x, y, target };
  }
  function lock(event: TouchEvent, x: number, y: number) {
    if (!start) return;
    start.held ??= !ownsSwipe(start.target, content);
    if (!start.held || !event.cancelable) return void (start = undefined);
    const axis = swipeAxis(x - start.x, y - start.y);
    if (!axis) return event.preventDefault();
    const sign = Math.sign(x - start.x);
    const by = axis === "x" ? pickDrag(content, sign !== direction()) : undefined;
    if (!by) return void (start = undefined);
    endTextSelection();
    drag = { by, origin: x, sign, progress: 0, samples: [] };
  }
  function move(event: TouchEvent) {
    if (!start) return;
    const [{ clientX: x, clientY: y }] = event.touches;
    if (!drag) lock(event, x, y);
    if (!drag) return;
    event.preventDefault();
    drag.samples.push({ x: x * drag.sign, time: event.timeStamp });
    drag.progress = Math.min(1, Math.max(0, (x - drag.origin) * drag.sign / content.clientWidth));
    drag.by.move(drag.progress);
  }
  function end(event: TouchEvent) {
    void finish(!!drag && swipeCompletes(drag.progress, swipeVelocity(drag.samples, event.timeStamp)));
  }

  const controller = new AbortController();
  const { signal } = controller;
  content.addEventListener("touchstart", begin, { passive: true, signal });
  content.addEventListener("touchmove", move, { passive: false, signal });
  content.addEventListener("touchend", end, { signal });
  content.addEventListener("touchcancel", () => void finish(false), { signal });
  content.addEventListener("contextmenu", () => void finish(false), { capture: true, signal });
  return () => {
    void finish(false);
    controller.abort();
  };
}
