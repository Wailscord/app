type Listener = (data: unknown) => void;

const listeners = new Map<string, Set<Listener>>();

export function on(event: string, fn: Listener): () => void {
  const set = listeners.get(event) ?? new Set<Listener>();
  listeners.set(event, set);
  set.add(fn);
  return () => set.delete(fn);
}

export function emit(event: string, data: unknown): void {
  const handlers = listeners.get(event);
  if (handlers == null || handlers.size === 0) return;
  const payload = structuredClone(data);
  for (const fn of handlers) fn(payload);
}

let seq = 0;

export function dispatch(t: string, d: unknown): void {
  emit("discord:dispatch", { t, s: ++seq, d });
}

export function later(ms: number, fn: () => void): void {
  setTimeout(fn, ms);
}
