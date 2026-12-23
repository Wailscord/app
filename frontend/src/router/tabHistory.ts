import { readJSON, writeJSON } from "@/stores/core";
import { frecencyValue, trackUse, type FrecencyEntry } from "@/utils/frecency";
import { createNonce, snowflake } from "@/utils/snowflake";
import { tabLocation, type TabLocation } from "./tabLocations";

export type ChannelTab = TabLocation & {
  id: string; pinned: boolean; entries: TabLocation[]; index: number;
};
export type Opened = Record<string, FrecencyEntry>;
const key = (account: string) => `ChannelTabsStore:${account}`;

export function newTab(location: TabLocation, source?: ChannelTab): ChannelTab {
  const entries = source ? source.entries.slice(Math.max(0, source.index - 10), source.index + 1) : [];
  if (entries.at(-1)?.path !== location.path) {
    if (entries.length === 11) entries.shift();
    entries.push(location);
  }
  return { ...location, id: createNonce(), pinned: false, entries, index: entries.length - 1 };
}

export function visitTab(tab: ChannelTab, next: TabLocation, replace = false): ChannelTab {
  const entries = replace ? tab.entries.slice() : tab.entries.slice(Math.max(0, tab.index - 48), tab.index + 1);
  const index = replace ? tab.index : entries.length;
  entries[index] = next;
  return { ...next, id: tab.id, pinned: tab.pinned, index, entries };
}

export function rankChannels(history: Opened, id?: string) {
  const opened = id ? trackUse(history, id) : history;
  const now = Date.now();
  const ranked = Object.entries(opened).map(([key, entry]) => ({ key, score: frecencyValue(entry, now) }))
    .sort((a, b) => b.score - a.score);
  const frequent: string[] = [];
  for (const [i, { key }] of ranked.entries()) {
    if (i >= 10) delete opened[key];
    else if (opened[key].totalUses >= 2) frequent.push(key);
  }
  return { opened, frequent };
}

interface SavedTab { paths: string[]; pinned: boolean; index: number }
interface Saved { tabs: SavedTab[]; active: number; opened: Opened }

export function restoreTabs(account: string, limit: number) {
  const saved = readJSON<Saved | null>(key(account), null);
  const tabs: ChannelTab[] = [];
  let active: ChannelTab | undefined;
  if (Array.isArray(saved?.tabs)) {
    for (const [i, row] of saved.tabs.slice(0, 25).entries()) {
      if (!Array.isArray(row?.paths) || !Number.isInteger(row.index) || row.index < 0 || row.index >= Math.min(50, row.paths.length)) continue;
      const entries: TabLocation[] = [];
      let index = -1;
      for (const [j, path] of row.paths.slice(0, 50).entries()) {
        const location = tabLocation(path);
        if (!location) continue;
        if (j === row.index) index = entries.length;
        entries.push(location);
      }
      if (index < 0) continue;
      const tab = { ...entries[index], id: createNonce(), entries, index, pinned: row.pinned === true };
      if (i === saved.active) active = tab;
      tabs.push(tab);
    }
  }
  tabs.sort((a, b) => Number(b.pinned) - Number(a.pinned));
  while (tabs.length > limit) tabs.splice(tabs.at(-1) === active ? -2 : -1, 1);
  const history: Opened = {};
  for (const [id, usage] of Object.entries(saved?.opened ?? {}).slice(0, 10)) {
    if (!snowflake(id) || !Number.isSafeInteger(usage?.totalUses) || usage.totalUses <= 0 || !Array.isArray(usage.recentUses)) continue;
    const recentUses = usage.recentUses.slice(-10).filter((time) => typeof time === "string" && /^\d{1,15}$/.test(time));
    if (recentUses.length) history[id] = { totalUses: usage.totalUses, recentUses };
  }
  return { tabs, active, ...rankChannels(history) };
}

export function persistTabs(account: string, tabs: ChannelTab[], activeId: string | null, opened: Opened) {
  const saved: Saved = {
    tabs: tabs.map(({ entries, index, pinned }) => ({ paths: entries.map((entry) => entry.path), index, pinned })),
    active: tabs.findIndex((tab) => tab.id === activeId), opened,
  };
  writeJSON(key(account), saved);
}

export function forgetChannelTabs(account: string) {
  if (globalThis.localStorage?.getItem(key(account)) != null) localStorage.removeItem(key(account));
}
