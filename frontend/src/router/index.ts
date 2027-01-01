import { useSyncExternalStore } from "react";
import { gameProfileId } from "@/discord/games";
import { libraryAction, type LibraryAction } from "@/discord/library";
import { RelationshipType, type Channel } from "@/discord/types";
import { serverShopPath, threadLinkPath } from "@/markdown/contentURL";
import { boostLink, communityPage, communityTargets, guildFeature, isCommunitySection, type CommunitySection } from "@/markdown/guildLinks";
import { discoveryGame, shopSubpage, channelTopicLink } from "@/markdown/links";
import { shopItemLink } from "@/markdown/shopItems";
import { gamesDiscoveryEnabled } from "@/stores/discovery";
import { AppService, isMock, type NotificationTarget } from "@/platform/native";
import { getAlertEvent } from "@/stores/actions/events";
import { clearScreeningPrompt, useScreeningStore } from "@/stores/actions/memberScreening";
import { getAlertStage } from "@/stores/actions/stage";
import { getChannel, getForumParent, isListedConversation, isPrivateChannel, isThread, isThreadParent, isVoiceChannel, useChannelStore } from "@/stores/channel";
import { openChangelog } from "@/stores/changelog";
import { getSidebarGroups } from "@/stores/sidebar";
import { canReadHistory, canViewGuildContent, channelBarrier, isChannelListed, subscribeAgreements } from "@/stores/channelAccess";
import { afterBatch } from "@/stores/core";
import { on, onDispatch } from "@/stores/dispatcher";
import { FAVORITES, isInFavorites, opensInFavorites } from "@/stores/favorites";
import { getFavoriteGroups } from "@/stores/favoritesSidebar";
import { getGuild, isJoinedGuild, isUnavailable, useGuildStore } from "@/stores/guild";
import { getMember, useMemberStore } from "@/stores/member";
import { canAccessMemberSafety } from "@/stores/memberSafety";
import { canViewGuildSpace } from "@/stores/guildSpaceAccess";
import { canUseMemberPages, canViewCommunity } from "@/stores/guildPages";
import { completedOnboarding, onboardingRequired, useOnboardingStore } from "@/stores/guildOnboarding";
import { getRolePreview, useRolePreviewStore } from "@/stores/rolePreview";
import { getOfficialGuild } from "@/stores/officialMessages";
import { useExperimentStore } from "@/stores/experiments";
import { channelSelected } from "@/stores/readState";
import { activateSDKTools } from "@/stores/sdkTools";
import { getLastChannel, getSelectedChannelId, getSelectedGuildId, select } from "@/stores/selected";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { clearPendingFamilyConnection, setPendingFamilyConnection } from "@/stores/familyPendingConnection";
import { setting, useUserSettingsStore } from "@/stores/userSettings";
import { createNonce, snowflake } from "@/utils/snowflake";
import { getRelationshipType, useRelationshipStore } from "@/stores/relationship";
import { openGameProfile } from "@/views/gameProfile/open";
import { serverShopFeatures } from "@/views/serverShop/data";
import { shopPreviewAvailable } from "@/views/serverShop/preview";
import { closeSettings, openSettings } from "@/views/settings/store";
import { adjacentDM } from "@/views/guilds/dmSections";
import { showPane } from "./panes";
import { directoryPath, directoryView, isDirectoryPath, type DirectoryView } from "./appDirectory";
import { useLurkingStore } from "@/stores/lurking";
import { notificationPlacement } from "./notifications";
import { canUseProjects } from "@/stores/projectAccess";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { conjurePath, projectRoute, type ProjectRoute } from "./projectLinks";
import { inboxChannel } from "./tabLocations";
import { saveLastRoute, savedLastRoute } from "./lastRoute";
import { settingsLinkSection } from "./settings";
import { TestModeRequest, testModeRequest, testModeRoot } from "./testMode";
import { beginTabs, canTraverseTab, recordTabVisit, refreshTabs, stopTabs, switchToOpenChannelTab, traverseTab, useChannelTabs } from "./channelTabs";

export type { DirectoryView } from "./appDirectory";

export type Route =
  | ProjectRoute
  | { name: "channel"; guildId: string | null; channelId: string | null; messageId: string | null; threadId: string | null; inbox?: true; favorites?: true; summaryId?: string; conversationId?: string }
  | { name: "guild-discovery"; tab?: "games" }
  | { name: "guild-discovery"; tab: "apps"; view: DirectoryView }
  | { name: "game-profile"; gameId: string }
  | { name: "member-verification"; guildId: string }
  | { name: "member-safety"; guildId: string }
  | { name: "onboarding"; guildId: string; returnChannelId?: string }
  | { name: "community"; page: CommunitySection; guildId: string; itemId?: string }
  | { name: "role-subscriptions"; guildId: string }
  | { name: "boosts"; guildId: string; powerupId?: string }
  | { name: "server-shop"; guildId: string; productId?: string }
  | { name: "guild-space"; guildId: string }
  | { name: "official-messages"; guildId: string }
  | { name: "store"; search: string }
  | { name: "quest-home"; questId: string | null; search: string }
  | { name: "library"; tab: "games" | "settings"; action?: LibraryAction }
  | { name: "shop"; search: string; collectionId?: string; itemSkuId?: string }
  | { name: "message-requests" }
  | { name: "family-center"; tab: "activity" | "requests" | "settings"; connection?: { teenId: string; linkCode: string }; connectionAccount?: string }
  | { name: "activate-application-test-mode"; request: TestModeRequest | undefined }
  | { name: "settings"; section: string | null }
  | { name: "not-found"; path: string };

export function routeGuildId(route: Route) {
  return "guildId" in route && route.name !== "member-verification" ? route.guildId : null;
}

