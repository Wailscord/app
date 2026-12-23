import type { Channel, Role, User } from "@/discord/types";
import {
  can,
  getChannelMessages,
  getCurrentUser,
  getGuildChannels,
  getMembers,
  getNick,
  getPrivateChannels,
  getRelationships,
  getSortedRoles,
  getUser,
  isBlockedOrIgnored,
  isFriend,
  isListedConversation,
  isThread,
  isVoiceChannel,
} from "@/stores";
import { setting } from "@/stores/userSettings";
import { applyHooks } from "@/extensions/hooks";
import { t } from "@/i18n";
import { searchGuildMembers } from "@/stores/actions/composer";
import type { EmojiPack } from "@/stores/emojiPacks";
import { Permissions } from "@/utils";
import { fuzzy } from "@/utils/fuzzy";
import { frecencyScore } from "@/utils/frecency";
import { allUnicode, customEmojiById, emojiFrecency, searchEmojis, type PickerEmoji } from "@/views/expression/emojiData";

export interface UserResult {
  user: User;
  nick: string | null;
}

export interface GlobalResult {
  text: string;
  description: string;
}

export interface MentionResults {
  users: UserResult[];
  globals: GlobalResult[];
  roles: Role[];
}

export function recentAuthors(channel: Channel, limit: number): User[] {
  const seen = new Set<string>();
  const out: User[] = [];
  const messages = getChannelMessages(channel.id).messages;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (seen.has(m.author.id) || m.author.bot === true) continue;
    seen.add(m.author.id);
    out.push(getUser(m.author.id) ?? m.author);
    if (out.length >= limit) break;
  }
  return out;
}

export function candidateUsers(channel: Channel): User[] {
  if (channel.guild_id == null) {
    const me = getCurrentUser();
    const ids = channel.recipient_ids ?? channel.recipients?.map((u) => u.id) ?? [];
    return [...ids.map((id) => getUser(id)).filter((u): u is User => u != null), ...(me == null ? [] : [me])];
  }
  return getMembers(channel.guild_id)
    .map((m) => getUser(m.user_id))
    .filter((u): u is User => u != null);
}

export function matchUsers(query: string, users: Iterable<User>, guildId: string | undefined, limit: number): UserResult[] {
  const q = query.toLocaleLowerCase();
  const strong: { user: User; key: string }[] = [];
  const weak: { user: User; key: string }[] = [];
  for (const user of users) {
    const nick = getNick(guildId, user.id)?.toLocaleLowerCase();
    const global = user.global_name?.toLocaleLowerCase();
    const names = [user.username.toLocaleLowerCase(), nick, global].filter((n): n is string => n != null);
    const key = global ?? nick ?? user.username;
    if (names.some((n) => n.startsWith(q))) strong.push({ user, key });
    else if (weak.length < 50 && names.some((n) => fuzzy(q, n))) weak.push({ user, key });
  }
  const byKey = (a: { key: string }, b: { key: string }) => a.key.localeCompare(b.key);
  return [...strong.sort(byKey), ...weak.sort(byKey)].slice(0, limit).map(({ user }) => ({ user, nick: getNick(guildId, user.id) }));
}

const everyone = () => ({ text: "@everyone", description: t("lHC4zy") });
const here = () => ({ text: "@here", description: t("OE6mOz") });

function messageRecipients(channel: Channel, query: string, limit: number) {
  const me = getCurrentUser()?.id;
  const users = new Map<string, User>();
  function add(user: User | undefined) {
    if (user && user.id !== me && !isBlockedOrIgnored(user.id)) users.set(user.id, user);
  }
  for (const dm of getPrivateChannels()) {
    if (!isListedConversation(dm)) continue;
    if (dm.recipient_ids) for (const id of dm.recipient_ids) add(getUser(id));
    else dm.recipients?.forEach(add);
  }
  for (const { id } of getRelationships()) if (isFriend(id)) add(getUser(id));
  if (channel.guild_id) {
    if (query) {
      for (const member of getMembers(channel.guild_id)) add(getUser(member.user_id));
    } else {
      for (const user of recentAuthors(channel, limit)) add(user);
    }
  }
  return matchUsers(query, users.values(), channel.guild_id, limit);
}

export function queryMentions(channel: Channel, query: string, limit = 10, optionType?: number | "recipient"): MentionResults {
  if (optionType === "recipient") return { users: messageRecipients(channel, query, limit), globals: [], roles: [] };
  const guildId = channel.guild_id;
  const allowUsers = optionType !== 8;
  if (allowUsers && guildId != null && query !== "") searchGuildMembers(guildId, query, limit);
  const users = allowUsers && query === "" && guildId != null ? recentAuthors(channel, limit).map((user) => ({ user, nick: getNick(guildId, user.id) })) : [];
  const userResults = !allowUsers ? [] : users.length > 0 ? users : matchUsers(query, candidateUsers(channel), guildId, limit);
  let count = userResults.length;
  const q = query.toLowerCase();
  const roles: Role[] = [];
  const canEveryone = guildId != null && can(Permissions.MENTION_EVERYONE, channel);
  if (guildId != null && optionType !== 6 && (count < limit || optionType === 9)) {
    for (const r of getSortedRoles(guildId)) {
      if (r.id === guildId || !(optionType != null || r.mentionable || canEveryone) || !fuzzy(q, r.name.toLowerCase())) continue;
      if ((optionType === 9 ? 0 : count) + roles.length >= limit) break;
      roles.push(r);
    }
    count += roles.length;
  }
  const globals: GlobalResult[] = [];
  if (guildId != null && canEveryone && optionType == null) {
    if (count < limit && fuzzy(q, "everyone")) globals.push(everyone());
    if (count + globals.length < limit && fuzzy(q, "here")) globals.push(here());
  }
  if (optionType == null) {
    if (count + globals.length < limit && gameMentionsEnabled() && fuzzy(q, "game")) globals.push({ text: "@game", description: t("1kR88y") });
    if (count + globals.length < limit && fuzzy(q, "time")) globals.push({ text: "@time", description: t("V6L3TV") });
  }
  return { users: userResults, globals, roles };
}

export const gameMentionsEnabled = () => setting("textAndImages", "includeGameMentionsInAutocomplete") !== false;

export function queryChannels(channel: Channel, query: string, limit = 10, types?: number[], voice?: boolean): Channel[] {
  if (channel.guild_id == null) return [];
  const q = query.toLocaleLowerCase();
  return getGuildChannels(channel.guild_id)
    .filter((c) => (types?.length ? types.includes(c.type) : c.type !== 4 && !isThread(c) && (voice == null || isVoiceChannel(c) === voice)) && can(Permissions.VIEW_CHANNEL, c) && (c.name ?? "").toLocaleLowerCase().includes(q))
    .sort((a, b) => Number(isVoiceChannel(a)) - Number(isVoiceChannel(b)) || (a.position ?? 0) - (b.position ?? 0))
    .slice(0, limit);
}

export function rankEmojis(query: string, packs?: readonly EmojiPack[]): PickerEmoji[] {
  const history = emojiFrecency();
  const custom = [...customEmojiById(packs).values()];
  return searchEmojis(query, [...custom, ...allUnicode()], (key) => (history[key] == null ? null : frecencyScore(history[key])));
}

export const queryEmojis = (query: string, limit = 10, packs?: readonly EmojiPack[]): PickerEmoji[] =>
  applyHooks("emoji.suggestions", rankEmojis(query, packs), { query }).slice(0, limit);
