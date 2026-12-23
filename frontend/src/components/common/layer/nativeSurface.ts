import type { MainActivityBounds } from "@/discord/mainActivity";
import { getLayerContainer } from "./Layer";

const hidden: MainActivityBounds = { visible: false, left: 0, top: 0, width: 0, height: 0 };
const visibility = { opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true };

function overlaps(rect: DOMRect, layer: Element) {
  const box = layer.getBoundingClientRect();
  return box.width > 0 && box.height > 0 && box.left < rect.right && box.right > rect.left &&
    box.top < rect.bottom && box.bottom > rect.top && layer.checkVisibility({ visibilityProperty: true });
}

function covered(slot: HTMLElement, rect: DOMRect) {
  const layers = getLayerContainer();
  for (let layer = layers.lastElementChild; layer; layer = layer.previousElementSibling) {
    if (layer.contains(slot)) return false;
    if (overlaps(rect, layer)) return true;
  }
  const upload = document.querySelector(".uploadArea.droppable");
  if (upload && overlaps(rect, upload)) return true;
  const activity = document.querySelector(".mainActivitySurface");
  return activity && !activity.contains(slot) && overlaps(rect, activity);
}

export function nativeBounds(slot: HTMLElement, minimum: number): MainActivityBounds {
  if (document.hidden || slot.closest("[hidden], [inert], [aria-hidden=true]") || !slot.checkVisibility(visibility)) return hidden;
  const rect = slot.getBoundingClientRect();
  const { left, top, width, height, bottom, right } = rect;
  if (width < minimum || height < minimum || left < 0 || top < 0 || bottom > innerHeight || right > innerWidth || covered(slot, rect)) return hidden;
  const clear = (x: number, y: number) => slot.contains(document.elementFromPoint(x, y));
  if (!clear(left + width / 2, top + height / 2) || !clear(left + 2, top + 2) || !clear(right - 2, top + 2) ||
    !clear(left + 2, bottom - 2) || !clear(right - 2, bottom - 2)) return hidden;
  return { visible: true, left: left / innerWidth, top: top / innerHeight, width: width / innerWidth, height: height / innerHeight };
}

function movesSurface(animation: Animation) {
  if (animation.playState !== "running") return false;
  if ("transitionProperty" in animation) return !/(?:color|shadow)$/.test(String(animation.transitionProperty));
  return true;
}

export function watchNativeSurface(slot: HTMLElement, send: (bounds: MainActivityBounds) => Promise<void>, fail: (reason: unknown) => void,
  activity?: () => { pip: boolean; covered: boolean; muted?: boolean }) {
  const layers = getLayerContainer();
  let previous: MainActivityBounds | undefined;
  let unclipped: boolean | undefined;
  let moving = false;
  let frame = 0;
  let busy = false;
  let stopped = false;
  function update() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (busy || stopped || unclipped === undefined) return;
    const mode = activity?.();
    const rect = unclipped && !moving && !mode?.covered ? nativeBounds(slot, mode ? 8 : 200) : hidden;
    const next = mode?.pip || mode?.muted ? { ...rect, pip: mode.pip || undefined, muted: mode.muted || undefined } : rect;
    if (previous && next.visible === previous.visible && next.pip === previous.pip && next.muted === previous.muted && next.left === previous.left && next.top === previous.top &&
      next.width === previous.width && next.height === previous.height) return;
    previous = next;
    busy = true;
    void send(next).then(() => { busy = false; update(); }, (error: unknown) => { if (!stopped) fail(error); });
  }
  function schedule() {
    if (!frame && !busy && !stopped) frame = requestAnimationFrame(update);
  }
  const clip = new IntersectionObserver((entries) => {
    unclipped = entries.at(-1)?.intersectionRatio === 1;
    update();
  }, { threshold: 1 });
  const resize = new ResizeObserver(schedule);
  function observeSizes() {
    resize.disconnect();
    resize.observe(slot);
    for (const layer of layers.children) resize.observe(layer);
  }
  const mutations = new MutationObserver((records) => {
    if (records.some((record) => record.type === "childList" && record.target === layers)) observeSizes();
    schedule();
  });
  function settled() {
    moving = false;
    motion();
  }
  function motion(event?: Event) {
    if (stopped || moving || event && !(event.target instanceof Element && event.target.contains(slot))) return;
    for (let node: Element | null = slot; node; node = node.parentElement) {
      const active = node.getAnimations().find(movesSurface);
      if (active) {
        moving = true;
        void active.finished.then(settled, settled);
        break;
      }
    }
    schedule();
  }
  const motionEvents = ["animationstart", "transitionrun"];
  for (const name of motionEvents) document.addEventListener(name, motion, true);
  motion();
  observeSizes();
  clip.observe(slot);
  mutations.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden", "inert", "aria-hidden"] });
  document.addEventListener("visibilitychange", update);
  const layoutEvents = ["scroll", "load", "transitionend", "animationend", "transitioncancel", "animationcancel"];
  for (const name of layoutEvents) document.addEventListener(name, schedule, true);
  window.addEventListener("resize", schedule);
  function stop() {
    stopped = true;
    cancelAnimationFrame(frame);
    clip.disconnect();
    resize.disconnect();
    mutations.disconnect();
    for (const name of motionEvents) document.removeEventListener(name, motion, true);
    document.removeEventListener("visibilitychange", update);
    for (const name of layoutEvents) document.removeEventListener(name, schedule, true);
    window.removeEventListener("resize", schedule);
  }
  return { update, stop };
}
