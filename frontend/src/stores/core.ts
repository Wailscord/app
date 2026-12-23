import { create, type StoreApi, type UseBoundStore } from "zustand";

export interface Versioned {
  v: number;
}

export type VersionedStore<T extends Versioned> = UseBoundStore<StoreApi<T>>;

const dirty = new Set<StoreApi<Versioned>>();
const settled = new Set<() => void>();
let depth = 0;

export function afterBatch(fn: () => void): void {
  if (depth === 0) fn();
  else settled.add(fn);
}

function flush(): void {
  const stores = [...dirty];
  dirty.clear();
  for (const s of stores) s.setState((st) => ({ v: st.v + 1 }));
}

const logoutResets: (() => void)[] = [];

export function defineStore<T extends Versioned>(init: () => T): VersionedStore<T> {
  const store = create<T>()(init);
  logoutResets.push(() => store.setState({ ...init(), v: store.getState().v + 1 }, true));
  return store;
}

export function resetStores(): void {
  for (const reset of logoutResets) reset();
}

export function touch(store: StoreApi<Versioned>): void {
  dirty.add(store);
  if (depth === 0) flush();
}

export function batch<R>(fn: () => R): R {
  depth++;
  try {
    return fn();
  } finally {
    depth--;
    if (depth === 0) {
      flush();
      for (const work of settled) {
        settled.delete(work);
        work();
      }
    }
  }
}

export function createMemo<T>() {
  const cache = new Map<string, { deps: number[]; value: T }>();
  logoutResets.push(() => cache.clear());
  return (key: string, deps: number[], compute: () => T): T => {
    const hit = cache.get(key);
    if (hit != null && hit.deps.length === deps.length && hit.deps.every((d, i) => d === deps[i])) return hit.value;
    const value = compute();
    cache.set(key, { deps, value });
    return value;
  };
}

export function getOrCreate<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  let v = map.get(key);
  if (v === undefined) {
    v = make();
    map.set(key, v);
  }
  return v;
}

export function num(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v !== "") return Number(v);
  return 0;
}

export function readJSON<T>(key: string, fallback: T): T {
  const raw = globalThis.localStorage?.getItem(key);
  if (raw == null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    console.warn(`[stores] ignoring unreadable ${key}`, err);
    return fallback;
  }
}

export function writeJSON(key: string, value: unknown): void {
  globalThis.localStorage?.setItem(key, JSON.stringify(value));
}

export function cacheJSON(key: string, value: unknown): void {
  try {
    writeJSON(key, value);
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
  }
}
