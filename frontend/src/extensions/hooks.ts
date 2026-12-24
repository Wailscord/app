import { createElement, type ReactNode } from "react";
import { create } from "zustand";
import type { HookName, Hooks, Unsubscribe } from "./api";
import { ExtensionBoundary } from "./Boundary";

interface Entry {
  ext: string;
  order: number;
  run(value: unknown, context: unknown): unknown;
}

const elements = new Set<HookName>(["guilds.homeIcon", "typing.label"]);
const optional = new Set<HookName>(["status.device", "sticker.text", "composer.drop"]);

function fits(name: HookName, value: unknown, next: unknown): boolean {
  if (elements.has(name)) return next !== undefined;
  if (optional.has(name)) return next === undefined || typeof next === "string";
  if (name === "command.typed") return next === undefined || typeof next === "object" && next !== null;
  return typeof next === typeof value && Array.isArray(next) === Array.isArray(value) && (next === null) === (value === null);
}

const hooks = new Map<HookName, Entry[]>();
const useRevision = create(() => ({ revision: 0 }));

export function refreshHooks(): void {
  useRevision.setState(({ revision }) => ({ revision: revision + 1 }));
}

export function addHook<N extends HookName>(ext: string, name: N, fn: Hooks[N], order = 0): Unsubscribe {
  const entry: Entry = { ext, order, run: fn as Entry["run"] };
  hooks.set(name, [...hooks.get(name) ?? [], entry].sort((a, b) => a.order - b.order));
  refreshHooks();
  return () => {
    const left = hooks.get(name)?.filter((other) => other !== entry) ?? [];
    if (left.length) hooks.set(name, left);
    else hooks.delete(name);
    refreshHooks();
  };
}

function run(name: HookName, { ext, run: change }: Entry, value: unknown, context: unknown): unknown {
  const skip = (error: unknown) => {
    console.error(`[extensions] ${ext} failed in ${name}`, error);
    return value;
  };
  try {
    const next = change(value, context);
    if (next instanceof Promise) {
      const settled = next.then((result: unknown) => fits(name, value, result) ? result : value).catch(skip);
      return name === "composer.drop" ? settled : skip(new TypeError("This hook can't return a promise"));
    }
    if (!fits(name, value, next)) return skip(new TypeError("The hook returned a value of another type"));
    return elements.has(name) && next !== value ? createElement(ExtensionBoundary, { ext, fallback: value as ReactNode, children: next as ReactNode }) : next;
  } catch (error) {
    return skip(error);
  }
}

export function applyHooks<N extends HookName>(name: N, ...[value, context]: Parameters<Hooks[N]>): ReturnType<Hooks[N]> {
  let current: unknown = value;
  for (const entry of hooks.get(name) ?? []) {
    current = current instanceof Promise ? current.then((settled) => run(name, entry, settled, context)) : run(name, entry, current, context);
  }
  return current as ReturnType<Hooks[N]>;
}

export function useHook<N extends HookName>(name: N, ...args: Parameters<Hooks[N]>): ReturnType<Hooks[N]> {
  useRevision((s) => s.revision);
  return applyHooks(name, ...args);
}

export const useHookRevision = () => useRevision((s) => s.revision);
export const useHasHook = (name: HookName) => useRevision(() => hooks.has(name));
export const onHookChange = (fn: () => void): Unsubscribe => useRevision.subscribe(fn);
