import { canOpenGameProfile } from "@/discord/games";
import { eligibleGameId } from "@/discord/gameSuggestions";
import { ChannelType, type Channel, type Guild, type User } from "@/discord/types";
import { t } from "@/i18n";
import { boostLink, communityTargets, guildFeature, isCommunitySection } from "@/markdown/guildLinks";
import { onboardingRequired } from "@/stores/guildOnboarding";
import { canUseMemberPages, canViewCommunity } from "@/stores/guildPages";
import { destination, type Destination } from "@/markdown/links";
import {
  can, getChannel, getChannelUnreadState, getCurrentUser, getCurrentUserId, getFriendNickname,
  getGuild, getGuilds, getLastChannel, getMember, getMembers, getMessages, getPrivateChannels, getRelationship, getRelationships,
  getUser, isBlockedOrIgnored, isFriend, isListedConversation, isMember, isThread, isUnavailable, isVoiceChannel, useDraftStore, useUserStore,
} from "@/stores";
import { cachedGameRecords, getCachedGame } from "@/stores/actions/statusGames";
import { canReadHistory, canViewGuildContent, channelBarrier } from "@/stores/channelAccess";
import { isJoinedGuild } from "@/stores/guild";
import { canViewGuildSpace } from "@/stores/guildSpaceAccess";
import { canAccessMemberSafety } from "@/stores/memberSafety";
import { getOfficialGuild } from "@/stores/officialMessages";
import { forEachListedChannel, getPrivateSidebar } from "@/stores/sidebar";
import { compareIds, displayName, Permissions, privateChannelName, userTag } from "@/utils";
import { fuzzy } from "@/utils/fuzzy";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { guildAcronym } from "@/views/guilds/ordering";
import { canOpenGuildDialog } from "@/views/guilds/settings/access";
import type { PickerGame } from "@/views/profile/boardGameSearch";

type AppDestination = Exclude<Destination, { kind: "external" }>;
type Action = "settings" | "shop" | "orbsShop" | "orbsQuests" | "nitro" | "quests" | "apps" | "invite" | "message" | "link" | "locked";

export type SwitcherItem = {
  id: string;
  name: string;
  aliases: string[];
  channel?: Channel;
} & (
  | { kind: "user"; user: User; contact: boolean }
  | { kind: "group"; channel: Channel; recipients: Set<string> }
  | { kind: "guild"; guild: Guild; destination?: string }
  | { kind: "game"; game: PickerGame }
  | { kind: "action"; id: Action; target: AppDestination | null }
  | { kind: "text" | "voice"; guild: Guild; channel: Channel; context: string; subtitle: string }
);

interface Section {
  label: string;
  items: SwitcherItem[];
}

function normalize(value: string): string {
  return value.normalize("NFKD").replaceAll(/\p{M}/gu, "").toLowerCase().replaceAll(/[-_\s]+/g, " ").trim();
}

function userAliases(user: User): string[] {
  return [userTag(user), user.global_name, getFriendNickname(user.id)]
    .filter((name): name is string => !!name).map(normalize);
}

function addPeople(items: SwitcherItem[], nicknames: Map<string, string[]>) {
  const me = getCurrentUserId();
  const hidden = new Set<string>();
  const dms = new Map<string, Channel>();
  const contacts = new Map<string, User>();
  for (const channel of getPrivateChannels()) {
    if (channel.type !== ChannelType.DM || isListedConversation(channel)) continue;
    for (const id of dmRecipientIds(channel)) hidden.add(id);
  }
  function visible(id: string) {
    return id !== me && !hidden.has(id) && !isBlockedOrIgnored(id) && !getRelationship(id)?.is_spam_request;
  }
  for (const channel of getPrivateSidebar().channels) {
    const recipients = dmRecipientIds(channel);
    const users: User[] = [];
    for (const id of recipients) {
      if (!visible(id)) continue;
      if (channel.type === ChannelType.DM && !dms.has(id)) dms.set(id, channel);
      const user = getUser(id) ?? channel.recipients?.find((u) => u.id === id);
      if (user == null) continue;
      contacts.set(id, user);
      users.push(user);
    }
    if (channel.type === ChannelType.GROUP_DM) {
      const name = privateChannelName(channel, users, getFriendNickname);
      items.push({ kind: "group", id: channel.id, name, channel, recipients, aliases: [normalize(name), ...users.flatMap(userAliases)] });
    }
  }
  for (const r of getRelationships()) if (isFriend(r.id) && visible(r.id)) contacts.set(r.id, getUser(r.id) ?? r.user);
  function addUser(user: User, contact: boolean) {
    const name = displayName(user, null, getRelationship(user.id));
    if (!name) return;
    const aliases = userAliases(user);
    const nicks = nicknames.get(user.id);
    if (nicks) aliases.push(...nicks);
    items.push({ kind: "user", id: user.id, name, user, contact, channel: dms.get(user.id), aliases });
  }
  for (const user of contacts.values()) addUser(user, true);
  for (const user of useUserStore.getState().users.values()) {
    if (!contacts.has(user.id) && visible(user.id)) addUser(user, false);
  }
}

