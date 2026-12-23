import { RelationshipType, type Activity, type Channel, type Member } from "@/discord/types";
import { S, t } from "@/i18n";
import { fuzzy } from "@/utils/fuzzy";
import { displayName } from "@/utils/names";
import { ActivityType } from "@/views/members/activity";
import type { FriendRow } from "../filter";

export interface FriendGroup {
  id: string;
  name: string;
  userIds: string[];
}

export interface Person extends FriendRow {
  name: string;
  member?: Member;
  voice?: Channel;
  offline: boolean;
  favorite: boolean;
  suggestion?: boolean;
  sortKey: string;
}

const categories = ["SAME_ACTIVITY", "IN_GAME", "ACTIVITIES", "ONLINE", "OFFLINE"] as const;
type Category = typeof categories[number];
export interface PeopleSection {
  key: Category | "FAVORITES" | "FRIEND_REQUESTS" | "SUGGESTIONS" | `GROUP:${string}`;
  group?: FriendGroup;
  rows: Person[];
}

export function isGame(activity: Activity) {
  return (activity.type === ActivityType.PLAYING || activity.type === ActivityType.COMPETING) && !!activity.application_id;
}

function displayable(activity: Activity) {
  return activity.type === ActivityType.PLAYING || activity.type === ActivityType.COMPETING ||
    activity.type === ActivityType.WATCHING || activity.type === ActivityType.STREAMING;
}

function categoryFor(activities: readonly Activity[], app: string | undefined, voice: Channel | undefined, offline: boolean): [Category, readonly Activity[]] {
  if (app) {
    const same = activities.filter(a => a.application_id === app && displayable(a));
    if (same.length) return ["SAME_ACTIVITY", same];
  }
  const games = activities.filter(isGame);
  if (games.length) return ["IN_GAME", games];
  if (voice) return ["ACTIVITIES", activities];
  return [offline ? "OFFLINE" : "ONLINE", activities.filter(displayable)];
}

function compare(a: Person, b: Person) {
  return a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0;
}

interface Projection {
  account: string;
  app?: string;
  favorites: readonly string[];
  groups: readonly FriendGroup[];
  rank?: Readonly<Record<string, number>>;
  suggestions?: Readonly<Record<string, number>>;
  member: (id: string) => Member | undefined;
  voice: (id: string) => Channel | undefined;
  ignored: (id: string) => boolean;
  hideNames: boolean;
  redact: (text: string) => string;
}

export function peopleSections(rows: readonly FriendRow[], options: Projection): PeopleSection[] {
  const { account, app, favorites, groups, hideNames, redact } = options;
  const friends = new Map<string, Person>();
  const starred = new Map<string, Person | undefined>(favorites.map(id => [id, undefined]));
  const requests: Person[] = [];
  const suggestions: Person[] = [];
  const byCategory = new Map<Category, Person[]>();
  for (const row of rows) {
    const { user, relationship: rel, status } = row;
    const id = user.id;
    const friend = rel.type === RelationshipType.FRIEND;
    const suggested = !hideNames && !user.bot && !user.system && (rel.type === RelationshipType.NONE || rel.type === RelationshipType.IMPLICIT)
      ? options.suggestions?.[id] : undefined;
    if (id !== rel.id || id === account || rel.user_ignored || rel.is_spam_request || options.ignored(id) ||
      !friend && suggested == null && rel.type !== RelationshipType.INCOMING_REQUEST && rel.type !== RelationshipType.OUTGOING_REQUEST) continue;
    const offline = status !== "online" && status !== "idle" && status !== "dnd";
    const member = !hideNames && friend ? options.member(id) : undefined;
    const name = hideNames ? t(S.UNKNOWN_USER) : redact(displayName(user, member, rel));
    const voice = !hideNames && !offline ? options.voice(id) : undefined;
    const presence = offline ? [] : row.activities;
    if (suggested != null) {
      const active = voice || presence.length;
      suggestions.push({ ...row, name, voice, offline, favorite: false, suggestion: true, activities: presence,
        sortKey: `${active ? 0 : 1}${String(suggested).padStart(7, "0")}\0${name.toLowerCase()}\0${id}` });
      continue;
    }
    if (!friend) {
      const since = Math.max(0, Date.parse(rel.since ?? "") || 0);
      requests.push({ ...row, name, voice, offline, favorite: false, activities: presence,
        sortKey: `${String(9_999_999_999_999 - Math.min(9_999_999_999_999, since)).padStart(13, "0")}\0${id}` });
      continue;
    }
    const [category, activities] = categoryFor(presence, app, voice, offline);
    const game = category === "IN_GAME" ? `${redact(activities[0]?.name ?? "").trim().toLowerCase() || "\uffff"}\0` : "";
    const rank = String(options.rank?.[id] ?? 1000000).padStart(7, "0");
    const sortKey = `${status === "online" ? 0 : 1}${activities.some(displayable) ? 0 : 1}${status === "idle" || status === "dnd" ? 0 : 1}\0${game}${rank}\0${name.toLowerCase()}\0${id}`;
    const person = { ...row, name, member, voice, offline, activities, favorite: starred.has(id), sortKey };
    if (groups.length && !hideNames) friends.set(id, person);
    if (person.favorite) {
      starred.set(id, activities === presence ? person : { ...person, activities: presence });
    } else {
      const list = byCategory.get(category);
      if (list) list.push(person);
      else byCategory.set(category, [person]);
    }
  }
  const sections: PeopleSection[] = [];
  const pinned: Person[] = [];
  for (const person of starred.values()) if (person) pinned.push(person);
  if (pinned.length) sections.push({ key: "FAVORITES", rows: pinned });
  if (requests.length) sections.push({ key: "FRIEND_REQUESTS", rows: requests.sort(compare) });
  if (!hideNames) for (const group of groups) {
    const members: Person[] = [];
    for (const id of group.userIds) {
      const person = friends.get(id);
      if (person) members.push(person);
    }
    if (members.length) sections.push({ key: `GROUP:${group.id}`, group, rows: members.sort(compare) });
  }
  for (const key of categories) {
    if (key === "ONLINE" && suggestions.length) sections.push({ key: "SUGGESTIONS", rows: suggestions.sort(compare) });
    const list = byCategory.get(key);
    if (list) sections.push({ key, rows: list.sort(compare) });
  }
  return sections;
}

