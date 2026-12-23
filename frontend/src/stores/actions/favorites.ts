import type { Channel } from "@/discord/types";
import { channelPath, getRoute, navigate } from "@/router";
import { idFromTimestamp } from "@/utils/snowflake";
import { getChannel, isThread } from "../channel";
import { afterBatch, batch } from "../core";
import { emit, on } from "../dispatcher";
import {
  AUTO_ADDED_CATEGORY, autoAddThreads, canSeeFavorite, FAVORITES, favoriteLimit, favoritesVisible, inactiveThreads, isFavorite, isFavoriteCategory,
  isThreadFavorite, MAX_FAVORITES, pruneDays, pruneScope, prunesThreads, type AutoAddThreads, type PruneScope,
} from "../favorites";
import { favoriteOrder, missingFavoriteThreads } from "../favoritesSidebar";
import { getGuild } from "../guild";
import { getSelectedChannelId } from "../selected";
import { getCurrentUserId } from "../user";
import { setting, type ProtoJSON } from "../userSettings";
import { api } from "./messages";
import { updateUserSettings } from "./misc";

type Entries = Record<string, ProtoJSON>;
export type FavoriteLimit = { limit: number; canUpsell: boolean };
export type FavoriteTarget = { parentId: string | null } | { categoryName: string };
export interface FavoriteMove { id: string; position?: number; parentId?: string | null }

function edit(change: (entries: Entries) => ProtoJSON | false | void): Promise<void> {
  return updateUserSettings(() => {
    const entries = structuredClone((setting("favorites", "favoriteChannels") ?? {}) as Entries);
    const rest = change(entries);
    return rest === false ? null : { favorites: { favoriteChannels: entries, ...rest } };
  });
}

function channelTypeOf(entry: ProtoJSON) {
  const type = entry.channelType as { value?: number } | number | null | undefined;
  return typeof type === "object" ? type?.value : type;
}

function clean(entries: Entries) {
  for (const [id, entry] of Object.entries(entries)) {
    if (entry && isFavoriteCategory(entry)) continue;
    const channel = getChannel(id);
    if (entry && !channel && isThreadFavorite({ channelType: channelTypeOf(entry) })) continue;
    if (!entry || !channel || !canSeeFavorite(channel)) delete entries[id];
    else entry.channelType ??= channel.type;
  }
}

const nextPosition = (entries: Entries) => Object.values(entries).reduce((max, entry) => Math.max(max, Number(entry.position ?? 0)), 0) + 1;

function limitReached(entries: Entries, category: boolean): FavoriteLimit | undefined {
  clean(entries);
  const all = Object.values(entries);
  if (all.length >= MAX_FAVORITES) return { limit: MAX_FAVORITES, canUpsell: false };
  const { limit, canUpsell } = favoriteLimit();
  if (!category && all.filter((entry) => !isFavoriteCategory(entry)).length >= limit) return { limit, canUpsell };
}

function findCategory(entries: Entries, name: string) {
  const wanted = name.trim().toLowerCase();
  return Object.keys(entries).find((id) => isFavoriteCategory(entries[id]) && String(entries[id].nickname ?? "").trim().toLowerCase() === wanted);
}

function putCategory(entries: Entries, nickname: string) {
  const id = idFromTimestamp(Date.now());
  entries[id] = { nickname, type: "CATEGORY", position: nextPosition(entries), parentId: "0" };
  return id;
}

export async function addFavorites(ids: readonly string[], target: FavoriteTarget, silent = false) {
  const wanted = ids.filter((id) => !isFavorite(id));
  if (!wanted.length) return { added: false };
  const show = !favoritesVisible() && !silent;
  let reached: FavoriteLimit | undefined;
  let added = false;
  await edit((entries) => {
    let parentId = "parentId" in target ? target.parentId ?? "0" : undefined;
    for (const id of wanted) {
      if (entries[id]) continue;
      reached = limitReached(entries, false);
      if (reached) break;
      if (parentId == null && "categoryName" in target) {
        parentId = findCategory(entries, target.categoryName) ?? putCategory(entries, target.categoryName);
        reached = limitReached(entries, false);
        if (reached) break;
      }
      if (!parentId || !entries[parentId] || !isFavoriteCategory(entries[parentId])) parentId = "0";
      entries[id] = { nickname: "", type: "REFERENCE_ORIGINAL", channelType: getChannel(id)?.type, position: nextPosition(entries), parentId };
      added = true;
    }
    return added && (show ? { guildVisible: true } : {});
  });
  return { added, reached };
}

function leave(ids: readonly string[]) {
  const route = getRoute();
  if (route.name !== "channel" || !route.favorites || !route.channelId || !ids.includes(route.channelId)) return;
  const order = favoriteOrder().map(({ id }) => id);
  const rest = (id: string) => !ids.includes(id);
  navigate(channelPath(FAVORITES, order.slice(0, Math.max(0, order.indexOf(route.channelId))).findLast(rest) ?? order.find(rest)));
}

export function removeFavorite(id: string): Promise<void> {
  leave([id]);
  return edit((entries) => {
    if (!entries[id]) return false;
    if (isFavoriteCategory(entries[id])) for (const entry of Object.values(entries)) if (String(entry.parentId) === id) entry.parentId = "0";
    delete entries[id];
    clean(entries);
  });
}

export const renameFavorite = (id: string, nickname: string) => edit((entries) => {
  if (!entries[id]) return false;
  entries[id].nickname = nickname;
});