const mockQueryKeys = new Set(["mock", "pickerRedesign", "nitroSounds", "events", "gameDeal", "nitroBanner", "void", "survey", "orgInvites", "playbackSpeed", "mediaPip", "storeCards", "pinot", "gamePass", "settings", "nitro", "credits", "offer", "customize", "serverOnboarding", "bulkActions", "arrivals", "bans", "extensions", "stage", "register", "requiredAction", "tutorial", "emptyHub", "idle", "release", "appRelease", "notifications", "streaming", "sms", "qr", "update", "recheck", "ring", "screening", "application", "orbs-marketing", "console-link", "gameCommands", "quest-hero", "familyCenter", "restrictedHours", "ageGate", "billingRestriction", "accountCredentials", "accountSecurity", "devices", "steamFriends", "console", "serverMenu", "captcha", "standing", "gifts", "messageReport", "profileContent", "typingStyle", "emojiPacks", "gameDiscovery", "integrations", "conjure", "appChannel", "appDirectory", "appStore", "testMode", "gameShopEmbeds", "hosting", "library", "gallery", "clips", "officialMessages", "tabs", "busyChannel", "soundWheel", "notificationCenter", "friendsList", "friendsSidebar", "accountCleanup", "badges", "hideBadgesMenu", "localClips", "checkpoint"]);
function filterMockSearch(search: string, keepMock: boolean): string {
  if (!search) return "";
  const query = search.slice(1).split("&").filter((part) => mockQueryKeys.has(new URLSearchParams(part).keys().next().value ?? "") === keepMock).join("&");
  return query ? `?${query}` : "";
}

