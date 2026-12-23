import { ChannelType, type Channel } from "@/discord/types";
import { timestampFromId } from "@/utils/snowflake";
import { getChannel, isPrivateChannel, isThread } from "./channel";
import { getGuilds } from "./guild";
import { can } from "./permission";
import { getMentionCount, hasUnread } from "./readState";
import { getUserExperimentBucket } from "./experiments";
import { getCurrentUser } from "./user";
import { setting, useUserSettingsStore, type ProtoJSON } from "./userSettings";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";

export const FAVORITES = "@favorites";
export const MAX_FAVORITES = 200;
export const AUTO_ADDED_CATEGORY = "Auto-Added Threads";
export const PRUNE_DAYS = [0, 7, 14];

const openInFavorites = murmurhash3("2026-10-open-in-favorites-guild");
const threadTypes = new Set<number>([ChannelType.ANNOUNCEMENT_THREAD, ChannelType.PUBLIC_THREAD, ChannelType.PRIVATE_THREAD, ChannelType.MEDIA_THREAD]);

export type AutoAddThreads = "never" | "own-category" | "per-guild";
export type PruneScope = "auto-added" | "all";

export interface Favorite {
  id: string;
  nickname: string | null;
  category: boolean;
  channelType?: number;
  position: number;
  parentId: string | null;
  collapsed: boolean;
}

export type FavoriteMap = Readonly<Record<string, Favorite>>;

export function isFavoriteCategory(entry: ProtoJSON) {
  return entry.type === "CATEGORY" || entry.type === 2;
}

function parse(id: string, raw: ProtoJSON): Favorite {
  const parent = raw.parentId;
  const wrapped = raw.channelType as { value?: number } | number | null | undefined;
  const channelType = typeof wrapped === "object" ? wrapped?.value : wrapped;
  return {
    id, category: isFavoriteCategory(raw), channelType, position: Number(raw.position ?? 0), collapsed: raw.collapsed === true,
    nickname: typeof raw.nickname === "string" && raw.nickname ? raw.nickname : null,
    parentId: parent == null || String(parent) === "0" ? null : String(parent),
  };
}

const none: FavoriteMap = {};
let source: unknown;
let favorites = none;

export function getFavorites(): FavoriteMap {
  const raw = setting("favorites", "favoriteChannels");
  if (raw !== source) {
    source = raw;
    favorites = raw ? Object.fromEntries(Object.entries(raw).flatMap(([id, entry]) => entry ? [[id, parse(id, entry as ProtoJSON)]] : [])) : none;
  }
  return favorites;
}

export const useFavorites = () => useUserSettingsStore(getFavorites);

export const isFavorite = (id: string | null | undefined) => id != null && getFavorites()[id] != null;

export function isInFavorites(channel: Channel) {
  return isFavorite(channel.id) || isThread(channel) && isFavorite(channel.parent_id);
}

export function favoritesVisible(): boolean {
  const visible = setting("favorites", "guildVisible");
  return typeof visible === "boolean" ? visible : Object.keys(getFavorites()).length > 0;
}

export const favoritesMuted = () => setting("favorites", "muted") === true;

export function autoAddThreads(): AutoAddThreads {
  if (!favoritesVisible() || setting("favorites", "autoAddJoinedThreads") !== true) return "never";
  return setting("favorites", "autoAddJoinedThreadsPerGuild") === true ? "per-guild" : "own-category";
}

export const prunesThreads = () => setting("favorites", "pruneInactiveThreads") !== false && favoritesVisible();
export const pruneDays = () => Number(setting("favorites", "pruneInactiveThreadsDays") ?? 0);
export const pruneScope = (): PruneScope => setting("favorites", "pruneAllFavoritedThreads") === true ? "all" : "auto-added";

export function favoriteLimit() {
  const nitro = getCurrentUser()?.premium_type === 2;
  const limit = nitro ? MAX_FAVORITES : 3;
  let count = 0;
  for (const entry of Object.values(getFavorites())) {
    if (!entry.category && (getChannel(entry.id) || isThreadFavorite(entry))) count++;
  }
  return { limit, canUpsell: !nitro, full: count >= limit };
}

export function isThreadFavorite({ channelType }: Pick<Favorite, "channelType">) {
  return channelType != null && threadTypes.has(channelType);
}

export function canSeeFavorite(channel: Channel) {
  return isPrivateChannel(channel) || can(Permissions.VIEW_CHANNEL, channel);
}

export function favoriteCategories(entries = getFavorites()): Favorite[] {
  return Object.values(entries).filter((entry) => entry.category).sort((a, b) => a.position - b.position);
}

export function autoAddedCategories(entries = getFavorites()): string[] {
  const names = new Set([AUTO_ADDED_CATEGORY.toLowerCase()]);
  if (autoAddThreads() === "per-guild") for (const { name } of getGuilds()) names.add(name.trim().toLowerCase());
  return Object.values(entries).filter(({ category, nickname }) => category && nickname && names.delete(nickname.trim().toLowerCase())).map(({ id }) => id);
}

export function inactiveThreads(days: number, scope: PruneScope, entries = getFavorites()): string[] {
  if (!Number.isSafeInteger(days) || days < 0) return [];
  const categories = scope === "all" ? null : autoAddedCategories(entries);
  const cutoff = Date.now() - days * 86_400_000;
  return Object.values(entries).filter((entry) => {
    const thread = getChannel(entry.id);
    if (entry.category || !thread || !isThread(thread) || !thread.thread_metadata || categories && !categories.includes(entry.parentId ?? "")) return false;
    if (!canSeeFavorite(thread) || hasUnread(thread.id) || getMentionCount(thread.id) > 0) return false;
    if (thread.thread_metadata.archived) return true;
    const active = Math.max(timestampFromId(thread.last_message_id ?? thread.id), Date.parse(thread.thread_metadata.archive_timestamp) || 0);
    return days > 0 && active < cutoff;
  }).map(({ id }) => id);
}

export function opensInFavorites(channel: Channel) {
  return favoritesVisible() && isInFavorites(channel) && getUserExperimentBucket(openInFavorites) === 1;
}
