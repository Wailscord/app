import type { GatewayDispatch } from "@/platform/types";
import { batch, resetStores } from "./core";

type Handler = (d: never) => void;

const handlers = new Map<string, Handler[]>();
type Listener = (d: GatewayDispatch) => void;

const listeners = new Set<Listener>();
const earlyListeners = new Set<Listener>();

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

function notify(group: ReadonlySet<Listener>, ev: GatewayDispatch) {
  for (const fn of group) {
    try {
      fn(ev);
    } catch (err) { // myoo-ignore: swallowed-exception
      console.error(`[stores] dispatch listener failed on ${ev.t}`, err);
    }
  }
}

export function dispatch(ev: GatewayDispatch): void {
  notify(earlyListeners, ev);
  emit(ev.t, ev.d);
  notify(listeners, ev);
}

export function onDispatch(fn: Listener, early = false): () => void {
  const group = early ? earlyListeners : listeners;
  group.add(fn);
  return () => group.delete(fn);
}