function redirectPath(path: string): string {
  if (/^\/icymi\/?(?:[?#]|$)/.test(path)) return "/channels/@me";
  return shopSubpage(path) ?? path.replace(/^\/discovery\/quests\/?(?=[?#]|$)/, "/quest-home");
}

export function parseRoute(path: string): Route {
  return parsePage(redirectPath(path));
}

function settingsRoute(path: string, pathname: string): Route {
  if (pathname === testModeRoot) return { name: "activate-application-test-mode", request: testModeRequest(path) };
  if (pathname === "/settings" || pathname === "/settings/") return { name: "settings", section: null };
  const section = settingsLinkSection(pathname.replace(/\/$/, ""));
  return section ? { name: "settings", section } : { name: "not-found", path };
}

function parseFavorites(path: string, [, , channel, message, thread, jump, ...rest]: string[]): Route {
  const split = message === "threads";
  const messageId = split ? jump : message;
  if (rest.length || !split && thread != null || split && !snowflake(thread) || channel != null && !snowflake(channel) ||
    messageId != null && !snowflake(messageId)) return { name: "not-found", path };
  return { name: "channel", favorites: true, guildId: getChannel(channel)?.guild_id ?? null, channelId: channel ?? null,
    messageId: messageId ?? null, threadId: split ? thread : null };
}

function decodeSegment(segment: string): string | undefined {
  try { return decodeURIComponent(segment); } catch { return undefined; }
}

function parseChannel(path: string, pathname: string, parts: string[]): Route {
  const [, guild, channel, message] = parts;
  if (guild == null || guild === "shop") return { name: "not-found", path };
  if (guild === "@inbox") {
    if (parts.length > 4 || channel != null && !snowflake(channel) || message != null && !snowflake(message)) return { name: "not-found", path };
    return { name: "channel", inbox: true, guildId: getChannel(channel)?.guild_id ?? null, channelId: channel ?? null, messageId: message ?? null, threadId: null };
  }
  if (guild === FAVORITES || guild === "373") return parseFavorites(path, parts);
  if (channel === "shop") return serverShopPath(pathname) ? { name: "server-shop", guildId: guild, productId: message } : { name: "not-found", path };
  if (isCommunitySection(channel)) return guildFeature(pathname)
    ? { name: "community", guildId: guild, page: channel } : { name: "not-found", path };
  if (channel === "home" || channel === "guide" || channel === "browse" || channel === "customize") {
    const alias = communityPage(pathname);
    if (!alias || alias.page === "linked-roles") return { name: "not-found", path };
    return { name: "community", guildId: guild, page: communityTargets[alias.page], itemId: alias.itemId };
  }
  if (channel === "official-messages" || channel === "role-subscriptions" || channel === "guild-space" ||
    channel === "member-safety" || channel === "member-applications" || channel === "onboarding") {
    if (!guildFeature(pathname)) return { name: "not-found", path };
    return { name: channel === "member-applications" ? "member-safety" : channel, guildId: guild };
  }
  if (message === "threads") {
    const link = threadLinkPath(pathname.replace(/\/$/, ""));
    if (!link) return { name: "not-found", path };
    return { name: "channel", guildId: link.guildId, channelId: link.channelId, threadId: link.threadId, messageId: link.messageId ?? null };
  }
  return { name: "channel", guildId: guild === "@me" ? null : guild, channelId: channel ?? null, messageId: message ?? null, threadId: null };
}

function parsePage(path: string): Route {
  const hashIndex = path.indexOf("#");
  const withoutHash = hashIndex < 0 ? path : path.slice(0, hashIndex);
  const queryIndex = withoutHash.indexOf("?");
  const search = queryIndex < 0 ? "" : withoutHash.slice(queryIndex);
  const pathname = queryIndex < 0 ? withoutHash : withoutHash.slice(0, queryIndex);
  const parts = pathname.split("/").filter((p) => p !== "");
  if (parts[0] === "channels" && parts[2] === "boosts") {
    const link = boostLink(withoutHash);
    if (!link) return { name: "not-found", path };
    return { name: "boosts", guildId: link.guildId, powerupId: link.powerupId };
  }
  const [head, a, b, c, d] = parts;
  if (head === "conjure" || head === "channels" && (b === "conjure" || b === "conjuring")) {
    return projectRoute(pathname) ?? { name: "not-found", path };
  }
  switch (head) {
    case "games": {
      const gameId = gameProfileId(pathname.replace(/\/$/, ""));
      if (gameId) return { name: "game-profile", gameId };
      break;
    }
    case "channels":
      return parseChannel(path, pathname, parts);
    case "member-verification":
      if (a && /^\d+$/.test(a) && b == null) return { name: "member-verification", guildId: a };
      break;
    case "family-center":
      if (b == null && (a == null || a === "my-family" || a === "settings")) return { name: "family-center", tab: a === "my-family" ? "requests" : a === "settings" ? "settings" : "activity" };
      break;
    case "feature":
      if (a === "family-center" && b === "my-family") {
        let connection: { teenId: string; linkCode: string } | undefined;
        if (parts.length === 5 && c && /^[1-9]\d{0,19}$/.test(c) && d) {
          const linkCode = decodeSegment(d);
          if (linkCode && !/[\u0000-\u001f\u007f]/.test(linkCode)) connection = { teenId: c, linkCode };
        }
        return { name: "family-center", tab: "requests", connection };
      }
      break;
    case "application-directory":
    case "discovery":
    case "guild-discovery": {
      if (/^\/discovery\/games\/?$/.test(pathname)) return { name: "guild-discovery", tab: "games" };
      if (/^\/(?:guild-discovery|discovery(?:\/servers)?)\/?$/.test(pathname)) return { name: "guild-discovery" };
      const view = directoryView(path);
      if (view) return { name: "guild-discovery", tab: "apps", view };
      break;
    }
    case "store":
    case "shop":
      if (/^\/(?:shop|store)\/?$/.test(pathname)) return head === "shop" && hashIndex >= 0 ? { name: head, search, itemSkuId: shopItemLink(path)?.skuId } : { name: head, search };
      if (a === "collection" && b && pathname === shopSubpage(pathname)) return { name: "shop", collectionId: b, search: "" };
      break;
    case "quest-home":
      return { name: "quest-home", questId: (hashIndex < 0 ? null : path.slice(hashIndex + 1)) || new URLSearchParams(search).get("quest_id"), search };
    case "message-requests":
      return { name: "message-requests" };
    case "library": {
      if (a == null) return { name: "library", tab: "games" };
      const action = libraryAction(pathname);
      if (action) return { name: "library", tab: "games", action };
      if (a === "settings" && b == null) return { name: "library", tab: "settings" };
      if (a === "inventory" && b == null) return { name: "settings", section: "gift-inventory" };
      break;
    }
    case "changelogs":
    case "settings":
      return settingsRoute(path, pathname);
  }
  return { name: "not-found", path };
}

export function channelPath(guildId: string | null, channelId?: string | null, messageId?: string | null): string {
  let p = `/channels/${guildId ?? "@me"}`;
  if (channelId != null) p += `/${channelId}`;
  if (channelId != null && messageId != null) p += `/${messageId}`;
  return p;
}

export function routeView(route: Extract<Route, { name: "channel" }>): string | null {
  return route.inbox ? "@inbox" : route.favorites ? FAVORITES : route.guildId;
}

export function isFavoritesRoute(route: Route = current) {
  return route.name === "channel" && route.favorites === true;
}

export function splitThreadPath(guildId: string, parentId: string, threadId: string, messageId?: string | null) {
  const path = `${channelPath(guildId, parentId)}/threads/${threadId}`;
  return messageId ? `${path}/${messageId}` : path;
}

export function threadPath(guildId: string, parentId: string, threadId: string) {
  return setting("textAndImages", "useThreadSidebar") === false
    ? channelPath(guildId, threadId)
    : splitThreadPath(guildId, parentId, threadId);
}

type Listener = (route: Route, path: string) => void;

const listeners = new Set<Listener>();
const subscribers = new Set<() => void>();
let currentPath = globalThis.location ? locationPath() : "/channels/@me";
let current = parseRoute(currentPath);

type Entry = { session: string; userId: string | null; index: number; previousView?: boolean; appsGuildId?: string };
let entry: Entry | null = null;
let first = 0;
let last = 0;
let traversing = false;
let mockSearch = "";
let routerDefaultPath = "/channels/@me";
let pendingTestMode: TestModeRequest | undefined;
let lastDiscoveryTab: "games" | "apps" | undefined;
let lastAppsView: DirectoryView | undefined;

function isApps(route: Route): route is Extract<Route, { tab: "apps" }> {
  return route.name === "guild-discovery" && route.tab === "apps";
}

export function navigateToDefault() {
  navigate(routerDefaultPath);
}

export function openDiscovery() {
  if (lastDiscoveryTab === "apps") return openApps();
  navigate(lastDiscoveryTab === "games" && gamesDiscoveryEnabled() ? "/discovery/games" : "/discovery/servers");
}

export function openAppDirectory(guildId?: string | null, applicationId?: string) {
  const path = directoryPath(applicationId ? { type: "application", applicationId, section: "about" } : { type: "home" });
  visit(path, false, false, guildId && isJoinedGuild(guildId) ? guildId : undefined);
}

export function getAppDirectoryGuildId() {
  const id = isApps(current) ? entry?.appsGuildId : undefined;
  return id && isJoinedGuild(id) ? id : undefined;
}

export function openApps(view?: DirectoryView, options?: { replace?: boolean }) {
  const path = directoryPath(view ?? lastAppsView ?? { type: "home" });
  const internal = view != null && isApps(current);
  visit(path, options?.replace, internal, internal ? getAppDirectoryGuildId() : undefined);
}

export function backFromApps() {
  if (entry?.previousView && canGoBack()) goInHistory(-1);
  else openApps({ type: "home" });
}

function locationPath(): string {
  if (location.pathname === "/discovery/servers") {
    const path = location.pathname + (isMock ? filterMockSearch(location.search, false) : location.search) + location.hash;
    return discoveryGame(path) ? path : location.pathname;
  }
  if (location.pathname !== testModeRoot && !isDirectoryPath(location.pathname) && !/^\/(?:store|shop|quest-home|discovery\/quests)\/?$/.test(location.pathname)) return location.pathname;
  return location.pathname + (isMock ? filterMockSearch(location.search, false) : location.search) + location.hash;
}

function browserPath(path: string): string {
  if (!mockSearch) return path;
  const hashIndex = path.indexOf("#");
  const base = hashIndex < 0 ? path : path.slice(0, hashIndex);
  const hash = hashIndex < 0 ? "" : path.slice(hashIndex);
  const queryIndex = base.indexOf("?");
  if (queryIndex < 0) return `${base}${mockSearch}${hash}`;
  const extra = new URLSearchParams(mockSearch);
  let duplicate = false;
  for (const key of new URLSearchParams(base.slice(queryIndex)).keys()) {
    if (extra.has(key)) { duplicate = true; extra.delete(key); }
  }
  const query = duplicate ? extra.toString() : mockSearch.slice(1);
  return query ? `${base}&${query}${hash}` : path;
}

function replaceEntry(path?: string): void {
  const history = globalThis.history;
  history?.replaceState({ ...history.state, wailscord: entry }, "", path == null ? undefined : browserPath(path));
}

type Destination = { path: string; route: Route; gameId?: string };

export function guildLandingChannel(guildId: string, fallback?: string | null) {
  const guild = getGuild(guildId);
  if (!guild) return fallback;
  if (guild.geo_restricted || isUnavailable(guildId)) return;
  for (const id of [getLastChannel(guildId), fallback]) {
    const channel = getChannel(id);
    if (channel && channelBarrier(channel, guildId) !== "denied") return channel.id;
  }
  let firstVisible: string | undefined;
  for (const group of getSidebarGroups(guildId)) {
    for (const channel of group.channels) {
      if (!isChannelListed(channel)) continue;
      const barrier = channelBarrier(channel, guildId);
      if (barrier === "denied") continue;
      if (!barrier && !isVoiceChannel(channel)) return channel.id;
      firstVisible ??= channel.id;
    }
  }
  return firstVisible;
}

function serverShopFallback({ guildId, productId }: Extract<Route, { name: "server-shop" }>) {
  const guild = getGuild(guildId);
  if (!guild || !isJoinedGuild(guildId) || !canViewGuildContent(guildId)) return channelPath(null);
  if (!productId && getRolePreview(guildId)?.shop) return;
  const { products, subscriptions } = serverShopFeatures(guild);
  if (!products && (productId || !subscriptions) && (productId || !shopPreviewAvailable(guild))) return channelPath(guildId);
}

function officialMessagesFallback(guildId: string) {
  if (!canViewGuildContent(guildId)) return channelPath(null);
  if (!getOfficialGuild(guildId)) return channelPath(guildId);
}

function onboardingDestination(route: Route): Destination | undefined {
  if (route.name === "onboarding") {
    if (!onboardingRequired(route.guildId)) return resolve(channelPath(canUseMemberPages(route.guildId) ? route.guildId : null));
    return { path: channelPath(route.guildId, "onboarding"), route };
  }
  if ((route.name === "channel" || route.name === "community") && route.guildId && onboardingRequired(route.guildId)) {
    const { guildId } = route;
    const returnChannelId = route.name === "channel" ? route.channelId ?? undefined : undefined;
    return { path: channelPath(guildId, "onboarding"), route: { name: "onboarding", guildId, returnChannelId } };
  }
}

function favoriteChannel(id: string | null | undefined) {
  const channel = getChannel(id);
  return channel && isInFavorites(channel) && channelBarrier(channel, channel.guild_id ?? null) !== "denied" ? channel : undefined;
}

function resolveFavorites(route: Extract<Route, { name: "channel" }>, path: string): Destination {
  if (route.channelId) {
    const channel = favoriteChannel(route.threadId) ? getChannel(route.channelId) : favoriteChannel(route.channelId);
    if (!channel) return resolve(channelPath(FAVORITES));
    if (route.guildId) {
      const own = resolveChannel(path.replace(/^\/channels\/[^/]+/, `/channels/${route.guildId}`), route);
      if (own.route.name !== "channel" || !own.route.favorites) return resolve(channelPath(FAVORITES, channel.id));
      return { ...own, path: own.path.replace(/^\/channels\/[^/?]+/, `/channels/${FAVORITES}`) };
    }
    return { path: channelPath(FAVORITES, channel.id, route.messageId), route };
  }
  const last = favoriteChannel(getLastChannel(FAVORITES));
  const target = last ?? getFavoriteGroups().flatMap(({ rows }) => rows).find(({ channel }) => !isVoiceChannel(channel) && favoriteChannel(channel.id))?.channel;
  if (!target) return { path: channelPath(FAVORITES), route };
  return { path: channelPath(FAVORITES, target.id), route: { ...route, guildId: target.guild_id ?? null, channelId: target.id } };
}

function resolveInbox(route: Extract<Route, { name: "channel" }>): Destination {
  if (notificationPlacement() !== "sidebar") return resolve(channelPath(null));
  if (route.channelId && !inboxChannel(route.channelId)) return resolve(channelPath("@inbox"));
  return { path: channelPath("@inbox", route.channelId, route.messageId), route };
}

function resolveProject(route: ProjectRoute): Destination {
  const { guildId } = route;
  if (!canUseProjects(guildId ?? undefined)) return resolve(channelPath(guildId && canUseMemberPages(guildId) ? guildId : null));
  return { path: conjurePath(route), route };
}

function resolve(raw: string): Destination {
  const path = redirectPath(raw);
  const route = parsePage(path);
  if (route.name === "game-profile") {
    const home = channelPath(null);
    return { path: home, route: parseRoute(home), gameId: route.gameId };
  }
  if (isApps(route)) return { path: directoryPath(route.view, false), route };
  if (route.name === "guild-discovery" && route.tab === "games") {
    if (useExperimentStore.getState().loaded && !gamesDiscoveryEnabled()) return resolve("/discovery/servers");
    return { path: "/discovery/games", route };
  }
  if (route.name === "library") return { path: route.tab === "games" ? "/library" : "/library/settings", route };
  if (route.name === "family-center") {
    const canonical = route.tab === "activity" ? "/family-center" : `/family-center/${route.tab === "requests" ? "my-family" : "settings"}`;
    if (path.startsWith("/feature/family-center/my-family")) {
      const connection = route.connection && setPendingFamilyConnection(route.connection.teenId, route.connection.linkCode);
      if (connection) return { path: canonical, route: { ...route, connection, connectionAccount: getCurrentUserId() ?? undefined } };
      clearPendingFamilyConnection();
      return { path: canonical, route: { name: "family-center", tab: route.tab } };
    }
    return { path: canonical, route };
  }
  if (route.name === "channel" && route.inbox) return resolveInbox(route);
  if (route.name === "channel" && route.favorites) return resolveFavorites(route, path);
  const onboarding = onboardingDestination(route);
  if (onboarding) return onboarding;
  if (route.name === "guild-space") {
    if (!canViewGuildSpace(route.guildId)) return resolve(channelPath(canViewGuildContent(route.guildId) ? route.guildId : null));
    return { path: channelPath(route.guildId, "guild-space"), route };
  }
  if (route.name === "official-messages") {
    const fallback = officialMessagesFallback(route.guildId);
    if (fallback) return resolve(fallback);
    return { path: channelPath(route.guildId, route.name), route };
  }
  if (route.name === "server-shop") {
    const fallback = serverShopFallback(route);
    if (fallback) return resolve(fallback);
    return { path: channelPath(route.guildId, "shop", route.productId), route };
  }
  if (route.name === "boosts") {
    if (!canUseMemberPages(route.guildId)) return resolve(channelPath(null));
    return { path: channelPath(route.guildId, "boosts"), route };
  }
  if (route.name === "role-subscriptions") {
    if (!isJoinedGuild(route.guildId) || !canViewGuildContent(route.guildId)) return resolve(channelPath(null));
    return { path: channelPath(route.guildId, "role-subscriptions"), route };
  }
  if (route.name === "community") {
    const { guildId, page } = route;
    if (!canViewCommunity(guildId, page)) return resolve(channelPath(canUseMemberPages(guildId) ? guildId : null));
    return { path: channelPath(guildId, page), route };
  }
  if (route.name === "conjure") return resolveProject(route);
  if (route.name === "member-safety") {
    const { guildId } = route;
    if (!canAccessMemberSafety(guildId)) return resolve(channelPath(canViewGuildContent(guildId) ? guildId : null));
    return { path: channelPath(guildId, "member-safety"), route };
  }
  if (route.name === "member-verification") {
    if (isJoinedGuild(route.guildId) && getMember(route.guildId, getCurrentUserId())?.pending !== true) return resolve(channelPath(route.guildId));
    const { prompt, requests } = useScreeningStore.getState();
    if (prompt?.guildId !== route.guildId && !requests.has(route.guildId) && getMember(route.guildId, getCurrentUserId())?.pending !== true) return resolve(channelPath(null));
  }
  return route.name === "channel" ? resolveChannel(path, route) : { path, route };
}

function resolveChannel(path: string, route: Extract<Route, { name: "channel" }>): Destination {
  if (route.threadId && route.guildId && route.channelId) {
    const { guildId, channelId, threadId } = route;
    const parent = getChannel(channelId), thread = getChannel(threadId);
    if (parent && !isThreadParent(parent) || thread && (!isThread(thread) || thread.guild_id !== guildId || thread.parent_id !== channelId)) {
      return resolve(channelPath(guildId, channelId));
    }
    if (route.messageId && (parent && !canReadHistory(parent) || thread && !canReadHistory(thread))) route.messageId = null;
    return { path: splitThreadPath(guildId, channelId, threadId, route.messageId), route };
  }
  if (path.includes("?")) {
    const link = channelTopicLink(path);
    if (link) {
      const selector = "conversationId" in link ? { conversationId: link.conversationId } : { summaryId: link.summaryId };
      return { path: channelPath(route.guildId, route.channelId, route.messageId), route: { ...route, ...selector } };
    }
    const params = new URLSearchParams(path.slice(path.indexOf("?") + 1));
    if (params.has("conversation_id") || params.has("summaryId")) path = path.split("?")[0];
  }
  if (route.channelId == null && route.guildId != null) {
    const channelId = guildLandingChannel(route.guildId);
    if (channelId != null) return { path: channelPath(route.guildId, channelId), route: { ...route, channelId } };
  }
  return { path, route };
}

export function guildPageAvailable(path: string) {
  return path.startsWith("/channels/") && resolve(path).path === path;
}

function syncFavorites(route: Extract<Route, { name: "channel" }>) {
  if (!route.channelId) return;
  const open = favoriteChannel(route.threadId) ?? favoriteChannel(route.channelId);
  if (!open || route.guildId !== (open.guild_id ?? null)) navigate(currentPath, { replace: true });
}

function syncGuildPage() {
  if (current.name === "channel" && current.favorites) return syncFavorites(current);
  if (current.name === "channel" && current.inbox) {
    if (notificationPlacement() !== "sidebar" || current.channelId && !inboxChannel(current.channelId)) navigate(currentPath, { replace: true });
    return;
  }
  if (current.name === "onboarding" && !onboardingRequired(current.guildId)) {
    const { guildId, returnChannelId } = current;
    const channel = getChannel(returnChannelId);
    const joined = isJoinedGuild(guildId) && !!getMember(guildId, getCurrentUserId()) && canViewGuildContent(guildId);
    const target = joined && completedOnboarding(guildId) && channel && !channelBarrier(channel, guildId) ? channel.id : null;
    const pending = joined && getMember(guildId, getCurrentUserId())?.pending;
    navigate(pending ? `/member-verification/${guildId}` : channelPath(joined ? guildId : null, target), { replace: true });
    return;
  }
  if ((current.name === "channel" || current.name === "community") && current.guildId && onboardingRequired(current.guildId)) {
    navigate(currentPath, { replace: true });
    return;
  }
  if (current.name === "guild-discovery" && current.tab === "games" && !gamesDiscoveryEnabled() ||
    current.name === "conjure" && !canUseProjects(current.guildId ?? undefined) ||
    current.name === "member-safety" && !canAccessMemberSafety(current.guildId) ||
    current.name === "community" && !canViewCommunity(current.guildId, current.page) ||
    current.name === "guild-space" && !canViewGuildSpace(current.guildId) ||
    current.name === "boosts" && !canUseMemberPages(current.guildId) ||
    current.name === "official-messages" && officialMessagesFallback(current.guildId) ||
    current.name === "server-shop" && serverShopFallback(current) ||
    current.name === "role-subscriptions" && (!isJoinedGuild(current.guildId) || !canViewGuildContent(current.guildId))) navigate(currentPath, { replace: true });
}

export function syncChannelSelection(route: Extract<Route, { name: "channel" }>) {
  if (route !== current) return;
  const channel = getChannel(route.channelId);
  const id = channel && !channelBarrier(channel, route.guildId) ? channel.id : null;
  if (getSelectedGuildId() === route.guildId && getSelectedChannelId() === id && (!route.favorites || getLastChannel(FAVORITES) === id)) return;
  select(route.guildId, id, route.favorites ? FAVORITES : undefined);
  if (id) channelSelected(id);
}

function startPaths(path: string, route: Extract<Route, { name: "channel" }>) {
  const { guildId, channelId, threadId, messageId } = route;
  if (guildId && channelId && threadId) return [splitThreadPath(guildId, channelId, threadId), channelPath(guildId)];
  const own = messageId ? channelPath(routeView(route), channelId) : path.split("?")[0];
  if (!guildId) return [own];
  const channel = getChannel(channelId);
  const split = channel && isThread(channel) && channel.parent_id ? [splitThreadPath(guildId, channel.parent_id, channel.id)] : [];
  return [own, ...split, channelPath(guildId)];
}

function isReachable({ route }: Destination) {
  if (route.name !== "channel") return false;
  const { guildId, channelId, threadId } = route;
  if (guildId && !isJoinedGuild(guildId)) return false;
  if (!snowflake(channelId)) return true;
  const channel = getChannel(channelId), thread = getChannel(threadId);
  if (!channel) return false;
  return guildId ? ![channel, thread ?? channel].some((item) => channelBarrier(item, guildId) === "denied") : isListedConversation(channel);
}

function startPage(): Destination {
  for (const path of savedLastRoute()) {
    const next = resolve(path);
    if (isReachable(next)) return next;
  }
  return resolve(routerDefaultPath);
}

function apply({ path, route, gameId }: Destination): void {
  currentPath = path;
  current = route;
  if (route.name !== "member-verification" || route.guildId !== useScreeningStore.getState().prompt?.guildId) clearScreeningPrompt();
  if (route.name === "guild-discovery") lastDiscoveryTab = route.tab;
  if (isApps(route)) {
    const { view } = route;
    lastAppsView = view.type === "application" ? { type: view.type, applicationId: view.applicationId, section: view.section } : view;
  }
  if (route.name === "channel") {
    syncChannelSelection(route);
    saveLastRoute(startPaths(path, route));
  } else if ("guildId" in route) select(routeGuildId(route), null);
  AppService.setLocation(path).catch((err: unknown) => console.error("[router] setLocation failed", err));
  if (gameId) openGameProfile(gameId);
  for (const fn of listeners) fn(route, path);
  for (const fn of subscribers) fn();
  if (pendingTestMode) afterBatch(activatePendingTestMode);
}

function activatePendingTestMode() {
  const request = pendingTestMode;
  if (!request || !getCurrentUserId() || !useLurkingStore.getState().connected) return;
  pendingTestMode = undefined;
  void activateSDKTools(request.applicationId, request.openGameProfile).catch((err: unknown) =>
    console.error("[router] Test Mode activation failed", err));
}

on(["READY", "CONNECTION_OPEN"], () => {
  if (pendingTestMode) afterBatch(activatePendingTestMode);
});
on(["LOGOUT", "AUTH_SESSION_CHANGE"], () => { pendingTestMode = undefined; });

function openSettingsRoute(section: string | null) {
  if (section === "changelogs") return openChangelog();
  if (section?.startsWith("changelogs/")) return openChangelog(section.slice("changelogs/".length));
  openSettings(section ?? undefined);
}

export function navigate(path: string, options?: NavigateOptions): void {
  visit(options?.exact ? path : viewPath(path, options?.direct), options?.replace, false, undefined, options?.keepPane);
}

interface NavigateOptions {
  replace?: boolean;
  exact?: boolean;
  direct?: boolean;
  keepPane?: boolean;
}

export function viewPath(path: string, direct = false) {
  const inside = isFavoritesRoute();
  if (!inside && !direct || !path.startsWith("/channels/")) return path;
  const route = parsePage(path);
  if (route.name !== "channel" || route.inbox || route.favorites || !route.channelId) return path;
  const channel = getChannel(route.threadId ?? route.channelId);
  if (!channel || !(inside ? isInFavorites(channel) : (channel.guild_id ?? null) !== routeGuildId(current) && opensInFavorites(channel))) return path;
  return path.replace(/^\/channels\/[^/?#]+/, `/channels/${FAVORITES}`);
}

function visit(path: string, replace = false, previousView = false, appsGuildId?: string, keepPane = false): void {
  let next = resolve(path);
  if (next.route.name === "not-found") return;
  const activation = next.route.name === "activate-application-test-mode" ? next.route : undefined;
  pendingTestMode = activation?.request;
  if (activation) {
    closeSettings();
    replace = true;
    next = resolve(routerDefaultPath);
  }
  if (next.route.name === "settings") return openSettingsRoute(next.route.section);
  if (!keepPane) showPane("page");
  if (!activation && next.path === currentPath) {
    if (entry && isApps(next.route) && !previousView && (entry.previousView || entry.appsGuildId !== appsGuildId)) {
      entry = { ...entry, previousView: false, appsGuildId };
      replaceEntry();
    }
    if (next.gameId) openGameProfile(next.gameId);
    if (next.route.name === "channel" && (next.route.messageId || next.route.summaryId || next.route.conversationId ||
      current.name === "channel" && (current.summaryId || current.conversationId))) apply(next);
    if (next.route.name === "boosts" && (next.route.powerupId || current.name === "boosts" && current.powerupId)) apply(next);
    if (next.route.name === "community" && (next.route.itemId || current.name === "community" && current.itemId)) apply(next);
    if (next.route.name === "library" && (next.route.action || current.name === "library" && current.action)) apply(next);
    if (next.route.name === "family-center" && (next.route.connection || current.name === "family-center" && current.connection)) apply(next);
    if (isApps(current) && current.view.type === "application" && isApps(next.route) && next.route.view.type === "application" &&
      current.view.preview !== next.route.view.preview) apply(next);
    return;
  }
  recordTabVisit(next.path, replace);
  if (replace) {
    if (entry && (entry.previousView && !previousView || entry.appsGuildId !== appsGuildId)) {
      entry = { ...entry, previousView: previousView && entry.previousView, appsGuildId };
    }
    replaceEntry(next.path);
  } else if (globalThis.history != null) {
    const pushed = entry == null ? null : { ...entry, index: entry.index + 1, previousView, appsGuildId };
    history.pushState({ wailscord: pushed }, "", browserPath(next.path));
    if (pushed != null) {
      entry = pushed;
      last = pushed.index;
      first = Math.max(first, last + 1 - history.length);
    }
  }
  apply(next);
}

export function takeLibraryAction(action: LibraryAction): boolean {
  if (current.name !== "library" || current.action !== action || !getCurrentUserId() || !useLurkingStore.getState().connected) return false;
  clearLibraryAction();
  return true;
}

function clearLibraryAction() {
  if (current.name !== "library" || !current.action) return;
  current = { name: "library", tab: "games" };
  for (const fn of subscribers) fn();
}

on(["CONNECTION_CLOSED", "AUTH_SESSION_CHANGE", "LOGOUT"], clearLibraryAction);

export function dismissFamilyConnection(invite: NonNullable<Extract<Route, { name: "family-center" }>["connection"]>): void {
  if (current.name !== "family-center" || current.connection !== invite) return;
  current = { name: "family-center", tab: current.tab };
  for (const fn of subscribers) fn();
}

async function openExternalEvent(account: string, guildId: string, eventId: string) {
  const { openDestination } = await import("@/markdown/openContentLink");
  const event = getAlertEvent(guildId, eventId);
  if (getCurrentUserId() !== account || !event || event.channel_id != null) return;
  closeSettings();
  navigateToGuild(guildId);
  await openDestination({ kind: "event", guildId, eventId }, account);
}

async function openFriendAlert({ kind, accountId, resourceId: id }: Extract<NotificationTarget, { kind: "friend-request" | "friend-accepted" | "friend-playing" }>) {
  const type = kind === "friend-request" ? RelationshipType.INCOMING_REQUEST : RelationshipType.FRIEND;
  const current = () => getCurrentUserId() === accountId && getRelationshipType(id) === type;
  if (!current()) return;
  if (kind !== "friend-request") {
    const { openPrivateChannel } = await import("@/stores/actions/misc");
    if (!current()) return;
    closeSettings();
    await openPrivateChannel(id);
    return;
  }
  const [{ openUserProfileModal }, { openDestination }] = await Promise.all([import("@/views/profile"), import("@/markdown/openContentLink")]);
  if (!current()) return;
  await openDestination({ kind: "friends", tab: "pending" }, accountId);
  openUserProfileModal(id);
}

export function openNotification(target: NotificationTarget) {
  if (target.accountId !== getCurrentUserId()) return;
  if (target.kind === "restricted-hours") return;
  if (target.kind === "extension") return target.path ? navigate(target.path) : undefined;
  if (target.kind === "friend-request" || target.kind === "friend-accepted" || target.kind === "friend-playing") {
    void openFriendAlert(target).catch((err: unknown) => console.error("[router] opening friend alert failed", err));
    return;
  }
  if ("resourceId" in target) {
    const { kind, accountId, guildId, channelId, resourceId } = target;
    if (kind === "event") {
      if (!channelId) {
        void openExternalEvent(accountId, guildId, resourceId).catch((err: unknown) => console.error("[router] opening event failed", err));
        return;
      }
      if (getAlertEvent(guildId, resourceId)?.channel_id !== channelId) return;
    } else if (!getAlertStage(guildId, channelId, resourceId, accountId, kind === "stage-invite")) return;
    closeSettings();
    if (channelId && !switchToOpenChannelTab(channelId)) navigate(channelPath(guildId, channelId), { direct: true });
    return;
  }
  const { channelId, messageId, kind } = target;
  const channel = getChannel(channelId);
  if (!channel || (isPrivateChannel(channel) && !isListedConversation(channel)) || channelBarrier(channel, channel.guild_id ?? null)) return;
  if (kind === "forum") {
    const parent = getForumParent(channel);
    if (!parent?.guild_id || channel.id !== messageId || channelBarrier(parent, parent.guild_id)) return;
    closeSettings();
    if (!switchToOpenChannelTab(channel.id)) navigate(threadPath(parent.guild_id, parent.id, channel.id), { direct: true });
    return;
  }
  const history = canReadHistory(channel);
  if (kind === "reaction" && !history) return;
  closeSettings();
  const direct = !switchToOpenChannelTab(channel.id);
  navigate(channelPath(channel.guild_id ?? null, channel.id, history ? messageId : null), { direct });
}

export function navigateToInviteChannel(guildId: string, target?: Pick<Channel, "id" | "type">): void {
  if (getMember(guildId, getCurrentUserId())?.pending && !onboardingRequired(guildId)) {
    navigate(`/member-verification/${guildId}`);
    return;
  }
  const channel = getChannel(target?.id);
  if (channel?.guild_id === guildId && channel.type === target?.type && isJoinedGuild(guildId) && !channelBarrier(channel, guildId)) {
    navigate(channelPath(guildId, channel.id));
    return;
  }
  navigateToGuild(guildId);
}

export function navigateToGuild(guildId: string | null, fallbackChannelId?: string | null): void {
  if (guildId != null) {
    if (!isJoinedGuild(guildId) && useScreeningStore.getState().requests.has(guildId)) {
      navigate(`/member-verification/${guildId}`);
      return;
    }
    navigate(channelPath(guildId, fallbackChannelId ? guildLandingChannel(guildId, fallbackChannelId) : null), { exact: true });
  } else {
    const last = getChannel(getLastChannel(null));
    navigate(channelPath(null, last && isListedConversation(last) ? last.id : fallbackChannelId), { exact: true });
  }
  showPane(current.name === "onboarding" || current.name === "member-verification" ? "page" : "list");
}

export function getRoute(): Route {
  return current;
}

export function getPath(): string {
  return currentPath;
}

export function onRouteChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function subscribe(fn: () => void): () => void {
  subscribers.add(fn);
  return () => subscribers.delete(fn);
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, getRoute);
}

export function canGoBack(): boolean {
  return entry != null && (canTraverseTab(-1) ?? entry.index > first);
}

export function canGoForward(): boolean {
  return entry != null && (canTraverseTab(1) ?? entry.index < last);
}

function subscribeHistory(fn: () => void) {
  const offRoute = subscribe(fn);
  const offTabs = useChannelTabs.subscribe(fn);
  return () => { offRoute(); offTabs(); };
}

export function useHistoryNavigation() {
  const back = useSyncExternalStore(subscribeHistory, canGoBack);
  const forward = useSyncExternalStore(subscribeHistory, canGoForward);
  return { canGoBack: back, canGoForward: forward };
}

export function goInHistory(direction: -1 | 1): void {
  if (traversing || (direction === -1 ? !canGoBack() : !canGoForward())) return;
  if (traverseTab(direction)) return;
  traversing = true;
  history.go(direction);
}

on("CONNECTION_CLOSED", () => {
  if (current.name === "family-center" && current.connection) dismissFamilyConnection(current.connection);
});

on<{ id: string; parent_id?: string }>("THREAD_DELETE", ({ id, parent_id }) => {
  const route = current;
  if (!entry || route.name !== "channel" || (id !== route.threadId && id !== route.channelId)) return;
  afterBatch(() => {
    if (current !== route || getChannel(id)) return;
    const parent = getChannel(id === route.threadId ? route.channelId : parent_id);
    const fallback = parent && !channelBarrier(parent, route.guildId) ? parent.id : null;
    navigate(route.inbox ? channelPath("@inbox") : channelPath(routeView(route), fallback), { replace: true });
  });
});

function begin(next: Destination, restoreActive = false, reload = false) {
  closeSettings();
  const restored = beginTabs(next.path, restoreActive, reload);
  if (restored) next = resolve(restored);
  lastDiscoveryTab = undefined;
  lastAppsView = undefined;
  entry = { session: createNonce(), userId: getCurrentUserId(), index: 0 };
  first = last = 0;
  traversing = false;
  replaceEntry(next.path === locationPath() ? undefined : next.path);
  apply(next);
}

function beginAtLocation(defaultPath: string) {
  const previous: Entry | undefined = history.state?.wailscord;
  const switched = previous != null && previous.userId !== getCurrentUserId();
  const initial = switched ? null : resolve(locationPath());
  if (initial?.route.name === "activate-application-test-mode") {
    pendingTestMode = initial.route.request;
    begin(startPage());
  } else if (initial?.route.name === "settings") {
    begin(startPage());
    openSettingsRoute(initial.route.section);
  } else {
    const reload = !switched && (previous != null || (globalThis.performance?.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined)?.type === "reload");
    const fresh = location.pathname === "/";
    begin(fresh || !initial ? startPage() : initial.route.name === "not-found" ? resolve(defaultPath) : initial, fresh, reload);
  }
}

function watchGuildPages() {
  const sync = () => afterBatch(syncGuildPage);
  const subscriptions = [useMemberStore, useRolePreviewStore, useExperimentStore, useOnboardingStore].map((store) => store.subscribe(sync));
  subscriptions.push(subscribeAgreements(sync));
  const checkProject = () => { if (current.name === "conjure") sync(); };
  subscriptions.push(useStreamerMode.subscribe(checkProject), useLurkingStore.subscribe(checkProject),
    useUserStore.subscribe((user, prev) => { if (user.authSession !== prev.authSession) checkProject(); }));
  subscriptions.push(useUserSettingsStore.subscribe(() => { if (isFavoritesRoute()) sync(); }));
  subscriptions.push(useRelationshipStore.subscribe(() => {
    if (current.name === "channel" && current.inbox && !current.guildId) sync();
  }));
  return () => { for (const unsubscribe of subscriptions) unsubscribe(); };
}

function watchRouterAccount(defaultPath: string) {
  const syncTabs = () => { if (entry?.userId === getCurrentUserId()) refreshTabs(currentPath); };
  const offTabs = useExperimentStore.subscribe(() => afterBatch(syncTabs));
  const offUser = useUserStore.subscribe((user, prev) => {
    if (user.currentUserId !== prev.currentUserId) {
      if (prev.currentUserId) pendingTestMode = undefined;
      afterBatch(() => {
        if (!entry || getCurrentUserId() !== user.currentUserId) return;
        if (!prev.currentUserId && current.name === "library" && current.action) begin({ path: "/library", route: current });
        else begin(startPage(), true);
      });
    } else if (current.name === "family-center" && current.connection && user.authSession !== prev.authSession) dismissFamilyConnection(current.connection);
    else afterBatch(syncGuildPage);
  });
  return () => { offTabs(); offUser(); };
}

function watchDeletions() {
  let adjacent: string | undefined;
  const offClosing = onDispatch(({ t, d }) => {
    adjacent = undefined;
    if (t !== "CHANNEL_DELETE" || current.name !== "channel" || routeView(current) != null) return;
    const { id } = d as { id: string };
    if (id === current.channelId) adjacent = adjacentDM(id);
  }, true);
  const offDeletes = onDispatch(({ t, d }) => {
    if (current.name !== "channel" || (t !== "CHANNEL_DELETE" && t !== "GUILD_DELETE")) return;
    const { id, unavailable } = d as { id: string; unavailable?: boolean };
    const { channelId, guildId, threadId } = current;
    if (t === "GUILD_DELETE") {
      if (!unavailable && id === guildId) navigate(channelPath(current.inbox || current.favorites ? routeView(current) : null), { replace: true });
    } else if (id === threadId) {
      navigate(channelPath(routeView(current), channelId), { replace: true });
    } else {
      const selected = getChannel(channelId);
      const lostParent = selected && isThread(selected) && selected.parent_id === id;
      if (id !== channelId && !lostParent) return;
      navigate(channelPath(routeView(current), adjacent), { replace: true, keepPane: adjacent != null });
    }
  });
  return () => { offClosing(); offDeletes(); };
}

export function startRouter(defaultPath = "/channels/@me"): () => void {
  routerDefaultPath = defaultPath;
  mockSearch = isMock ? filterMockSearch(location.search, true) : "";

  function onPop(event: PopStateEvent) {
    pendingTestMode = undefined;
    const target: Entry | undefined = event.state?.wailscord;
    if (target == null || target.session !== entry?.session || target.index < first || target.index > last) {
      begin(resolve(defaultPath));
      return;
    }
    closeSettings();
    traversing = false;
    entry = target;
    const restored = resolve(locationPath());
    const next = restored.route.name === "activate-application-test-mode" ? resolve(defaultPath) :
      restored.route.name === "library" && restored.route.action ? resolve("/library") : restored;
    if (next.path !== locationPath()) replaceEntry(next.path);
    recordTabVisit(next.path, false, true);
    apply(next);
  }

  beginAtLocation(defaultPath);
  globalThis.addEventListener("popstate", onPop);
  const offChannels = useChannelStore.subscribe(() => {
    if (current.name === "community" && current.page === "@home" || current.name === "channel" && current.inbox) afterBatch(syncGuildPage);
    if (current.name === "channel" && current.favorites) afterBatch(syncGuildPage);
    else if (current.name === "channel" && current.guildId && !current.channelId) {
      navigate(channelPath(current.guildId), { replace: true });
    }
  });
  const offDeletes = watchDeletions();
  function syncApplication() {
    if (current.name === "member-verification") navigate(currentPath, { replace: true });
  }
  const offRequests = useScreeningStore.subscribe(() => afterBatch(syncApplication));
  const offGuilds = useGuildStore.subscribe(() => {
    afterBatch(syncApplication);
    afterBatch(syncGuildPage);
  });
  const offGuildPages = watchGuildPages();
  const offSession = useLurkingStore.subscribe((session, previous) => {
    if (previous.connected && session.generation !== previous.generation) clearLibraryAction();
  });
  const offAccount = watchRouterAccount(defaultPath);
  return () => {
    globalThis.removeEventListener("popstate", onPop);
    offChannels();
    offDeletes();
    offRequests();
    offGuilds();
    offGuildPages();
    offSession();
    offAccount();
    stopTabs();
    pendingTestMode = undefined;
    routerDefaultPath = "/channels/@me";
    lastDiscoveryTab = undefined;
    lastAppsView = undefined;
    entry = null;
    for (const fn of subscribers) fn();
  };
}
