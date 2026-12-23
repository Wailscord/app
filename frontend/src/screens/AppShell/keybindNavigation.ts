import type { Channel } from "@/discord/types";
import type { KeybindAction } from "@/keybinds";
import { channelPath, isFavoritesRoute, routeGuildId, type Route } from "@/router";
import {
  getChannelUnreadState, getGuildFolders, getGuildPositions, getGuilds, getMentionCount, getSelectedChannelId, isMuted, isUnavailable,
} from "@/stores";
import { forEachListedChannel, getPrivateSidebar } from "@/stores/sidebar";
import { suggestedChannels } from "@/stores/optInSections";
import { FAVORITES, favoritesMuted, favoritesVisible } from "@/stores/favorites";
import { favoriteOrder } from "@/stores/favoritesSidebar";
import { orderRail } from "@/views/guilds/ordering";

type NavigationAction = Extract<KeybindAction, `previous${string}` | `next${string}`>;

export function serverOrder(): (string | null)[] {
  const ids = getGuilds().filter((g) => !g.geo_restricted && !isUnavailable(g.id)).map((g) => g.id);
  const nodes = orderRail(ids, getGuildFolders(), getGuildPositions());
  return [null, ...nodes.flatMap((node) => node.type === "folder" ? node.guildIds : node.id)];
}

function channelsFor(guildId: string | null): Channel[] {
  if (guildId === FAVORITES) return favoriteOrder();
  if (guildId == null) return getPrivateSidebar().channels;
  const channels: Channel[] = [];
  forEachListedChannel(guildId, (channel) => channels.push(channel));
  for (const channel of suggestedChannels(guildId, getSelectedChannelId())) if (!channels.includes(channel)) channels.push(channel);
  return channels;
}

function unread(channel: Channel): boolean {
  const state = getChannelUnreadState(channel.id);
  return state.mentionCount > 0 || state.unread;
}

function mentioned(channel: Channel): boolean {
  return getMentionCount(channel.id) > 0;
}

export function navigationTarget(route: Route, action: NavigationAction): string | undefined {
  const step = action.startsWith("next") ? 1 : -1;
  const open = isFavoritesRoute(route);
  const guildId = open ? FAVORITES : routeGuildId(route);
  const favorites = open || favoritesVisible();
  if (action === "nextServer" || action === "previousServer") {
    const servers = serverOrder();
    if (favorites) servers.splice(1, 0, FAVORITES);
    const next = servers[(Math.max(0, servers.indexOf(guildId)) + step + servers.length) % servers.length];
    if (next === guildId) return;
    return channelPath(next);
  }

  const filter = action.endsWith("Mention") ? mentioned : action.endsWith("Unread") ? unread : null;
  const channels = channelsFor(guildId);
  const selected = route.name === "channel" ? route.threadId ?? route.channelId : null;
  const current = selected == null ? -1 : channels.findIndex((c) => c.id === selected);
  const start = current < 0 && step < 0 ? channels.length : current;
  for (let i = start + step; i >= 0 && i < channels.length; i += step) {
    if (!filter || filter(channels[i])) return channelPath(guildId, channels[i].id);
  }
  if (filter) {
    const servers = serverOrder();
    if (favorites) servers.unshift(FAVORITES);
    const index = Math.max(0, servers.indexOf(guildId));
    for (let i = 1; i < servers.length; i++) {
      const id = servers[(index + step * i + servers.length) % servers.length];
      if (filter === unread && (id === FAVORITES ? favoritesMuted() : isMuted(id))) continue;
      const others = channelsFor(id);
      const match = step > 0 ? others.find(filter) : others.findLast(filter);
      if (match != null) return channelPath(id, match.id);
    }
  }
  if (current < 0) return;
  for (let i = step > 0 ? 0 : channels.length - 1; i !== current; i += step) {
    if (!filter || filter(channels[i])) return channelPath(guildId, channels[i].id);
  }
}
