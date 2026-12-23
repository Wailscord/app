import type { Channel } from "@/discord/types";
import { compareIds } from "@/utils/snowflake";
import { getActiveThreads, getChannel, isThread, isVoiceChannel } from "./channel";
import { isThreadListed } from "./channelAccess";
import { canSeeFavorite, getFavorites, isThreadFavorite, type Favorite } from "./favorites";
import { getChannelUnreadState, getMentionCount } from "./readState";
import { getSelectedChannelId } from "./selected";
import { isChannelMuted } from "./userGuildSettings";

export interface FavoriteRow {
  entry: Favorite;
  channel: Channel;
  threads: Channel[];
}

export interface FavoriteGroup {
  category: Favorite | null;
  rows: FavoriteRow[];
}

const byPosition = (a: FavoriteRow, b: FavoriteRow) =>
  Number(isVoiceChannel(a.channel)) - Number(isVoiceChannel(b.channel)) || a.entry.position - b.entry.position || compareIds(a.entry.id, b.entry.id);

export function getFavoriteGroups(entries = getFavorites()): FavoriteGroup[] {
  const root: FavoriteGroup = { category: null, rows: [] };
  const groups = new Map<string, FavoriteGroup>();
  for (const entry of Object.values(entries)) if (entry.category) groups.set(entry.id, { category: entry, rows: [] });
  for (const entry of Object.values(entries)) {
    const channel = entry.category ? undefined : getChannel(entry.id);
    if (!channel || !canSeeFavorite(channel)) continue;
    (groups.get(entry.parentId ?? "") ?? root).rows.push({ entry, channel, threads: [] });
  }
  const named = Array.from(groups.values()).sort((a, b) => (a.category?.position ?? 0) - (b.category?.position ?? 0));
  for (const { rows } of [root, ...named]) rows.sort(byPosition);
  return [root, ...named];
}

function listedThreads(channel: Channel, selected: Channel | undefined, open: boolean) {
  if (!channel.guild_id || isThread(channel)) return [];
  return getActiveThreads(channel.guild_id, channel.id).filter((thread) => {
    if (!isThreadListed(thread, selected?.id)) return false;
    if (open || thread.id === selected?.id) return true;
    const { unread, mentionCount } = getChannelUnreadState(thread.id);
    return unread || mentionCount > 0;
  });
}

export function shownFavorites(connected?: string | null): FavoriteGroup[] {
  const selected = getChannel(getSelectedChannelId());
  return getFavoriteGroups().map(({ category, rows }) => {
    const shown: FavoriteRow[] = [];
    for (const row of rows) {
      const { channel } = row;
      const open = channel.id === connected || channel.id === selected?.id || selected?.parent_id === channel.id;
      const threads = listedThreads(channel, selected, open || !category?.collapsed);
      const hidden = category?.collapsed && !open && !threads.length && !getMentionCount(channel.id) &&
        (isVoiceChannel(channel) || isChannelMuted(channel.guild_id, channel.id) || !getChannelUnreadState(channel.id).unread);
      if (!hidden) shown.push({ ...row, threads });
    }
    return { category, rows: shown };
  });
}

export function favoriteOrder(): Channel[] {
  return shownFavorites().flatMap(({ rows }) => rows.flatMap(({ channel, threads }) => [channel, ...threads]));
}

export function missingFavoriteThreads(entries = getFavorites()): string[] {
  return Object.values(entries).filter((entry) => isThreadFavorite(entry) && !getChannel(entry.id)).map(({ id }) => id);
}

export interface FavoritePlace { parentId: string | null; anchor?: string; after?: boolean; first?: boolean }

const sameKind = (a: Channel, b: Channel) => isVoiceChannel(a) === isVoiceChannel(b);

export function favoritePeers(id: string, parentId: string | null, groups = getFavoriteGroups()): Favorite[] {
  if (getFavorites()[id]?.category) return groups.flatMap(({ category }) => category ?? []);
  const channel = getChannel(id);
  const rows = groups.find(({ category }) => (category?.id ?? null) === parentId)?.rows ?? [];
  return channel ? rows.filter((row) => sameKind(row.channel, channel)).map(({ entry }) => entry) : [];
}

export function favoriteMoves(id: string, { parentId, anchor, after, first }: FavoritePlace) {
  const entry = getFavorites()[id];
  if (!entry) return [];
  const peers = favoritePeers(id, parentId).filter((peer) => peer.id !== id);
  let to = first ? 0 : peers.length;
  if (anchor) {
    to = peers.findIndex((peer) => peer.id === anchor);
    if (to < 0) return [];
    if (after) to++;
  }
  peers.splice(to, 0, entry);
  const base = Math.min(...peers.map(({ position }) => position));
  const reparent = !entry.category && entry.parentId !== parentId;
  return peers.flatMap((peer, index): { id: string; position: number; parentId?: string | null }[] => {
    const moved = peer === entry && reparent;
    if (peer.position === base + index && !moved) return [];
    return [{ id: peer.id, position: base + index, ...moved && { parentId } }];
  });
}