export function switcherGameQuery(input: string) {
  const raw = input.trim();
  if (!raw.startsWith("$")) return null;
  const term = raw.slice(1).trim();
  if (!term || /@|:\/\/|\b(?:www\.|discord\.gg\/|discord(?:app)?\.com\/)|^[#!*$]|^\d{16,20}$|[\w-]{24,}\.[\w-]+\./i.test(term)) return null;
  return term;
}

function visibleGame(game: PickerGame) {
  return !!game.name && eligibleGameId(game.id) && canOpenGameProfile(game, getCurrentUser()?.nsfw_allowed === true);
}

export function switcherGame(game: PickerGame) {
  const current = getCachedGame(game.id) ?? game;
  if (visibleGame(current)) return current;
}

function gameItem(game: PickerGame): SwitcherItem {
  return { kind: "game", id: game.id, name: game.name, aliases: [normalize(game.name)], game };
}

export function switcherIndex({ hidePeople = false, picker = false } = {}): SwitcherItem[] {
  const items: SwitcherItem[] = [];
  const nicks = new Map<string, string[]>();
  for (const guild of getGuilds()) {
    if (guild.geo_restricted || isUnavailable(guild.id)) continue;
    const acronym = guildAcronym(guild.name);
    const last = getLastChannel(guild.id);
    const server: Extract<SwitcherItem, { kind: "guild" }> = {
      kind: "guild", id: guild.id, name: guild.name, guild, aliases: [normalize(guild.name), normalize(acronym)],
    };
    forEachListedChannel(guild.id, (channel, category, parent) => {
      const name = channel.name ?? "";
      const categoryName = category && can(Permissions.VIEW_CHANNEL, category) ? category.name?.trim() : undefined;
      const place = [guild.name, categoryName].filter(Boolean).join(" \xB7 ");
      const subtitle = parent?.name ? `${place} \u203A ${parent.name}` : place;
      items.push({
        kind: isVoiceChannel(channel) ? "voice" : "text", id: channel.id, name, guild, channel,
        aliases: [normalize(name)], context: normalize(`${[guild.name, categoryName, parent?.name].filter(Boolean).join(" / ")} ${acronym}`), subtitle,
      });
      if (server.destination == null || channel.id === last) server.destination = channel.id;
    });
    if (server.destination == null && last != null) continue;
    items.push(server);
    if (hidePeople) continue;
    for (const member of getMembers(guild.id)) {
      if (!member.nick) continue;
      const aliases = nicks.get(member.user_id);
      if (aliases) aliases.push(normalize(member.nick));
      else nicks.set(member.user_id, [normalize(member.nick)]);
    }
  }
  if (!hidePeople) addPeople(items, nicks);
  if (!picker) for (const game of cachedGameRecords()) if (visibleGame(game)) items.push(gameItem(game));
  function page(id: Action, name: string, path: string, ...keywords: string[]) {
    const aliases = [name, ...keywords].map(normalize);
    items.push({ kind: "action", id, name, aliases, target: { kind: "page", path } });
  }
  page("shop", t("pWG4ze"), "/shop");
  if (!picker) page("orbsShop", t("fG3RIg"), "/shop?tab=orbs", t("ElYQFS"), t("pWG4ze"));
  page("orbsQuests", `${t("ElYQFS")} ${t("JALI2K")}`, "/quest-home?filter=reward_virtual_currency", t("ElYQFS"), t("v/R2aC"), t("qQR4tn"));
  page("nitro", t("Ipxkog"), "/store");
  page("quests", t("JALI2K"), "/quest-home");
  page("apps", t("PHjkRE"), "/discovery/applications", t("AKcFUj"));
  if (!picker) page("settings", t("3D5yo/"), "/settings");
  return items;
}

export function newTabSuggestions(index: SwitcherItem[], frequent: readonly string[], recent: readonly { location: { channelId?: string } }[],
  tabs: readonly { channelId?: string }[], history: readonly string[], current: string | null, parent: string | null,
  allowed?: (item: SwitcherItem) => boolean): Section[] {
  const available = new Map<string, SwitcherItem>();
  for (const item of index) {
    const id = item.channel?.id;
    if (id && id !== current && id !== parent) available.set(id, item);
  }
  for (const tab of tabs) if (tab.channelId) available.delete(tab.channelId);

  const sections: Section[] = [];
  function add(label: string, source: readonly string[] | typeof recent) {
    const items: SwitcherItem[] = [];
    for (const entry of source) {
      const id = typeof entry === "string" ? entry : entry.location.channelId;
      if (!id) continue;
      const item = available.get(id);
      if (!item) continue;
      available.delete(id);
      if (allowed && !allowed(item)) continue;
      items.push(item);
      if (items.length === 3) break;
    }
    if (items.length) sections.push({ label, items });
  }
  add(t("EuJQg8"), frequent);
  add(t("94yiQK"), recent);
  if (sections.length < 2) add(t("80lOZ1"), history);
  return sections;
}

function suggestions(index: SwitcherItem[], recent: readonly string[], selected: string | null, guildId: string | null, parent: string | null): Section[] {
  const channels = new Map<string, SwitcherItem>();
  for (const item of index) {
    const id = item.channel?.id;
    if (id && id !== selected && id !== parent) channels.set(id, item);
  }
  const previous: SwitcherItem[] = [];
  for (const id of recent) {
    const item = channels.get(id);
    if (!item) continue;
    previous.push(item);
    if (previous.length <= 3) channels.delete(id);
  }

  const drafts: SwitcherItem[] = [];
  for (const [id, text] of useDraftStore.getState().drafts) {
    const item = channels.get(id);
    if (!item?.channel || !text.trim()) continue;
    if (item.channel.guild_id && !can(Permissions.SEND_MESSAGES, item.channel)) continue;
    drafts.push(item);
    channels.delete(id);
  }
  const mentions: SwitcherItem[] = [];
  const unreads: SwitcherItem[] = [];
  for (const [id, item] of channels) {
    const state = getChannelUnreadState(id);
    if (state.mentionCount > 0) mentions.push(item);
    else if (state.unread && guildId && item.channel?.guild_id === guildId) unreads.push(item);
  }

  const groups: Section[] = [];
  const byActivity = (a: SwitcherItem, b: SwitcherItem) => compareIds(b.channel?.last_message_id, a.channel?.last_message_id);
  if (previous.length) {
    const limit = drafts.length || mentions.length || unreads.length ? 3 : 7;
    if (previous.length > limit) previous.length = limit;
    groups.push({ label: t("80lOZ1"), items: previous });
  }
  if (drafts.length) groups.push({ label: t("4B63jZ"), items: drafts.reverse() });
  if (mentions.length) groups.push({ label: t("61Df13"), items: mentions.sort(byActivity) });
  if (unreads.length) groups.push({ label: t("ieCAhD"), items: unreads.sort(byActivity) });
  return groups;
}

function recentAuthors(index: SwitcherItem[], selected: string | null) {
  const channel = getChannel(selected);
  if (!channel || !canReadHistory(channel) || !index.some((item) => item.channel?.id === selected)) return [];
  const users = new Map<string, SwitcherItem>();
  for (const item of index) if (item.kind === "user") users.set(item.id, item);
  const messages = getMessages(channel.id);
  const authors: SwitcherItem[] = [];
  for (let i = messages.length - 1; i >= 0 && authors.length < 100; i--) {
    const message = messages[i];
    if (message.webhook_id || message.author.system) continue;
    const user = users.get(message.author.id);
    if (!user) continue;
    users.delete(user.id);
    if (channel.guild_id) {
      const member = getMember(channel.guild_id, user.id);
      if (!member?.joined_at || member.pending) continue;
    }
    authors.push(user);
  }
  return authors;
}

function accessible(index: SwitcherItem[], target: AppDestination) {
  switch (target.kind) {
    case "profile":
      return target.id === getCurrentUserId() || index.some((item) => item.kind === "user" && item.id === target.id);
    case "guildDialog":
      return canOpenGuildDialog(target);
    case "page": {
      const boosts = boostLink(target.path);
      if (boosts) return canUseMemberPages(boosts.guildId);
      const feature = guildFeature(target.path);
      if (!feature) return true;
      const { guildId, page } = feature;
      if (page === "onboarding") return onboardingRequired(guildId);
      if (isCommunitySection(page)) return canViewCommunity(guildId, page);
      if (page === "guild-space") return canViewGuildSpace(guildId);
      if (page === "official-messages") return canViewGuildContent(guildId) && !!getOfficialGuild(guildId);
      if (page === "role-subscriptions") return isJoinedGuild(guildId) && canViewGuildContent(guildId);
      return canAccessMemberSafety(guildId);
    }
    case "event":
      return canViewGuildContent(target.guildId);
    case "guildPage":
      return target.page === "linked-roles" ? canViewGuildContent(target.guildId) : canViewCommunity(target.guildId, communityTargets[target.page]);
    case "channel": {
      const { guildId, channelId, messageId, threadId } = target;
      if (!channelId) return !guildId || canViewGuildContent(guildId);
      const channel = getChannel(channelId);
      if (!channel || channelBarrier(channel, guildId) || !index.some((item) => item.channel?.id === channelId)) return false;
      if (threadId) {
        const thread = getChannel(threadId);
        return !!thread && isThread(thread) && thread.parent_id === channelId && !channelBarrier(thread, guildId)
          && (!messageId || canReadHistory(thread)) && index.some((item) => item.channel?.id === threadId);
      }
      return !messageId || canReadHistory(channel);
    }
    default:
      return true;
  }
}

function linkResult(index: SwitcherItem[], raw: string): Section[] {
  const target = destination(raw.includes("://") ? raw : `https://${raw}`);
  if (!target || target.kind === "external") return [];
  const allowed = accessible(index, target);
  const invite = target.kind === "invite" || target.kind === "studentHub" && target.code;
  const id = !allowed ? "locked" : invite ? "invite" : target.kind === "channel" && target.messageId ? "message" : "link";
  const name = id === "locked" ? t("jQRwp4") : id === "invite" ? t("w6QG3F") : id === "message" ? t("6Fd/j1") : t("qbSCqj");
  return [{ label: t("K2T7sR"), items: [{ kind: "action", id, name, aliases: [], target: allowed ? target : null }] }];
}

function match(item: SwitcherItem, query: string, words: string[]): number {
  if (!query) return 1;
  if (query === item.id || query === item.channel?.id) return 6;
  let best = 0;
  for (const alias of item.aliases) {
    if (alias === query) return 5;
    if (alias.startsWith(query)) best = 4;
    else if (best < 3 && alias.includes(query)) best = 3;
    else if (best < 1 && fuzzy(query, alias)) best = 1;
  }
  if (best >= 3 || words.length < 2) return best;
  let matchedName = false;
  for (const word of words) {
    if (item.aliases.some((alias) => alias.includes(word))) matchedName = true;
    else if ((item.kind !== "text" && item.kind !== "voice") || !item.context.includes(word)) return best;
  }
  return matchedName ? 2 : best;
}

function gameProfiles(raw: string, games: readonly PickerGame[]): Section[] {
  const term = switcherGameQuery(raw);
  if (!term) return [];
  const query = normalize(term);
  const matches: { item: SwitcherItem; score: number }[] = [];
  for (const [rank, game] of games.entries()) {
    const current = switcherGame(game);
    if (!current) continue;
    const item = gameItem(current === game || !game.platform_availability ? current : { ...current, platform_availability: game.platform_availability });
    const name = item.aliases[0];
    const score = name === query ? 10 : name.startsWith(query) ? 7 : Math.max(1, 7 - rank);
    matches.push({ item, score });
    if (matches.length === 100) break;
  }
  if (!matches.length) return [];
  matches.sort((a, b) => b.score - a.score);
  return [{ label: t("gEp2SG"), items: matches.map(({ item }) => item) }];
}

export function switcherResults(index: SwitcherItem[], input: string, recent: readonly string[], selected: string | null,
  guildId: string | null, parent: string | null = null, games: readonly PickerGame[] = []): Section[] {
  const raw = input.trim();
  if (!raw) return suggestions(index, recent, selected, guildId, parent);
  if (raw.startsWith("$")) return gameProfiles(raw, games);
  if (raw.includes("://") || /^(?:www\.)?discord(?:\.gg\/|(?:app)?\.com\/(?:invite|feature|member-verification(?:-for-hub)?)\/)/i.test(raw)) return linkResult(index, raw);
  const prefix = raw.startsWith("@@") ? "@@" : /^[#@!*]/.test(raw) ? raw[0] : "";
  const term = raw.slice(prefix.length).trim();
  const query = normalize(term);
  if (term && !query) return [];
  const words = query.split(" ");
  const scope = prefix === "@" ? getGuild(guildId) : undefined;
  const label = prefix === "#" ? t("W26k4V") : prefix === "!" ? t("zUoI5C") : prefix === "*" ? t("olADPs")
    : scope ? t("FREzQs", { name: scope.name }) : prefix ? t("XFYW1o") : t("K2T7sR");
  if (!query && (prefix === "@" || prefix === "@@")) {
    const items = recentAuthors(index, selected);
    return items.length ? [{ label, items }] : [];
  }
  const matches: { item: SwitcherItem; score: number }[] = [];
  for (const item of index) {
    if (prefix === "#" && item.kind !== "text" && !(query && item.kind === "voice")) continue;
    if (prefix === "!" && item.kind !== "voice") continue;
    if (!query && guildId && (prefix === "#" || prefix === "!") && item.channel?.guild_id !== guildId) continue;
    if (prefix === "*" && item.kind !== "guild") continue;
    if (query && item.kind === "guild" && item.id === guildId) continue;
    if ((prefix === "@" || prefix === "@@") && item.kind !== "user") continue;
    if (scope && item.kind === "user" && !item.contact && !isMember(scope.id, item.id)) continue;
    const score = match(item, query, words);
    if (!score || (item.kind === "voice" && !can(Permissions.CONNECT, item.channel))) continue;
    const c = item.channel;
    const boost = c && recent.includes(c.id) ? 3 : c?.guild_id === guildId || (item.kind === "user" && item.contact) ? 2 : item.kind === "group" ? 0 : 1;
    const voicePenalty = item.kind === "voice" && prefix !== "!" ? 4 : 0;
    matches.push({ item, score: score * 4 + boost - voicePenalty });
  }
  if (!matches.length) return [];
  matches.sort((a, b) => b.score - a.score);
  const source = (item: SwitcherItem) => item.kind === "voice" ? "text" : item.kind;
  const mixed = !prefix && matches.length > 5 && matches.some(({ item }) => source(item) !== source(matches[0].item));
  const counts = mixed ? new Map<string, number>() : null;
  const items: SwitcherItem[] = [];
  const profiles: SwitcherItem[] = [];
  for (const { item } of matches) {
    if (item.kind === "game") {
      if (profiles.length < 3) profiles.push(item);
      continue;
    }
    if (counts) {
      const key = source(item);
      const count = counts.get(key) ?? 0;
      if (count === 5) continue;
      counts.set(key, count + 1);
    }
    items.push(item);
    if (items.length === 100) break;
  }
  items.push(...profiles);
  return [{ label, items }];
}
