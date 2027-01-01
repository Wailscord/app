import type { Channel, User } from "@/discord/types";
import { t } from "@/i18n";
import { getChannel, getCurrentUser, getNick, isBlockedOrIgnored } from "@/stores";
import { localTime, userTag } from "@/utils";
import { candidateUsers, matchUsers, recentAuthors } from "@/views/composer/autocomplete/queries";
import type { SearchPanel } from "./DMSearchScope";
import { channelAnswer, conversationName, searchableChannels, searchResolver } from "./resolver";
import { AUTHOR_TYPES, dateWords, FILTER_KEYS, HAS_VALUES, type FilterName, type Token } from "./tokenizer";

export type Scope = SearchPanel["scope"];
export const FIRST_SEARCH_DAY = "2015-05-15";
export const today = () => localTime(new Date()).slice(0, 10);

export type DateField = "BEFORE" | "ON" | "AFTER";
export type ChoiceField = "FROM" | "MENTIONS" | "IN" | "HAS" | "AUTHOR_TYPE" | "PINNED";
export interface Choice {
  value: string;
  label: string;
  description?: string;
  user?: User;
  channel?: Channel;
}

export function available(field: FilterName, scope: Scope, hidden: boolean) {
  if (field === "FROM" || field === "MENTIONS") return !hidden;
  if (field === "IN") return scope === "guild" || (scope === "allDMs" && !hidden);
  return true;
}

function people(channel: Channel, scope: Scope, needle: string, ids: string[]) {
  const me = getCurrentUser();
  const query = needle.replace(/^@/, "");
  const allowed = (user: User) => user.id !== me?.id && !isBlockedOrIgnored(user.id);
  let users: Iterable<User>;
  if (scope === "allDMs") {
    const recipients = new Map<string, User>();
    for (const dm of searchableChannels()) {
      if (ids.length && !ids.includes(dm.id)) continue;
      for (const user of candidateUsers(dm)) if (allowed(user)) recipients.set(user.id, user);
      if (!query && recipients.size >= 10) break;
    }
    users = recipients.values();
  } else {
    const recent = scope === "guild" && !query ? recentAuthors(channel, 10).filter(allowed) : [];
    users = recent.length ? recent : candidateUsers(channel).filter(allowed);
  }
  const options: Choice[] = [];
  if (me && ("me".startsWith(query) || t("Qf3ptv").toLowerCase().startsWith(query) || me.username.toLowerCase().startsWith(query))) {
    options.push({ label: t("Qf3ptv"), description: userTag(me), value: me.id, user: me });
  }
  const matches = !query ? users : matchUsers(query.split("#")[0], users, channel.guild_id, 10).map(({ user }) => user);
  for (const user of matches) {
    if (query.includes("#") && !userTag(user).toLowerCase().startsWith(query)) continue;
    const label = getNick(channel.guild_id, user.id) ?? user.global_name ?? user.username;
    options.push({ label, description: userTag(user), value: user.id, user });
    if (options.length === 10) break;
  }
  return options;
}

function channels(channel: Channel, needle: string) {
  const query = needle.replace(/^#?"?/, "").replace(/"$/, "").replaceAll(/\\(.)/g, "$1");
  const choices: Choice[] = [];
  for (const c of searchableChannels(channel.guild_id)) {
    const label = conversationName(c);
    if (!label.toLowerCase().includes(query) && !c.id.startsWith(query)) continue;
    const option = { label, description: getChannel(c.parent_id)?.name ?? undefined, value: c.id, channel: c };
    if (c.id === channel.id) choices.unshift(option);
    else choices.push(option);
    if (choices.length === 10) break;
  }
  return choices;
}

export function choices(field: FilterName, channel: Channel, scope: Scope, text: string, channelIds: string[]): Choice[] {
  const needle = text.toLowerCase();
  if (field === "FROM" || field === "MENTIONS") return people(channel, scope, needle, channelIds);
  if (field === "IN") return channels(channel, needle);
  if (field === "HAS" || field === "AUTHOR_TYPE") {
    const sign = needle.startsWith("-") ? "-" : "";
    return (field === "HAS" ? HAS_VALUES : AUTHOR_TYPES)
      .map(([key, value]) => ({ label: sign + t(key), value: sign + value }))
      .filter((o) => o.label.toLowerCase().startsWith(needle));
  }
  const words = field === "PINNED" ? ["true", "false"] : field === "ON" || field === "BEFORE" || field === "AFTER" ? dateWords() : [];
  return words.filter((s) => s.startsWith(needle)).slice(0, 10).map((value) => ({ label: value, value }));
}

export function answer(choice: Choice) {
  if (choice.channel) return channelAnswer(choice.channel);
  if (!choice.user) return choice.label;
  const user = choice.user;
  if (user.id === getCurrentUser()?.id) return "@me";
  const tag = userTag(user);
  const discriminator = tag === user.username ? undefined : user.discriminator;
  if (discriminator ? /[@#:]/.test(user.username) : !/^[a-z0-9_.]{2,32}$/i.test(tag) || /^\d{17}/.test(tag)) return user.id;
  return searchResolver().findUser(user.username, discriminator) === user.id ? tag : user.id;
}

const keys = new Map(FILTER_KEYS);
export function prefix(field: FilterName) {
  const key = keys.get(field);
  if (!key) throw new Error(`Unknown filter: ${field}`);
  return `${t(key)}:`;
}

export interface Term {
  field: ChoiceField | DateField;
  value: string;
  text: string;
}

function term(token: Token, text: string): Term | undefined {
  switch (token.type) {
    case "ANSWER_USERNAME_FROM": return { field: "FROM", value: String(token.data.get("userId")), text };
    case "ANSWER_USERNAME_MENTIONS": return { field: "MENTIONS", value: String(token.data.get("userId")), text };
    case "ANSWER_HAS": return { field: "HAS", value: String(token.data.get("has")), text };
    case "ANSWER_AUTHOR_TYPE": return { field: "AUTHOR_TYPE", value: String(token.data.get("author_type")), text };
    case "ANSWER_PINNED": return { field: "PINNED", value: String(token.data.get("pinned")), text };
    case "ANSWER_IN": return { field: "IN", value: (token.data.get("channelIds") as string[]).join(","), text };
    case "ANSWER_BEFORE": case "ANSWER_AFTER": case "ANSWER_ON": {
      const field = token.type === "ANSWER_BEFORE" ? "BEFORE" : token.type === "ANSWER_AFTER" ? "AFTER" : "ON";
      const date = new Date(token.data.get(field === "BEFORE" ? "end" : "start") as Date);
      if (field === "AFTER") date.setDate(date.getDate() - 1);
      return { field, value: localTime(date).slice(0, 10), text };
    }
  }
}

export function splitFilters(tokens: Token[], scope: Scope, hidden: boolean) {
  const terms: Term[] = [];
  let rest = "";
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i], next = tokens[i + 1];
    if (next?.type.startsWith("ANSWER_")) {
      const item = term(next, token.full() + next.full());
      if (item && available(item.field, scope, hidden)) {
        terms.push(item);
        i++;
        continue;
      }
    }
    const text = token.full();
    rest += rest.endsWith(" ") && text.startsWith(" ") ? text.trimStart() : text;
  }
  return { terms, rest: rest.trim() };
}

export function filterQuery(terms: Term[], rest: string) {
  return `${terms.map((item) => item.text).join(" ")} ${rest}`.trim();
}

export function inChannels(tokens: Token[]) {
  return tokens.flatMap((token) => token.type === "ANSWER_IN" ? token.data.get("channelIds") as string[] : []);
}
