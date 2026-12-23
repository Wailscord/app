import { on } from "./dispatcher";

let session = new AbortController();
on(["LOGOUT", "READY", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => {
  session.abort();
  session = new AbortController();
});

export function codedLinkSession() { return session.signal; }

type Visible = () => boolean;
interface Lookup { controller: AbortController; viewers: Set<Visible> }

export function visibleLinkLookups() {
  const pending = new Map<string, Lookup>();
  function cancel(key: string) {
    const request = pending.get(key);
    pending.delete(key);
    request?.controller.abort();
  }
  function cancelAll(prefix = "") {
    for (const key of pending.keys()) if (key.startsWith(prefix)) cancel(key);
  }
  on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => cancelAll());

  function watch(key: string, visible: Visible, read: (signal: AbortSignal, current: Visible) => Promise<void>) {
    let request = pending.get(key);
    if (!request) {
      const controller = new AbortController();
      const viewers = new Set<Visible>();
      request = { controller, viewers };
      pending.set(key, request);
      function current() {
        if (!controller.signal.aborted) for (const check of viewers) if (check()) return true;
        return false;
      }
      queueMicrotask(async () => {
        try { if (current()) await read(controller.signal, current); }
        finally { if (pending.get(key) === request) pending.delete(key); }
      });
    }
    const viewer = () => visible();
    request.viewers.add(viewer);
    return () => {
      request.viewers.delete(viewer);
      if (!request.viewers.size && pending.get(key) === request) cancel(key);
    };
  }
  return { watch, cancel, cancelAll };
}

const starts: number[] = [];
const queue = new Set<() => Promise<void>>();
let active = 0;
let wake: ReturnType<typeof setTimeout> | undefined;

function pump() {
  clearTimeout(wake);
  for (const task of queue) {
    if (active >= 5) break;
    const now = Date.now();
    while (starts.length && starts[0] <= now - 2000) starts.shift();
    if (starts.length >= 10) {
      wake = setTimeout(pump, starts[0] + 2000 - now);
      break;
    }
    starts.push(now);
    active++;
    queue.delete(task);
    void task().finally(() => { active--; pump(); });
  }
}

export function queueCodedLink<T>(signal: AbortSignal, task: () => Promise<T>) {
  return new Promise<T>((resolve, reject) => {
    const cancel = () => {
      queue.delete(run);
      if (!queue.size) clearTimeout(wake);
      reject(signal.reason);
    };
    async function run() {
      signal.removeEventListener("abort", cancel);
      try { resolve(await task()); }
      catch (error) { reject(error); }
    }
    signal.throwIfAborted();
    signal.addEventListener("abort", cancel, { once: true });
    queue.add(run);
    pump();
  });
}