export async function createFavoriteCategory(name: string): Promise<FavoriteLimit | undefined> {
  let reached: FavoriteLimit | undefined;
  await edit((entries) => {
    reached = limitReached(entries, true);
    if (reached) return false;
    putCategory(entries, name.trim());
  });
  return reached;
}

export const moveFavorites = (moves: readonly FavoriteMove[]) => edit((entries) => {
  let changed = false;
  for (const { id, position, parentId } of moves) {
    const entry = entries[id];
    if (!entry) continue;
    changed = true;
    if (position != null) entry.position = position;
    if (parentId !== undefined) entry.parentId = parentId && entries[parentId] && isFavoriteCategory(entries[parentId]) ? parentId : "0";
  }
  return changed && {};
});

export const collapseFavorites = (collapsed: boolean, id: string) => edit((entries) => {
  if (!entries[id] || (entries[id].collapsed === true) === collapsed) return false;
  entries[id].collapsed = collapsed;
});

export const showFavorites = (visible: boolean) => updateUserSettings(() => setting("favorites", "guildVisible") === visible ? null : { favorites: { guildVisible: visible } });

export const resetFavorites = () => updateUserSettings({ favorites: {
  favoriteChannels: {}, guildVisible: null, muted: false, autoAddJoinedThreads: false, autoAddJoinedThreadsPerGuild: false,
  pruneInactiveThreads: null, pruneInactiveThreadsDays: 0, pruneAllFavoritedThreads: false,
} });

export async function saveFavoriteThreads(mode: AutoAddThreads, prune: boolean, days: number, scope: PruneScope): Promise<FavoriteLimit | undefined> {
  let reached: FavoriteLimit | undefined;
  await edit((entries) => {
    if (mode === "own-category" && !findCategory(entries, AUTO_ADDED_CATEGORY)) {
      reached = limitReached(entries, true);
      if (!reached) putCategory(entries, AUTO_ADDED_CATEGORY);
    }
    return {
      ...!reached && { autoAddJoinedThreads: mode !== "never", autoAddJoinedThreadsPerGuild: mode === "per-guild" },
      pruneInactiveThreads: prune, ...prune && { pruneInactiveThreadsDays: days, pruneAllFavoritedThreads: scope === "all" },
    };
  });
  return reached;
}

let lookups = new Map<string, "loading" | "missing">();
on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE"], () => { lookups = new Map(); });

export const favoriteThreadsLoading = () => missingFavoriteThreads().some((id) => lookups.get(id) !== "missing");

export async function loadFavoriteThreads(): Promise<void> {
  const session = lookups;
  const ids = missingFavoriteThreads().filter((id) => !session.has(id)).slice(0, MAX_FAVORITES);
  if (!ids.length) return;
  for (const id of ids) session.set(id, "loading");
  try {
    const { items } = await api<{ items: Channel[] }>("POST", "/threads/bulk", { thread_ids: ids });
    if (session !== lookups) return;
    batch(() => {
      for (const thread of items) if (ids.includes(thread.id) && isThread(thread) && !getChannel(thread.id)) emit("THREAD_CREATE", thread);
    });
    for (const id of ids) {
      if (getChannel(id)) session.delete(id);
      else session.set(id, "missing");
    }
  } catch (error) {
    for (const id of ids) session.delete(id);
    throw error;
  }
}

export async function pruneFavoriteThreads(): Promise<void> {
  const ids = prunesThreads() ? inactiveThreads(pruneDays(), pruneScope()).filter((id) => id !== getSelectedChannelId()) : [];
  if (!ids.length) return;
  await edit((entries) => {
    const inactive = new Set(inactiveThreads(pruneDays(), pruneScope()));
    let changed = false;
    for (const id of ids) if (entries[id] && inactive.has(id)) changed = delete entries[id];
    return changed && {};
  });
}

async function addJoinedThread(id: string) {
  const mode = autoAddThreads();
  const thread = getChannel(id);
  if (mode === "never" || isFavorite(id) || !thread || !isThread(thread) || !canSeeFavorite(thread)) return;
  const guild = mode === "per-guild" ? getGuild(thread.guild_id)?.name.trim() : undefined;
  await addFavorites([id], { categoryName: guild || AUTO_ADDED_CATEGORY }, true);
}

const recent = (time: string | undefined) => time != null && Date.now() - Date.parse(time) < 60_000;

function follow(id: string, joined: boolean) {
  if (autoAddThreads() === "never") return;
  const account = getCurrentUserId();
  afterBatch(() => {
    if (account !== getCurrentUserId()) return;
    const change = joined ? addJoinedThread(id) : isFavorite(id) ? removeFavorite(id) : undefined;
    change?.catch((error: unknown) => console.error("[favorites] thread update failed", error));
  });
}

on<Channel>("THREAD_CREATE", ({ id, member }) => {
  if (recent(member?.join_timestamp)) follow(id, true);
});
on<{ id: string; user_id?: string; join_timestamp?: string }>("THREAD_MEMBER_UPDATE", ({ id, user_id, join_timestamp }) => {
  if ((user_id == null || user_id === getCurrentUserId()) && recent(join_timestamp)) follow(id, true);
});
on<{ id: string; added_members?: { user_id?: string }[]; removed_member_ids?: string[] }>("THREAD_MEMBERS_UPDATE", ({ id, added_members, removed_member_ids }) => {
  const me = getCurrentUserId();
  if (!me) return;
  if (removed_member_ids?.includes(me)) follow(id, false);
  else if (added_members?.some(({ user_id }) => user_id === me)) follow(id, true);
});
