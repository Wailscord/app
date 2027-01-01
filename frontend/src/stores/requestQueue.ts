export class QueueFullError extends Error {}

interface Limits { active: number; starts: number; window: number; waiting: number }

export function requestQueue({ active: maxActive, starts: maxStarts, window, waiting }: Limits) {
  const tasks: { run(): Promise<unknown>; resolve(value: unknown): void; reject(reason: unknown): void }[] = [];
  const starts: number[] = [];
  const waiters = new Set<() => void>();
  let active = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function pump() {
    clearTimeout(timer);
    const now = Date.now();
    while (starts.length && starts[0] <= now - window) starts.shift();
    while (active < maxActive && starts.length < maxStarts) {
      const task = tasks.shift();
      if (!task) break;
      starts.push(now);
      active++;
      void task.run().then(task.resolve, task.reject).finally(() => { active--; pump(); });
    }
    if (tasks.length && starts.length >= maxStarts) timer = setTimeout(pump, starts[0] + window - now);
    for (const wake of [...waiters].slice(0, Math.max(0, waiting - tasks.length))) {
      waiters.delete(wake);
      wake();
    }
  }

  return {
    run<T>(run: () => Promise<T>) {
      if (tasks.length >= waiting) return Promise.reject(new QueueFullError("Too many requests are waiting"));
      return new Promise<T>((resolve, reject) => {
        tasks.push({ run, resolve: resolve as (value: unknown) => void, reject });
        pump();
      });
    },
    onSpace(wake: () => void) {
      waiters.add(wake);
      return () => { waiters.delete(wake); };
    },
  };
}
