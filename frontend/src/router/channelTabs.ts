import { create } from "zustand";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { isMac } from "@/keybinds";
import { getChannel, isVoiceChannel } from "@/stores/channel";
import { emit, on } from "@/stores/dispatcher";
import { getUserExperimentBucket } from "@/stores/experiments";
import { getCurrentUser, getCurrentUserId } from "@/stores/user";
import { murmurhash3 } from "@/utils/murmurhash";
import { navigate } from "./index";
import { forgetChannelTabs, newTab, persistTabs, rankChannels, restoreTabs, visitTab, type ChannelTab, type Opened } from "./tabHistory";
import { friends, samePage, tabLocation, type TabLocation } from "./tabLocations";

export { canOpenChannelTab, tabLabel, tabLocation, type TabLocation } from "./tabLocations";
export { forgetChannelTabs, type ChannelTab } from "./tabHistory";

const experiment = murmurhash3("2026-12-desktop-channel-tabs");
type Closed = { location: TabLocation; pinned: boolean; index: number };
interface TabState {
  account: string | null;
  treatment: 0 | 1 | 2;
  tabs: ChannelTab[];
  activeId: string | null;
  limit: number;
  picker: boolean;
  recent: Closed[];
  frequent: string[];
  opened: Opened;
  pair?: { opener: string; child: string; fromPinned: boolean };
}
function empty(): TabState {
  return { account: null, treatment: 0, tabs: [], activeId: null, limit: 9, picker: false, recent: [], frequent: [], opened: {} };
}
export const useChannelTabs = create<TabState>(empty);
const state = useChannelTabs.getState;
const set = useChannelTabs.setState;
const fresh = new Set<string>();

useChannelTabs.subscribe((next, prev) => {
  if (!next.account || next.account !== getCurrentUserId()) return;
  if (next.tabs !== prev.tabs || next.activeId !== prev.activeId || next.opened !== prev.opened) {
    persistTabs(next.account, next.tabs, next.activeId, next.opened);
  }
});

export function stopTabs() {
  fresh.clear();
  if (state().treatment) set(empty(), true);
}

