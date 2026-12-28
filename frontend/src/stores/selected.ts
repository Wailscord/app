import { defineStore, readJSON, touch, writeJSON, type Versioned } from "./core";
import { on } from "./dispatcher";
import type { ReadyPayload } from "./normalize";
import { getCurrentUserId } from "./user";

interface SelectedGuildState extends Versioned {
  guildId: string | null;
  lastGuildId: string | null;
}

interface SelectedChannelState extends Versioned {
  channelId: string | null;
  lastByGuild: Record<string, string>;
}

const lastKey = (id: string) => `SelectedChannelStore:${id}`;

export const useSelectedGuildStore = defineStore<SelectedGuildState>(() => ({ v: 0, guildId: null, lastGuildId: null }));
export const useSelectedChannelStore = defineStore<SelectedChannelState>(() => ({
  v: 0,
  channelId: null,
  lastByGuild: {},
}));

on<ReadyPayload>("READY", ({ user }) => {
  useSelectedChannelStore.setState({ lastByGuild: readJSON<Record<string, string>>(lastKey(user.id), {}) });
});

export function select(guildId: string | null, channelId: string | null, view?: string): void {
  useSelectedGuildStore.setState(!view && guildId == null ? { guildId } : { guildId, lastGuildId: view ?? guildId });
  const s = useSelectedChannelStore.getState();
  const key = view ?? guildId ?? "@me";
  const lastByGuild = channelId != null && s.lastByGuild[key] !== channelId ? { ...s.lastByGuild, [key]: channelId } : s.lastByGuild;
  const me = getCurrentUserId();
  if (me != null && lastByGuild !== s.lastByGuild) writeJSON(lastKey(me), lastByGuild);
  useSelectedChannelStore.setState({ channelId, lastByGuild });
  touch(useSelectedGuildStore);
  touch(useSelectedChannelStore);
}

export const getSelectedGuildId = () => useSelectedGuildStore.getState().guildId;
export const getSelectedChannelId = () => useSelectedChannelStore.getState().channelId;
const sideThreads = new Set<string>();

export function holdSideThread(threadId: string): () => void {
  sideThreads.add(threadId);
  return () => { sideThreads.delete(threadId); };
}

export const isSideThread = (threadId: string) => sideThreads.has(threadId);
export const isChannelOpen = (channelId: string) => getSelectedChannelId() === channelId || isSideThread(channelId);

export function getOpenChannelIds(): string[] {
  const selected = getSelectedChannelId();
  return selected == null ? [...sideThreads] : [selected, ...sideThreads];
}

export const getLastChannel = (guildId: string | null) => useSelectedChannelStore.getState().lastByGuild[guildId ?? "@me"];

export const useSelectedGuildId = () => useSelectedGuildStore((s) => s.guildId);
export const useSelectedChannelId = () => useSelectedChannelStore((s) => s.channelId);

function forget(channelId: string): void {
  const s = useSelectedChannelStore.getState();
  if (!Object.values(s.lastByGuild).includes(channelId)) return;
  const lastByGuild = Object.fromEntries(Object.entries(s.lastByGuild).filter(([, c]) => c !== channelId));
  const me = getCurrentUserId();
  if (me != null) writeJSON(lastKey(me), lastByGuild);
  useSelectedChannelStore.setState({ lastByGuild });
}

on<{ id: string }>(["CHANNEL_DELETE", "THREAD_DELETE"], (c) => forget(c.id));