function similarity(term: string, value: string) {
  const radius = Math.floor(Math.max(term.length, value.length) / 2) - 1;
  if (radius < 0 || !value || !term) return 0;
  const used = new Uint8Array(value.length);
  let matched = "";
  for (let i = 0; i < term.length; i++) {
    const end = Math.min(value.length - 1, i + radius);
    for (let j = Math.max(0, i - radius); j <= end; j++) {
      if (used[j] || term[i] !== value[j]) continue;
      used[j] = 1;
      matched += term[i];
      break;
    }
  }
  const count = matched.length;
  if (!count) return 0;
  let index = 0, differences = 0;
  for (let i = 0; i < used.length; i++) if (used[i] && matched[index++] !== value[i]) differences++;
  const score = (count / term.length + count / value.length + 1 - Math.floor(differences / 2) / count) / 3;
  if (score < .7) return score;
  let prefix = 0;
  while (prefix < 4 && term[prefix] === value[prefix]) prefix++;
  return score + .1 * (prefix === 4 ? 5 : prefix) * (1 - score);
}

function normalized(text: string) {
  return text.normalize("NFKD").toLocaleLowerCase();
}

export function searchPeople(sections: readonly PeopleSection[], query: string, hideNames: boolean, redact: (text: string) => string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return sections;
  const terms = needle.split(",").map(text => text.trim()).filter(Boolean);
  const folded = terms.map(normalized);
  const result: PeopleSection[] = [];
  for (const section of sections) {
    const exact = section.group || section.key === "FAVORITES";
    const rows: Person[] = [];
    const ranks: { person: Person; score: number; term: number }[] = [];
    for (const person of section.rows) {
      const { user, relationship, activities } = person;
      const names = hideNames ? [] : [user.username, user.global_name, relationship.nickname];
      const values = [...names, ...activities.map(a => a.name)]
        .filter((name): name is string => !!name?.trim()).map(name => redact(name).trim().toLowerCase());
      if (exact) {
        if (values.some(name => name.includes(needle))) rows.push(person);
        continue;
      }
      const candidates = values.map(normalized);
      const firstTerm = folded.findIndex(term => candidates.some(value => fuzzy(term, value)));
      if (firstTerm < 0) continue;
      let score = 0;
      for (const term of terms) for (const value of values) score = Math.max(score, similarity(term, value));
      ranks.push({ person, score, term: firstTerm });
    }
    if (!exact) {
      ranks.sort((a, b) => b.score - a.score || a.term - b.term);
      for (const match of ranks) rows.push(match.person);
    }
    if (rows.length) result.push({ ...section, rows });
  }
  return result;
}
