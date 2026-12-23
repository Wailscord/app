import type { Channel } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { getChannel, isForumLike, isListedConversation, isPrivateChannel, isThread, isThreadParent } from "@/stores/channel";
import { canReadHistory, channelBarrier } from "@/stores/channelAccess";
import { gamesDiscoveryEnabled } from "@/stores/discovery";
import { FAVORITES, isInFavorites } from "@/stores/favorites";
import { isJoinedGuild } from "@/stores/guild";
import { onboardingRequired } from "@/stores/guildOnboarding";
import { getFriendNickname, getRelationship, isBlockedOrIgnored } from "@/stores/relationship";
import { getRolePreview } from "@/stores/rolePreview";
import { getCurrentUserId, getUser } from "@/stores/user";
import { privateChannelName } from "@/utils/names";
import { snowflake } from "@/utils/snowflake";
import { gameShopTarget } from "@/views/gameProfile/commerce/gameShopTarget";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { hideInstantInvites, hidePersonalInformation, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { directoryPath } from "./appDirectory";
import { notificationPlacement } from "./notifications";
import { canUseProjects } from "@/stores/projectAccess";
import { conjurePath } from "./projectLinks";
import { channelPath, guildLandingChannel, guildPageAvailable, parseRoute, splitThreadPath, type Route } from "./index";

export type TabLocation = { path: string; channelId?: string; guildId?: string | null };
export const friends = "/channels/@me";

export function canOpenChannelTab(channel: Channel) {
  const current = getChannel(channel.id);
  if (!current || !getCurrentUserId() || !snowflake(current.id) || current.guild_id !== channel.guild_id || current.type !== channel.type) return false;
  if (isPrivateChannel(current)) {
    if (!isListedConversation(current)) return false;
    for (const id of dmRecipientIds(current)) if (isBlockedOrIgnored(id) || getRelationship(id)?.is_spam_request) return false;
    return true;
  }
  const guildId = current.guild_id;
  return !!guildId && snowflake(guildId) && isJoinedGuild(guildId) && !getRolePreview(guildId) &&
    !onboardingRequired(guildId) && !channelBarrier(current, guildId);
}

export function inboxChannel(channelId: string | null) {
  const channel = getChannel(channelId);
  if (channel && !isForumLike(channel) && canOpenChannelTab(channel) && canReadHistory(channel)) return channel;
}

const labels: Partial<Record<Route["name"] | Extract<Route, { name: "community" }>["page"] | "notifications" | "favorites", MessageKey>> = {
  notifications: "HcoRu0", favorites: "wMWyci",
  conjure: "uk6jhJ",
  channel: "TdEu5X", shop: "pWG4ze", "quest-home": "JALI2K", store: "Ipxkog", "guild-discovery": "4nEZLk",
  "message-requests": "e7GWjQ", library: "cw57ar", "family-center": "RZqaJn", "role-subscriptions": "KzCF/6",
  "server-shop": "al5EXL", "member-safety": "oclz3Z", "@home": "VbpLyU", "channel-browser": "et6wav",
  "customize-community": "h9mGOP", boosts: "yv3DJJ", "official-messages": "xHEzFh", "guild-space": "04IVMq",
};

function page(path: string) {
  const route = parseRoute(path);
  if (route.name === "channel" && route.inbox) return "notifications";
  if (route.name === "channel" && route.favorites) return "favorites";
  return route.name === "community" ? route.page : route.name;
}

export function samePage(a: TabLocation, b: TabLocation) {
  return !a.channelId && !b.channelId && a.guildId === b.guildId && page(a.path) === page(b.path);
}

export function tabLabel(location: TabLocation): string {
  if (!location.channelId) return t(labels[page(location.path)] ?? "62f4nE");
  const channel = getChannel(location.channelId);
  if (!channel || !canOpenChannelTab(channel) || (channel.guild_id ?? null) !== location.guildId) return t("62f4nE");
  const mode = useStreamerMode.getState();
  let label = channel.name || t("62f4nE");
  if (isPrivateChannel(channel)) {
    if (hidePersonalInformation(mode)) return t("YUU0RF");
    const users = Array.from(dmRecipientIds(channel), getUser).filter((u) => !!u);
    label = privateChannelName(channel, users, getFriendNickname) || t("YUU0RF");
  }
  return hideInstantInvites(mode) ? redactInvites(label) : label;
}

function pageParams(route: Extract<Route, { name: "shop" | "store" | "quest-home" }>) {
  if (!route.search) return "";
  const params = new URLSearchParams(route.search), kept = new URLSearchParams();
  const tab = params.get("tab");
  if (route.name === "shop") {
    const game = gameShopTarget(route.search);
    if (game) {
      kept.set("tab", "game-shops");
      if (game.applicationId) kept.set("applicationId", game.applicationId);
      else if (game.guildId) kept.set("guildId", game.guildId);
      if (game.pageIndex) kept.set("pageIndex", String(game.pageIndex));
    } else if (tab && /^(catalog|orbs|avatar-decorations|profile-effects|nameplates|profile-frames|bundles|collabs|game-servers)$/.test(tab)) kept.set("tab", tab);
    const category = params.get("category");
    if (snowflake(category)) kept.set("category", category);
  } else if (route.name === "quest-home") {
    if (tab === "claimed") kept.set("tab", tab);
    const sort = params.get("sort");
    if (sort && /^(most_recent|expiring_soon|recently_enrolled)$/.test(sort)) kept.set("sort", sort);
    for (const value of params.getAll("filter").flatMap((f) => f.split(","))) {
      if (/^(task_play|task_video|reward_virtual_currency|reward_collectible|reward_in_game)$/.test(value) && !kept.has("filter", value)) kept.append("filter", value);
    }
  } else if (params.get("section") === "orbs") kept.set("section", "orbs");
  return kept.size ? `?${kept}` : "";
}

export function tabLocation(path: string): TabLocation | undefined {
  if (!getCurrentUserId() || typeof path !== "string" || !/^\/(?!\/)/.test(path) || path.length > 4096) return;
  const route = parseRoute(path);
  switch (route.name) {
    case "channel": {
      const { guildId, channelId, threadId, messageId } = route;
      if (guildId != null && !snowflake(guildId) || messageId && !snowflake(messageId)) return;
      if (route.inbox) {
        if (notificationPlacement() !== "sidebar") return;
        if (!channelId) return { path: channelPath("@inbox") };
        if (!inboxChannel(channelId)) return;
        return { path: channelPath("@inbox", channelId), guildId, channelId };
      }
      if (route.favorites && !channelId) return { path: channelPath(FAVORITES) };
      if (!guildId && !channelId) return { path: friends };
      const id = channelId ?? (guildId && guildLandingChannel(guildId));
      const channel = getChannel(id);
      if (!channel || (channel.guild_id ?? null) !== guildId || !canOpenChannelTab(channel)) return;
      if (threadId) {
        const thread = getChannel(threadId);
        if (!guildId || !isThreadParent(channel) || !thread || !isThread(thread) || thread.parent_id !== id ||
          thread.guild_id !== guildId || !canOpenChannelTab(thread)) return;
        if (route.favorites && !isInFavorites(thread)) return;
        return { path: splitThreadPath(route.favorites ? FAVORITES : guildId, channel.id, threadId), guildId, channelId: threadId };
      }
      if (route.favorites && !isInFavorites(channel)) return;
      return { path: channelPath(route.favorites ? FAVORITES : guildId, channel.id), guildId, channelId: channel.id };
    }
    case "conjure": {
      if (!canUseProjects(route.guildId ?? undefined)) return;
      return { path: conjurePath(route), guildId: route.guildId };
    }
    case "community": case "member-safety": case "boosts": case "role-subscriptions":
    case "guild-space": case "official-messages": case "server-shop": {
      const { guildId } = route;
      const section = route.name === "community" ? route.page : route.name === "server-shop" ? "shop" : route.name;
      const canonical = channelPath(guildId, section);
      if (!isJoinedGuild(guildId) || getRolePreview(guildId) || !guildPageAvailable(canonical)) return;
      return { path: canonical, guildId };
    }
    case "guild-discovery": {
      if (route.tab === "apps") {
        const { view } = route;
        if (view.type === "application") return { path: directoryPath({ type: "application", applicationId: view.applicationId, section: view.section }) };
        return { path: directoryPath(view.type === "search" ? { type: "home" } : view) };
      }
      if (route.tab === "games") return gamesDiscoveryEnabled() ? { path: "/discovery/games" } : undefined;
      return { path: "/discovery/servers" };
    }
    case "library": if (!route.action) return { path: route.tab === "games" ? "/library" : "/library/settings" }; return;
    case "family-center":
      if (!path.startsWith("/family-center")) return;
      return { path: route.tab === "activity" ? "/family-center" : route.tab === "requests" ? "/family-center/my-family" : "/family-center/settings" };
    case "shop": if (route.collectionId) return { path: `/shop/collection/${route.collectionId}` };
      return { path: "/shop" + pageParams(route) };
    case "quest-home": case "store": return { path: `/${route.name}${pageParams(route)}` };
    case "message-requests": return { path: "/message-requests" };
  }
}
