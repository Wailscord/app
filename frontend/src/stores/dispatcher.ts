import type { GatewayDispatch } from "@/platform/types";
import { batch, resetStores } from "./core";

type Handler = (d: never) => void;

const handlers = new Map<string, Handler[]>();
const listeners = new Set<(d: GatewayDispatch) => void>();

export function on<T>(types: string | string[], fn: (d: T) => void, position?: "first"): void {
  for (const type of Array.isArray(types) ? types : [types]) {
    const list = handlers.get(type) ?? [];
    if (position === "first") list.unshift(fn as Handler);
    else list.push(fn as Handler);
    handlers.set(type, list);
  }
}

export function emit(type: string, d: unknown): void {
  const list = handlers.get(type);
  if (list == null && type !== "LOGOUT") return;
  batch(() => {
    for (const fn of list ?? []) (fn as (d: unknown) => void)(d);
    if (type === "LOGOUT") resetStores();
  });
}

export function dispatch(ev: GatewayDispatch): void {
  emit(ev.t, ev.d);
  for (const fn of listeners) {
    try {
      fn(ev);
    } catch (err) { // myoo-ignore: swallowed-exception
      console.error(`[stores] dispatch listener failed on ${ev.t}`, err);
    }
  }
}

export function onDispatch(fn: (d: GatewayDispatch) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
