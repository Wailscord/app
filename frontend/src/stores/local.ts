import { getChannel, isVoiceChannel } from "./channel";
import { defineStore, readJSON, touch, writeJSON, type Versioned } from "./core";
import { on } from "./dispatcher";
import type { ReadyPayload } from "./normalize";
import { getCurrentUserId } from "./user";

interface ExpandedFoldersState extends Versioned {
  expanded: Set<string>;
}

const foldersKey = (id: string) => `ExpandedGuildFolderStore:${id}`;

export const useExpandedFoldersStore = defineStore<ExpandedFoldersState>(() => ({
  v: 0,
  expanded: new Set(),
}));

export function toggleFolder(folderId: string): void {
  const { expanded } = useExpandedFoldersStore.getState();
  if (!expanded.delete(folderId)) expanded.add(folderId);
  const me = getCurrentUserId();
  if (me != null) writeJSON(foldersKey(me), [...expanded]);
  touch(useExpandedFoldersStore);
}

export const isFolderExpanded = (folderId: string) => useExpandedFoldersStore.getState().expanded.has(folderId);
export const useFolderExpanded = (folderId: string) => useExpandedFoldersStore((s) => s.expanded.has(folderId));

const hiddenNamesKey = (id: string) => `collapsedChannels:${id}`;
const useHiddenNames = defineStore(() => ({ v: 0, ids: new Set<string>() }));
export const useVoiceNamesHidden = (channelId: string) => useHiddenNames(s => s.ids.has(channelId));

export function toggleVoiceNames(channelId: string, account: string) {
  const channel = getChannel(channelId);
  if (!channel || !isVoiceChannel(channel) || account !== getCurrentUserId()) return;
  const { ids } = useHiddenNames.getState();
  if (!ids.delete(channelId)) ids.add(channelId);
  touch(useHiddenNames);
  writeJSON(hiddenNamesKey(account), [...ids]);
}

interface DraftState extends Versioned {
  drafts: Map<string, string>;
}

const draftsKey = (id: string) => `DraftStore:${id}`;

export const useDraftStore = defineStore<DraftState>(() => ({
  v: 0,
  drafts: new Map(),
}));

on<ReadyPayload>("READY", ({ user }) => {
  const drafts = readJSON<Record<string, string>>(draftsKey(user.id), {});
  useDraftStore.setState({ drafts: new Map(Object.entries(drafts)) });
  useExpandedFoldersStore.setState({ expanded: new Set(readJSON<string[]>(foldersKey(user.id), [])) });
  const stored = readJSON<unknown>(hiddenNamesKey(user.id), []);
  const hidden: string[] = Array.isArray(stored) ? stored : [];
  const ids = new Set(hidden.filter(id => {
    const channel = getChannel(id);
    return channel && isVoiceChannel(channel);
  }));
  useHiddenNames.setState({ ids });
  if (ids.size !== hidden.length) writeJSON(hiddenNamesKey(user.id), [...ids]);
});

export function setDraft(channelId: string, text: string): void {
  const { drafts } = useDraftStore.getState();
  if ((drafts.get(channelId) ?? "") === text) return;
  drafts.delete(channelId);
  if (text !== "") drafts.set(channelId, text);
  const me = getCurrentUserId();
  if (me != null) writeJSON(draftsKey(me), Object.fromEntries(drafts));
  touch(useDraftStore);
}

export const getDraft = (channelId: string) => useDraftStore.getState().drafts.get(channelId) ?? "";
export const useDraft = (channelId: string) => useDraftStore((s) => s.drafts.get(channelId) ?? "");
