import { useSyncExternalStore } from "react";

const query = globalThis.matchMedia?.("(max-width: 767px)");
const subscribers = new Set<() => void>();

function update() {
  document.documentElement.classList.toggle("phone", isPhone());
  for (const fn of subscribers) fn();
}

export const isAndroid = globalThis.navigator?.userAgent.includes("Android") ?? false;

export const clientPlatform = isAndroid ? "mobile" : "desktop";

export const isWindows = globalThis.navigator?.userAgent.includes("Windows") ?? false;

export const isLinux = !isAndroid && (globalThis.navigator?.userAgent.includes("Linux") ?? false);

export const drawsWindowButtons = isWindows || isLinux;

export function isPhone() { return query?.matches ?? false; }

export function usePhone() {
  return useSyncExternalStore((fn) => { subscribers.add(fn); return () => subscribers.delete(fn); }, isPhone, isPhone);
}

export function watchPhone() {
  update();
  query?.addEventListener("change", update);
}
