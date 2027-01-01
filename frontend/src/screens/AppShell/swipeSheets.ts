import { flushSync } from "react-dom";
import { closeTopLayer, getLayerContainer } from "@/components/common/layer/Layer";
import { Slide, type SlideLayer } from "@/platform/slide";
import { trackSwipes, type SwipeTarget } from "@/platform/trackSwipes";

const SHEETS = ".menuSheet > .menu, .pickerSheet, .appLaunchPane, [data-popout-root] > :is(.user-profile-popout, .messagesPopoutWrap, .threadsBrowser, .nci_popout)";

const sheetOf = (target: Element) => target.closest<HTMLElement>(SHEETS);

function scrolled(target: Element): boolean {
  const sheet = sheetOf(target);
  if (!sheet) return true;
  for (let element: Element | null = target; element; element = element.parentElement) {
    if (element.scrollTop > 0 || element.matches("input, textarea, [contenteditable=true]") || getComputedStyle(element).touchAction === "none") return true;
    if (element === sheet) return false;
  }
  return false;
}

function closeSheet(sheet: HTMLElement, root: HTMLElement): void {
  if (!sheet.isConnected) return;
  const layers = sheet.matches(".menuSheet > .menu") ? root.querySelectorAll(".menuSheet").length : 1;
  for (let i = 0; i < layers; i++) flushSync(closeTopLayer);
}

function dragSheet(sheet: HTMLElement, root: HTMLElement): SwipeTarget {
  const layers: SlideLayer[] = [{ element: sheet, property: "translate", at: (shown) => `0 ${100 * (1 - shown)}%` }];
  const scrim = sheet.parentElement?.matches(".menuSheet") && root.querySelector<HTMLElement>(".menuSheetScrim");
  if (scrim) layers.push({ element: scrim, property: "opacity", at: String });
  const slide = new Slide(layers, 1);
  const target: SwipeTarget = {
    slide, home: 1, sign: -1, size: sheet.offsetHeight,
    finish(to, velocity) {
      target.home = to;
      void slide.settle(to, velocity, () => { if (!to) closeSheet(sheet, root); });
    },
  };
  return target;
}

export function installSwipeSheets(): () => void {
  const root = getLayerContainer();
  let current: { sheet: HTMLElement; target: SwipeTarget } | undefined;
  return trackSwipes(root, {
    axis: "y",
    blocked: scrolled,
    pick(target, delta) {
      const sheet = sheetOf(target);
      if (!sheet) return;
      if (current?.sheet === sheet && current.target.slide.moving) return current.target;
      if (delta <= 0) return;
      current = { sheet, target: dragSheet(sheet, root) };
      return current.target;
    },
  });
}
