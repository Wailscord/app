import { create } from "zustand";
import { readJSON, writeJSON } from "@/stores/core";
import { useExperimentBucket } from "@/stores/experiments";
import type { FrecencyEntry } from "@/utils/frecency";
import { compareIds } from "@/utils/snowflake";

export function usePickerRedesign() {
  const bucket = useExperimentBucket("2026-11-reaction-menu-redesign");
  return { enabled: bucket === 1 || bucket === 2, unifiedSearch: bucket === 1 };
}

export const SORT_ORDERS = ["default", "newest", "frequent", "recent", "alphabetical"] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

interface PickerPrefs {
  height: number;
  sort: SortOrder;
}

const PREFS_KEY = "expressionPickerPrefs";

export const usePickerPrefs = create<PickerPrefs>(() => ({ height: 600, sort: "default", ...readJSON<Partial<PickerPrefs>>(PREFS_KEY, {}) }));

export function setPickerPrefs(change: Partial<PickerPrefs>) {
  usePickerPrefs.setState(change);
  writeJSON(PREFS_KEY, usePickerPrefs.getState());
}

interface SortFields<T> {
  id(item: T): string | undefined;
  name(item: T): string;
  usage(item: T): FrecencyEntry | undefined;
}

const collator = new Intl.Collator(undefined, { sensitivity: "base" });

function byScore<T>(items: readonly T[], score: (item: T) => number): T[] {
  const scores = new Map(items.map((item) => [item, score(item)]));
  return items.toSorted((a, b) => (scores.get(b) ?? 0) - (scores.get(a) ?? 0));
}

export function sortExpressions<T>(items: T[], order: SortOrder, { id, name, usage }: SortFields<T>): T[] {
  switch (order) {
    case "default": return items;
    case "newest": return items.toSorted((a, b) => compareIds(id(b) ?? "0", id(a) ?? "0"));
    case "frequent": return byScore(items, (item) => usage(item)?.totalUses ?? 0);
    case "recent": return byScore(items, (item) => Math.max(0, ...(usage(item)?.recentUses ?? []).map(Number)));
    case "alphabetical": return items.toSorted((a, b) => collator.compare(name(a), name(b)));
  }
}
