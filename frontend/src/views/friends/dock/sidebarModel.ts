import type { Activity, Channel, VoiceState } from "@/discord/types";
import { compareIds } from "@/utils/snowflake";
import type { FriendRow } from "../filter";

export function sidebarWidth(width: number, appBar: boolean) {
  return appBar ? Math.max(280, Math.min(320, width)) : width < 200 ? 64 : Math.min(width, 320);
}

export function resizeKey(width: number, key: string, appBar: boolean) {
  switch (key) {
    case "Home": return appBar ? 280 : 64;
    case "End": return 320;
    case "ArrowLeft": return sidebarWidth(Math.max(width + 10, 200), appBar);
    case "ArrowRight": return sidebarWidth(width - 10, appBar);
  }
}

export type Grouping = 0 | 1 | 2;
export interface SidebarOptions { groupingMode: Grouping; voiceGroupingEnabled: boolean }
export interface SidebarFriend extends FriendRow {
  name: string;
  offline: boolean;
  game?: Activity;
  listening?: Activity;
  voice?: { channel: Channel; state: VoiceState };
}

export interface VoiceGroup {
  channel: Channel;
  rows: SidebarFriend[];
}

export interface FriendSection {
  key: string;
  kind: "active" | "game" | "letter" | "online" | "offline";
  label?: string;
  game?: Activity;
  count: number;
  rows: SidebarFriend[];
  groups: VoiceGroup[];
}

const order = { active: 0, game: 1, letter: 2, online: 3, offline: 4 };

function category(row: SidebarFriend, mode: Grouping, locale: string): Pick<FriendSection, "kind" | "key" | "label" | "game"> {
  if (mode === 2) {
    const first = /^\s*(\p{L})/u.exec(row.name.normalize("NFD"));
    const label = first?.[1].toLocaleUpperCase(locale) ?? "#";
    return { key: `letter:${label}`, kind: "letter", label };
  }
  if (mode === 1 && row.game) {
    const game = row.game;
    return { key: `game:${game.application_id ?? game.name}`, kind: "game", label: game.name, game };
  }
  if (row.offline) return { key: "offline", kind: "offline" };
  if (mode === 0 && (row.game || row.voice)) return { key: "active_now", kind: "active" };
  return { key: "online", kind: "online" };
}

export function groupFriends(friends: readonly SidebarFriend[], options: SidebarOptions, locale: string) {
  const { groupingMode, voiceGroupingEnabled } = options;
  const byKey = new Map<string, FriendSection>();
  for (const row of friends) {
    const meta = category(row, groupingMode, locale);
    let section = byKey.get(meta.key);
    if (!section) {
      section = { ...meta, rows: [], groups: [], count: 0 };
      byKey.set(meta.key, section);
    }
    section.rows.push(row);
    section.count++;
  }
  const sections = [...byKey.values()];
  const collator = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
  sections.sort((a, b) => order[a.kind] - order[b.kind] ||
    (a.kind === "letter" ? Number(a.label === "#") - Number(b.label === "#") : 0) ||
    collator.compare(a.label ?? "", b.label ?? "") || (a.key < b.key ? -1 : Number(a.key > b.key)));
  for (const section of sections) {
    section.rows.sort((a, b) => (section.kind === "online" ? Number(!!b.listening) - Number(!!a.listening) : 0) ||
      (groupingMode === 2 ? 0 : Number(a.offline) - Number(b.offline)) ||
      collator.compare(a.name, b.name) || compareIds(a.user.id, b.user.id));
    if (!voiceGroupingEnabled || groupingMode === 2 || section.rows.length < 2) continue;
    const groups = new Map<string, VoiceGroup>();
    for (const row of section.rows) {
      if (!row.voice) continue;
      const { channel } = row.voice;
      let group = groups.get(channel.id);
      if (!group) {
        group = { channel, rows: [] };
        groups.set(channel.id, group);
      }
      group.rows.push(row);
      if (group.rows.length === 2) section.groups.push(group);
    }
    if (!section.groups.length) continue;
    section.groups.sort((a, b) => compareIds(a.channel.id, b.channel.id));
    section.rows = section.rows.filter(row => !row.voice || groups.get(row.voice.channel.id)?.rows.length === 1);
  }
  return sections;
}

export function searchTerm(text: string) {
  return text.toLocaleLowerCase().normalize("NFD").replaceAll(/[\u0300-\u036f]/g, "").normalize("NFC").trim();
}

export function searchFriends(rows: readonly SidebarFriend[], term: string, hideNames: boolean, redact?: (text: string) => string) {
  if (!term || hideNames) return [];
  const matches = (name: string) => searchTerm(redact ? redact(name) : name).includes(term);
  return rows.filter(({ name, user }) => matches(name) || matches(user.username) || !!user.global_name && matches(user.global_name))
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}
