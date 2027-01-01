export function trackDrag(target: Element, end: () => void) {
  const view = target.ownerDocument.defaultView ?? window;
  const controller = new AbortController();
  const options = { signal: controller.signal };
  const stop = () => { controller.abort(); end(); };
  view.addEventListener("pointerup", stop, options);
  view.addEventListener("pointercancel", stop, options);
}
