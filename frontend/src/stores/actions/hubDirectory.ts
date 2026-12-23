import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { Permissions } from "@/utils/permissions";
import { getChannel } from "../channel";
import { defineStore, touch } from "../core";
import { getGuild } from "../guild";
import { can } from "../permission";
import { useUserStore } from "../user";
import { api } from "./messages";

export interface HubEntry {
  channelId: string;
  guildId: string;
  createdAt: string;
  description: string;
  category: number;
  name: string;
  icon: string | null;
  splash: string | null;
  features: string[];
  members?: number;
  online?: number;
  featured: boolean;
}

interface EntryResponse {
  type: number;
  directory_channel_id: string;
  entity_id: string;
  created_at: string;
  description?: string | null;
  primary_category_id?: number;
  guild?: Pick<Guild, "name"> & {
    icon?: string | null; splash?: string | null; features?: string[];
    approximate_member_count?: number; approximate_presence_count?: number; featurable_in_directory?: boolean;
  };
}

interface Directory {
  entries?: Map<string, HubEntry>;
  counts: Record<string, number>;
  own: Set<string>;
  category: number;
  query: string;
  searching: boolean;
  results: HubEntry[];
}

export const ALL_CATEGORIES = -1, UNCATEGORIZED = 0;
const searchTTL = 120_000;
const store = defineStore(() => ({ v: 0, channels: new Map<string, Directory>() }));
const searches = new Map<string, { at: number; auth: object | null; results: HubEntry[] }>();

function directory(channelId: string): Directory {
  const { channels } = store.getState();
  let value = channels.get(channelId);
  if (!value) {
    value = { counts: {}, own: new Set(), category: ALL_CATEGORIES, query: "", searching: false, results: [] };
    channels.set(channelId, value);
  }
  return value;
}

export function useHubDirectory(channelId: string): Directory {
  store();
  return directory(channelId);
}

function entry(value: EntryResponse): HubEntry[] {
  if (value.type !== 0 || !value.guild) return [];
  const { guild } = value;
  return [{
    channelId: value.directory_channel_id, guildId: value.entity_id, createdAt: value.created_at, description: value.description ?? "",
    category: value.primary_category_id ?? UNCATEGORIZED, name: guild.name, icon: guild.icon ?? null, splash: guild.splash ?? null,
    features: guild.features ?? [], members: guild.approximate_member_count, online: guild.approximate_presence_count,
    featured: guild.featurable_in_directory === true,
  }];
}

async function own<T>(request: Promise<T>): Promise<T> {
  const { authSession } = useUserStore.getState();
  const result = await request;
  if (authSession !== useUserStore.getState().authSession) throw new DOMException("The Discord session changed", "AbortError");
  return result;
}

export async function loadHubDirectory(channelId: string) {
  const path = `/channels/${channelId}/directory-entries`;
  const [entries, counts] = await Promise.allSettled([own(api<EntryResponse[]>("GET", path)), own(api<Record<string, number>>("GET", `${path}/counts`))]);
  const value = directory(channelId);
  if (entries.status === "fulfilled") value.entries = new Map(entries.value.flatMap(entry).map((item) => [item.guildId, item]));
  if (counts.status === "fulfilled") value.counts = counts.value;
  touch(store);
  if (entries.status === "rejected") throw entries.reason;
}

export async function searchHub(channelId: string, query: string) {
  const value = directory(channelId), key = `${channelId}:${query}`, auth = useUserStore.getState().authSession;
  const cached = searches.get(key);
  value.query = query;
  if (cached?.auth === auth && Date.now() - cached.at < searchTTL) {
    value.results = cached.results;
    value.searching = false;
    return touch(store);
  }
  value.searching = true;
  touch(store);
  try {
    const rows = await own(api<EntryResponse[]>("GET", `/channels/${channelId}/directory-entries/search`, undefined, { query: [query] }));
    const results = bySize(rows.flatMap(entry));
    searches.set(key, { at: Date.now(), auth, results });
    if (value.query === query) value.results = results;
  } catch {
    if (value.query === query) value.results = [];
  } finally {
    if (value.query === query) { value.searching = false; touch(store); }
  }
}

export function clearHubSearch(channelId: string) {
  Object.assign(directory(channelId), { query: "", searching: false, results: [] });
  touch(store);
}

export function selectHubCategory(channelId: string, category: number) {
  directory(channelId).category = category;
  touch(store);
}

export async function loadOwnHubEntries(channelId: string, guildIds: string[]) {
  if (!guildIds.length) return;
  const rows = await own(api<EntryResponse[]>("GET", `/channels/${channelId}/directory-entries/list`, undefined, { entity_ids: guildIds }));
  directory(channelId).own = new Set(rows.map((row) => row.entity_id));
  touch(store);
}

function count(value: Directory, category: number, change: number) {
  value.counts = { ...value.counts, [category]: Math.max(0, (value.counts[category] ?? 0) + change) };
}

function remember(channelId: string, response: EntryResponse) {
  const [item] = entry(response), value = directory(channelId);
  if (!item) return;
  const old = value.entries?.get(item.guildId);
  value.entries = new Map(value.entries).set(item.guildId, { ...old, ...item });
  if (old?.category !== item.category) {
    if (old) count(value, old.category, -1);
    count(value, item.category, 1);
  }
  touch(store);
}

function assertChannel(channelId: string, allowed: boolean) {
  if (!getChannel(channelId) || !allowed) throw new Error(t("RW4lJz"));
}

export async function addToHub(channelId: string, guildId: string, description: string, category: number) {
  assertChannel(channelId, can(Permissions.SEND_MESSAGES, getChannel(channelId)));
  remember(channelId, await own(api<EntryResponse>("POST", `/channels/${channelId}/directory-entry/${guildId}`, { description, primary_category_id: category })));
}

export function canManageHubEntry({ channelId, guildId }: Pick<HubEntry, "channelId" | "guildId">) {
  return can(Permissions.ADMINISTRATOR, getGuild(guildId)) || can(Permissions.MANAGE_MESSAGES, getChannel(channelId));
}

export async function editHubEntry(item: HubEntry, description: string, category: number) {
  const { channelId, guildId } = item;
  assertChannel(channelId, canManageHubEntry(item));
  remember(channelId, await own(api<EntryResponse>("PATCH", `/channels/${channelId}/directory-entry/${guildId}`, { description, primary_category_id: category })));
}

export async function removeFromHub(item: HubEntry) {
  const { channelId, guildId, category } = item;
  assertChannel(channelId, canManageHubEntry(item));
  await own(api("DELETE", `/channels/${channelId}/directory-entry/${guildId}`));
  const value = directory(channelId);
  value.entries = new Map(value.entries);
  if (value.entries.delete(guildId)) count(value, category, -1);
  value.own = new Set(value.own);
  value.own.delete(guildId);
  value.results = value.results.filter((result) => result.guildId !== guildId);
  searches.clear();
  touch(store);
}

function bySize(entries: HubEntry[]) {
  return entries.sort((a, b) => (b.members ?? 0) - (a.members ?? 0));
}

export function hubSections({ entries, category }: Pick<Directory, "entries" | "category">): { newest: HubEntry[]; rest: HubEntry[] } {
  const all = [...entries?.values() ?? []];
  if (category !== ALL_CATEGORIES) return { newest: [], rest: bySize(all.filter((item) => item.category === category)) };
  const newest = all.filter((item) => item.featured).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 5);
  return { newest, rest: bySize(all.filter((item) => !newest.includes(item))) };
}
