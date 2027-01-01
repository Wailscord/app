import { flushSync } from "react-dom";
import { captureFocus, closeTopLayer } from "@/components/common/layer/Layer";
import { Slide } from "@/platform/slide";
import { ownsSwipe } from "@/platform/swipe";
import { trackSwipes, type SwipeTarget } from "@/platform/trackSwipes";
import { getSideOpener, showPane, usePanes } from "@/router/panes";
import { endTextSelection } from "@/views/chat/message/TextSelection";

const SIDE_PANELS = ".chatPage > .content > :not(.chat), .forumMain > :not(.forumScroller), .hubMain > :not(.hubScroller), .voice-room-body > .searchResultsPanel";

const direction = () => document.documentElement.dir === "rtl" ? -1 : 1;
const percent = (value: number) => `${value * direction()}%`;
const paneIndex = () => usePanes.getState().pane === "page" ? 1 : 0;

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

function sidePanel(content: HTMLElement, opening: boolean): SwipeTarget | undefined {
  if (opening) flushSync(() => getSideOpener()?.());
  const element = openPanel(content);
  if (!element) return;
  element.style.animation = "none";
  const slide = new Slide([{ element, property: "translate", at: (shown) => percent(100 * (1 - shown)) }], opening ? 0 : 1);
  const target: SwipeTarget = {
    slide, home: opening ? 0 : 1, sign: direction() === 1 ? -1 : 1, size: content.clientWidth,
    finish(to, velocity) {
      target.home = to;
      void slide.settle(to, velocity, () => { if (!to && element.isConnected) flushSync(closeTopLayer); });
    },
  };
  return target;
}

export function installSwipePanes(content: HTMLElement): () => void {
  const page = content.querySelector<HTMLElement>(":scope > .lay_page");
  const sidebar = content.querySelector<HTMLElement>(":scope > .lay_sidebar");
  if (!page || !sidebar) return () => {};
  const panes = new Slide([
    { element: page, property: "translate", at: (shown) => percent(100 * (1 - shown)) },
    { element: sidebar, property: "translate", at: (shown) => percent(-30 * shown) },
  ], paneIndex());
  let flick = 0;
  let side: SwipeTarget | undefined;
  const unsubscribe = usePanes.subscribe(({ pane }, previous) => {
    if (pane !== previous.pane) void panes.settle(paneIndex(), flick);
  });

  const dragPanes = (): SwipeTarget => ({
    slide: panes, home: paneIndex(), sign: direction() === 1 ? -1 : 1, size: content.clientWidth,
    finish(to, velocity) {
      if (to === paneIndex()) return void panes.settle(to, velocity);
      flick = velocity;
      switchPane(to ? "page" : "list", page);
      flick = 0;
    },
  });
  function pick(delta: number): SwipeTarget | undefined {
    const forward = Math.sign(delta) !== direction();
    if (side?.slide.moving) return side;
    if (panes.moving) return dragPanes();
    if (!paneIndex()) return forward ? dragPanes() : undefined;
    if (openPanel(content)) return forward ? undefined : side = sidePanel(content, false);
    if (!forward) return dragPanes();
    return getSideOpener() ? side = sidePanel(content, true) : undefined;
  }

  const untrack = trackSwipes(content, {
    axis: "x",
    blocked: (target) => ownsSwipe(target, content),
    pick(_, delta) {
      const target = pick(delta);
      if (target) endTextSelection();
      return target;
    },
  });
  return () => {
    untrack();
    unsubscribe();
    panes.release();
  };
}
