import { createContext, useContext } from "react";
import { createStore, useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";
import {
  getChannel, getCurrentUserId, getDMChannelId, getMentionCount, getStatus, getTypingUsers, getUser,
  getVoiceStatesForChannel, hasUnread, isBlockedOrIgnored, isFriend, isJoinedGuild, isThread, isVoiceChannel,
  usePresenceStore, useReadStateStore, useRelationshipStore, useTypingStore, useUserStore, useVoiceStateStore,
} from "@/stores";
import { channelBarrier, useAccess } from "@/stores/channelAccess";
import { readJSON, writeJSON } from "@/stores/core";
import { useLurkingStore } from "@/stores/lurking";
import { getRolePreview } from "@/stores/rolePreview";
import { snowflake } from "@/utils/snowflake";
import { readable as readableMessageChannel } from "@/views/inbox/center/notificationAccess";

export type WidgetTab = "friends" | "messages" | "voice";
type Favorites = ReadonlyMap<string, number>;
const empty: string[] = [];

function allowed(tab: WidgetTab, id: string) {
  if (!snowflake(id)) return false;
  if (tab === "friends") return isFriend(id) && !!getUser(id) && !isBlockedOrIgnored(id);
  const channel = getChannel(id);
  if (!channel) return false;
  if (tab === "messages") return !isVoiceChannel(channel) && (!isThread(channel) || !!channel.member) && readableMessageChannel(channel);
  return isVoiceChannel(channel) && !!channel.guild_id && isJoinedGuild(channel.guild_id) && !getRolePreview(channel.guild_id) &&
    !channelBarrier(channel, channel.guild_id);
}

function messageChannel(tab: WidgetTab, id: string) {
  if (tab === "messages") return id;
  if (tab !== "friends") return;
  const dm = getChannel(getDMChannelId(id));
  if (dm && readableMessageChannel(dm)) return dm.id;
}

export function rankedWidgetFavorites(tab: WidgetTab, added: Favorites, friends?: Readonly<Record<string, number>>) {
  if (!added.size) return empty;
  const rows = [];
  for (const [id, at] of added) {
    if (!allowed(tab, id)) continue;
    const status = tab === "friends" && getStatus(id);
    const channel = messageChannel(tab, id);
    rows.push({ id, at, online: status === "online" || status === "idle" || status === "dnd",
      rank: tab === "friends" ? friends?.[id] ?? Infinity : Infinity,
      mention: !!channel && getMentionCount(channel) > 0, unread: !!channel && hasUnread(channel) });
  }
  return rows.sort((a, b) => Number(b.online) - Number(a.online) || a.rank - b.rank || Number(b.mention) - Number(a.mention) ||
    Number(b.unread) - Number(a.unread) || b.at - a.at || (a.id < b.id ? -1 : 1)).map((row) => row.id);
}

function defaultCollapsed(tab: WidgetTab, key: string) {
  if (tab === "messages") return key === "FAVORITES";
  return tab === "friends" && (key === "FAVORITES" || key === "FRIEND_REQUESTS" || key === "OFFLINE" || key.startsWith("GROUP:"));
}

export function createFriendsWidget(account: string) {
  const storage = (tab: WidgetTab) => `OverlayFriendsWidgetFavoritesStore:${account}:${tab}`;
  function load(tab: WidgetTab): Favorites {
    const entries = readJSON<unknown>(storage(tab), []);
    const result = new Map<string, number>();
    if (Array.isArray(entries)) for (const row of entries) {
      if (snowflake(row?.targetId) && Number.isSafeInteger(row?.addedTimestampMs) && row.addedTimestampMs >= 0) {
        result.set(row.targetId, row.addedTimestampMs);
      }
    }
    return result;
  }
  const session = useUserStore.getState().authSession;
  const generation = useLurkingStore.getState().generation;
  const favorites = { friends: load("friends"), messages: load("messages"), voice: load("voice") };
  return createStore<{
    favorites: typeof favorites;
    overrides: ReadonlyMap<string, boolean>;
    toggle(tab: WidgetTab, id: string): void;
    section(tab: WidgetTab, key: string): void;
  }>((set, get) => ({
    favorites, overrides: new Map(),
    toggle(tab, id) {
      if (account !== getCurrentUserId() || session !== useUserStore.getState().authSession ||
          generation !== useLurkingStore.getState().generation || !allowed(tab, id)) return;
      const current = get().favorites;
      const next = new Map(current[tab]);
      if (!next.delete(id)) next.set(id, Date.now());
      writeJSON(storage(tab), Array.from(next, ([targetId, addedTimestampMs]) => ({ targetId, addedTimestampMs })));
      set({ favorites: { ...current, [tab]: next } });
    },
    section(tab, key) {
      const overrides = new Map(get().overrides);
      const name = `${tab}:${key}`;
      if (!overrides.delete(name)) overrides.set(name, !defaultCollapsed(tab, key));
      set({ overrides });
    },
  }));
}

export const WidgetContext = createContext<ReturnType<typeof createFriendsWidget> | null>(null);

function useWidget() {
  const widget = useContext(WidgetContext);
  if (!widget) throw new Error("WidgetContext not mounted");
  return widget;
}

export function useWidgetSections(tab: WidgetTab) {
  const widget = useWidget();
  const overrides = useStore(widget, (s) => s.overrides);
  return {
    collapsed: (key: string) => overrides.get(`${tab}:${key}`) ?? defaultCollapsed(tab, key),
    toggle: (key: string) => widget.getState().section(tab, key),
  };
}

export function useWidgetFavorites(tab: WidgetTab, friends?: Readonly<Record<string, number>>) {
  const widget = useWidget();
  const added = useStore(widget, (s) => s.favorites[tab]);
  const rank = useShallow(() => rankedWidgetFavorites(tab, added, friends));
  const select = () => rank(undefined);
  useRelationshipStore(select);
  usePresenceStore(select);
  useReadStateStore(select);
  const ids = useAccess(select);
  return { ids, added, toggle: (id: string) => widget.getState().toggle(tab, id) };
}

export function useWidgetIndicator(tab: WidgetTab) {
  const widget = useWidget();
  const saved = useStore(widget, (s) => s.favorites[tab]);
  const select = () => {
    let unread = false, typing = false;
    for (const id of saved.keys()) {
      if (!allowed(tab, id)) continue;
      if (tab === "voice") {
        if (getVoiceStatesForChannel(id).some((v) => !isBlockedOrIgnored(v.user_id))) return "dot";
        continue;
      }
      const channel = messageChannel(tab, id);
      if (!channel) continue;
      unread ||= hasUnread(channel) || getMentionCount(channel) > 0;
      typing ||= getTypingUsers(channel).some((user) => user !== getCurrentUserId() && !isBlockedOrIgnored(user));
      if (unread && typing) return "pulse";
    }
    return unread ? "dot" : null;
  };
  useRelationshipStore(select);
  useReadStateStore(select);
  useTypingStore(select);
  useVoiceStateStore(select);
  return useAccess(select);
}