on<{ isSwitchingAccount?: boolean } | null>("LOGOUT", (payload) => {
  const account = getCurrentUserId();
  stopTabs();
  if (account && !payload?.isSwitchingAccount) forgetChannelTabs(account);
});
on(["AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], dismissTabPicker);

export function beginTabs(path: string, restoreActive: boolean, reload: boolean) {
  const account = getCurrentUserId();
  const bucket = getUserExperimentBucket(experiment);
  if (!account || (bucket !== 1 && bucket !== 2)) return stopTabs();
  const limit = ((getCurrentUser()?.flags ?? 0) & 1) !== 0 ? 25 : 9;
  const { tabs, active, opened, frequent } = restoreTabs(account, limit);
  fresh.clear();
  const current = tabLocation(path) ?? { path: friends };
  let selected = active;
  if (!active || !(restoreActive && tabs.length > 1 || reload)) {
    const last = tabs.at(-1);
    if (!last || last.pinned && tabs.length < limit) {
      selected = newTab(current);
      tabs.push(selected);
    } else {
      selected = last.path === current.path ? last : visitTab(last, current);
      selected.pinned = false;
      tabs[tabs.length - 1] = selected;
    }
  }
  set({ ...empty(), treatment: bucket, account, tabs, activeId: selected?.id ?? null, limit, opened, frequent }, true);
  if (active && restoreActive && tabs.length > 1 && active === selected) return active.path;
  if (reload && active) recordTabVisit(path, false);
}

export function refreshTabs(path: string) {
  const { account, treatment, tabs, activeId } = state();
  const bucket = getUserExperimentBucket(experiment);
  if (account !== getCurrentUserId() || treatment !== (bucket === 1 || bucket === 2 ? bucket : 0)) {
    beginTabs(path, false, true);
    return;
  }
  if (!treatment) return;
  const limit = ((getCurrentUser()?.flags ?? 0) & 1) !== 0 ? 25 : 9;
  if (limit === state().limit) return;
  const trimmed = tabs.slice();
  while (trimmed.length > limit) trimmed.splice(trimmed.at(-1)?.id === activeId ? -2 : -1, 1);
  set({ limit, tabs: trimmed });
}

function activeTab() {
  const { activeId, tabs } = state();
  return tabs.find((tab) => tab.id === activeId);
}
function replaceTab(next: ChannelTab) {
  return state().tabs.map((tab) => tab.id === next.id ? next : tab);
}
function same(a: TabLocation, b: TabLocation) {
  return a.channelId ? a.channelId === b.channelId : a.path === b.path;
}
function track(location: TabLocation) {
  const { opened, recent } = state();
  return { ...location.channelId && rankChannels(opened, location.channelId), recent: recent.filter((row) => !same(row.location, location)) };
}
function visitState(tab: ChannelTab, next: TabLocation): Partial<TabState> {
  if (fresh.delete(tab.id)) return next.channelId ? track(next) : {};
  return { pair: undefined };
}

export function recordTabVisit(path: string, replace: boolean, pop = false) {
  const active = activeTab();
  if (!active) return;
  const location = tabLocation(path);
  if (!location || active.path === location.path) return;
  const { tabs, limit } = state();
  if (pop) {
    for (const step of [-1, 1]) {
      if (active.entries[active.index + step]?.path === location.path) {
        stepTab(active, active.index + step);
        return;
      }
    }
  }
  if (replace && !active.channelId && !location.channelId) {
    set({ tabs: replaceTab(visitTab(active, location, true)) });
    return;
  }
  const changes = visitState(active, location);
  let next = visitTab(active, location);
  if (active.pinned && !samePage(active, location) && !same(active, location)) {
    const existing = tabs.find((tab) => same(tab, location) && tabLocation(tab.path));
    if (existing) {
      set({ ...changes, activeId: existing.id, picker: false });
      return;
    }
    if (tabs.length < limit) {
      const child = newTab(location, active);
      set({ ...changes, tabs: [...tabs, child], activeId: child.id, pair: { child: child.id, opener: active.id, fromPinned: true }, picker: false });
      return;
    }
    showToast(t("PcA03u", { count: limit }));
    next = { ...next, pinned: false };
    const rest = tabs.filter((tab) => tab !== active);
    rest.splice(pinnedCount(rest), 0, next);
    set({ ...changes, tabs: rest, picker: false });
    return;
  }
  set({ ...changes, tabs: replaceTab(next), picker: false });
}

function stepTab(tab: ChannelTab, index: number) {
  const location = tab.entries[index];
  const next = { ...location, id: tab.id, pinned: tab.pinned, entries: tab.entries, index };
  set({ ...visitState(tab, location), tabs: replaceTab(next), picker: false });
}
function historyIndex(tab: ChannelTab, direction: -1 | 1) {
  for (let i = tab.index + direction; i >= 0 && i < tab.entries.length; i += direction) {
    if (tabLocation(tab.entries[i].path)) return i;
  }
  return -1;
}
export function canTraverseTab(direction: -1 | 1) {
  const tab = activeTab();
  return tab ? historyIndex(tab, direction) !== -1 : undefined;
}
export function traverseTab(direction: -1 | 1) {
  const tab = activeTab();
  if (!tab) return false;
  const index = historyIndex(tab, direction);
  if (index >= 0) {
    stepTab(tab, index);
    navigate(tab.entries[index].path, { replace: true, exact: true });
  }
  return true;
}

export function canAddTab() {
  const { treatment, tabs, limit } = state();
  if (!treatment) return false;
  if (tabs.length < limit) return true;
  showToast(t("I8l3Z+", { count: limit }), { kind: "error" });
  return false;
}
export function dismissTabPicker() {
  if (state().picker) set({ picker: false });
}
export function startTab() {
  const { treatment, picker } = state();
  if (picker) dismissTabPicker();
  else if (treatment === 2) openTab(friends);
  else if (canAddTab()) set({ picker: true });
}

function pinnedCount(tabs: ChannelTab[]) {
  const first = tabs.findIndex((tab) => !tab.pinned);
  return first === -1 ? tabs.length : first;
}
interface OpenOptions { background?: boolean; sourceId?: string | null }
function addTab(location: TabLocation, { background, sourceId }: OpenOptions, closed?: Closed) {
  if (!canAddTab()) return false;
  const { tabs, activeId } = state();
  const source = sourceId === null ? undefined : tabs.find((item) => item.id === sourceId) ?? activeTab();
  const tab = newTab(location, source);
  if (location.path === friends) fresh.add(tab.id);
  const next = tabs.slice();
  if (closed) {
    tab.pinned = closed.pinned;
    const first = pinnedCount(tabs);
    next.splice(tab.pinned ? Math.min(first, closed.index) : Math.max(first, closed.index), 0, tab);
  } else next.push(tab);
  const focus = !background || !activeId;
  set({ ...track(location), picker: false, tabs: next, ...focus && { activeId: tab.id,
    pair: activeId ? { opener: activeId, child: tab.id, fromPinned: false } : undefined } });
  if (focus) {
    navigate(tab.path, { replace: true, exact: true });
    const channel = getChannel(tab.channelId);
    if (channel?.guild_id && isVoiceChannel(channel)) emit("CHANNEL_TAB_OPEN_VOICE_CHAT", channel.id);
  }
  return true;
}
export function openTab(path: string, options: OpenOptions = {}) {
  if (!state().treatment) return false;
  const location = tabLocation(path);
  return !!location && addTab(location, options);
}
export function reopenTab() {
  const closed = state().recent.find((row) => tabLocation(row.location.path));
  if (closed) addTab(closed.location, { sourceId: null }, closed);
}

export function switchTab(id: string) {
  const { tabs, pair, activeId } = state();
  const tab = tabs.find((item) => item.id === id);
  if (!tab || activeId === id || !tabLocation(tab.path)) return;
  const keep = pair && (activeId === pair.opener && id === pair.child || pair.fromPinned && activeId === pair.child && id === pair.opener);
  set({ activeId: id, pair: keep ? pair : undefined, picker: false });
  navigate(tab.path, { replace: true, exact: true });
}
export function switchToOpenChannelTab(channelId: string) {
  if (activeTab()?.channelId === channelId) return false;
  const match = state().tabs.find((item) => item.channelId === channelId && tabLocation(item.path));
  if (!match) return false;
  switchTab(match.id);
  return state().activeId === match.id;
}
export function cycleTab(step: -1 | 1) {
  const { activeId, tabs } = state();
  const index = tabs.findIndex((tab) => tab.id === activeId);
  for (let i = 1; i < tabs.length; i++) {
    const tab = tabs[(index + step * i + tabs.length) % tabs.length];
    if (tabLocation(tab.path)) return switchTab(tab.id);
  }
}

export function moveTab(id: string, toIndex: number) {
  const { tabs } = state();
  const from = tabs.findIndex((tab) => tab.id === id);
  if (from < 0 || !Number.isInteger(toIndex)) return;
  const first = pinnedCount(tabs);
  const to = tabs[from].pinned ? Math.max(0, Math.min(first - 1, toIndex)) : Math.max(first, Math.min(tabs.length - 1, toIndex));
  if (to === from) return;
  const next = tabs.slice();
  next.splice(from, 1);
  next.splice(to, 0, tabs[from]);
  set({ tabs: next });
}
export function pinTab(id: string, pinned: boolean) {
  const { tabs } = state();
  const tab = tabs.find((entry) => entry.id === id);
  if (!tab || tab.pinned === pinned) return;
  const next = tabs.filter((entry) => entry !== tab);
  next.splice(pinnedCount(next), 0, { ...tab, pinned });
  set({ tabs: next });
}

function removeTabs(remove: (tab: ChannelTab, index: number) => boolean, fallback?: string, remember = true) {
  const { tabs, activeId, pair } = state();
  const keep = tabs.filter((tab, index) => !remove(tab, index));
  if (!keep.length || keep.length === tabs.length) return;
  let recent = state().recent;
  for (let i = tabs.length - 1; i >= 0; i--) {
    const tab = tabs[i];
    if (keep.includes(tab)) continue;
    fresh.delete(tab.id);
    const location = tab.entries[tab.index];
    if (remember && tabLocation(location.path)) {
      recent = [{ location, pinned: tab.pinned, index: i }, ...recent.filter((item) => !same(item.location, location))].slice(0, 10);
    }
  }
  const has = (id: string) => keep.some((tab) => tab.id === id);
  const changes = { tabs: keep, recent, pair: pair && has(pair.child) && has(pair.opener) ? pair : undefined };
  if (activeId && has(activeId)) return set(changes);
  const index = tabs.findIndex((tab) => tab.id === activeId);
  const preferred = fallback ?? (pair?.child === activeId ? pair.opener : pair?.opener === activeId ? pair.child : undefined);
  const target = keep.find((tab) => tab.id === preferred && tabLocation(tab.path)) ??
    keep.find((tab) => tabs.indexOf(tab) > index && tabLocation(tab.path)) ?? keep.findLast((tab) => tabLocation(tab.path));
  const next = target ?? newTab({ path: friends });
  set({ ...changes, tabs: target ? keep : [next], activeId: next.id, picker: false });
  navigate(next.path, { replace: true, exact: true });
}
export function closeTab(id: string) {
  removeTabs((tab) => tab.id === id);
}
export function closeOtherTabs(id: string, mode: "all" | "right") {
  const from = state().tabs.findIndex((tab) => tab.id === id);
  if (from >= 0) removeTabs((tab, i) => !tab.pinned && tab.id !== id && (mode === "all" || i > from), id);
}

on<{ id: string }>(["CHANNEL_DELETE", "THREAD_DELETE"], ({ id }) => {
  const { activeId, treatment } = state();
  if (treatment) removeTabs((tab) => tab.id !== activeId && tab.channelId === id, undefined, false);
});

export function tabClick(event: React.MouseEvent, path: string) {
  if (!state().treatment || event.button !== 1 && !(event.button === 0 && (isMac ? event.metaKey : event.ctrlKey))) return false;
  event.preventDefault();
  event.stopPropagation();
  openTab(path, { background: true });
  return true;
}
export function preventTabAutoscroll(event: React.MouseEvent) {
  if (state().treatment && event.button === 1) event.preventDefault();
}
