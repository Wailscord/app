import { ChannelType } from "@/discord/types";
import { t } from "@/i18n";
import {
  getChannel, getChannelUnreadState, getCurrentUserId, getDiscoverableVoiceState, getMessage,
  getRelationships, getTypingUsers, getUser, hasUnread, isFriend, isGuildOrCategoryOrChannelMuted,
} from "@/stores";
import { getUserAffinity } from "@/stores/userAffinities";
import { canReadHistory } from "@/stores/channelAccess";
import { snowflake, timestampFromId } from "@/utils";
import { messageRestriction } from "@/views/chat/restrictions";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { visiblePeer, type ChannelTab, type WidgetRoom } from "./widgetChannelAccess";

interface History { messages: readonly string[]; voice: readonly string[] }
interface Input {
  tab: ChannelTab;
  rooms: ReadonlyMap<string, WidgetRoom>;
  history: History;
  switcher: readonly string[];
  favorites: readonly string[];
  currentVoice?: string;
  lastGuild: string | null;
  collapsed(key: string): boolean;
  now: number;
}
export interface RoomSection { key: string; title: string; count: number; rooms: WidgetRoom[] }

export function roomTyping(room: WidgetRoom) {
  if (hidePersonalInformation(useStreamerMode.getState()) || !canReadHistory(room.channel)) return [];
  const me = getCurrentUserId();
  return getTypingUsers(room.channel.id).filter(id => id !== me && visiblePeer(id) && getUser(id) &&
    (room.guild || room.recipients.some(user => user.id === id))).sort((a, b) => Number(isFriend(b)) - Number(isFriend(a)) || affinity(b) - affinity(a));
}

const affinity = (id: string) => getUserAffinity(id)?.communication_probability ?? 0;

export function typingShade(id: string) {
  const score = affinity(id);
  return isFriend(id) || score <= 0 ? undefined : score >= .1634 ? "high" : "low";
}

function lastMessage(room: WidgetRoom) {
  const id = room.channel.last_message_id;
  return snowflake(id) ? timestampFromId(id) : 0;
}

function newest(a: WidgetRoom, b: WidgetRoom) {
  return lastMessage(b) - lastMessage(a) || a.channel.id.localeCompare(b.channel.id);
}

function textActivity(room: WidgetRoom, now: number) {
  const channel = room.channel;
  const last = channel.last_message_id && getMessage(channel.id, channel.last_message_id);
  const typing = roomTyping(room).some(isFriend) ? 1.5 * .4 : 0;
  const age = Math.max(0, now - lastMessage(room));
  if (age >= 1800000 || (last && messageRestriction(last))) return typing;
  const { mentionCount } = getChannelUnreadState(channel.id);
  const recent = Math.max(0, 1 - age / 600000);
  const message = .8 * Math.min(1, recent * 10 / 7);
  const unread = hasUnread(channel.id) ? .8 * (1 - age / 1800000) : 0;
  const author = last && isFriend(last.author.id) ? 1.2 * .4 : 0;
  return typing + message + unread + recent * (2 * Math.min(mentionCount, 3) + author);
}

function shuffle(text: string) {
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  return value >>> 0;
}

function suggested(input: Input, guilds: readonly string[], exclude: Set<string>) {
  const ids = new Map<string, WidgetRoom>();
  const include = (id: string) => {
    const room = input.rooms.get(id);
    if (room && !exclude.has(id)) ids.set(id, room);
  };
  const current = input.currentVoice && input.rooms.get(input.currentVoice);
  if (current && !input.favorites.includes(current.channel.id)) ids.set(current.channel.id, current);
  for (const id of input.history.voice) {
    if (ids.size >= 8) break;
    include(id);
  }
  if (ids.size < 8) {
    const date = new Date(input.now);
    const seed = shuffle([date.getDate(), date.getMonth() + 1, date.getFullYear() % 100].map(n => String(n).padStart(2, "0")).join(""));
    const candidates: { id: string; count: number; order: number }[] = [];
    for (const { channel, occupants } of input.rooms.values()) {
      if (exclude.has(channel.id) || ids.has(channel.id) || !channel.guild_id || !guilds.includes(channel.guild_id)) continue;
      candidates.push({ id: channel.id, count: occupants.filter(peer => isFriend(peer.user.id)).length, order: shuffle(`${seed}:${channel.id}`) });
    }
    candidates.sort((a, b) => b.count - a.count || a.order - b.order);
    for (const { id } of candidates) {
      if (ids.size >= 8) break;
      include(id);
    }
  }
  return Array.from(ids.values());
}

export function channelSections(input: Input) {
  const { tab, rooms, history, favorites, collapsed, now } = input;
  const voice = tab === "voice";
  const sections: RoomSection[] = [];
  function section(key: string, title: string, all: WidgetRoom[]) {
    if (!all.length) return;
    const rows = collapsed(key) ? all.filter(({ channel, occupants }) => {
      if (voice) return occupants.some(peer => isFriend(peer.user.id));
      if (key === "ACTIVE_NOW") return false;
      return hasUnread(channel.id) || getChannelUnreadState(channel.id).highImportanceMentionCount > 0;
    }) : all;
    sections.push({ key, title, count: all.length, rooms: rows });
  }
  const starred: WidgetRoom[] = [];
  for (const id of favorites) {
    const room = rooms.get(id);
    if (room && room.channel.type !== ChannelType.DM) starred.push(room);
  }
  section("FAVORITES", t(voice ? "OskevP" : "GKTlS6"), starred);
  const excluded = new Set(favorites);
  if (voice) {
    const friends: WidgetRoom[] = [];
    for (const { id } of getRelationships()) {
      if (!isFriend(id)) continue;
      const state = getDiscoverableVoiceState(id);
      if (!state?.channel_id || excluded.has(state.channel_id)) continue;
      const room = rooms.get(state.channel_id);
      if (!room?.occupants.some(peer => peer.state === state)) continue;
      friends.push(room);
      excluded.add(state.channel_id);
    }
    section("FRIENDS_IN_VOICE", t("C+ojiQ"), friends);
  }

  const guilds = new Set<string>();
  if (input.lastGuild) guilds.add(input.lastGuild);
  for (const id of [...input.switcher, ...history.voice, ...history.messages]) {
    const guildId = getChannel(id)?.guild_id;
    if (guildId) guilds.add(guildId);
    if (guilds.size >= 3) break;
  }
  const preferred = Array.from(guilds).slice(0, 2);
  const voiceGuild = getChannel(input.currentVoice)?.guild_id;
  if (voiceGuild) guilds.add(voiceGuild);
  const recent = new Set([...input.switcher, ...history.messages]);
  const activity = new Map<string, number>();
  const dms: WidgetRoom[] = [], text: WidgetRoom[] = [], active: WidgetRoom[] = [];
  for (const room of rooms.values()) {
    const { id, guild_id } = room.channel;
    if (!guild_id) { dms.push(room); continue; }
    if (!voice && recent.has(id)) text.push(room);
    if (excluded.has(id) || isGuildOrCategoryOrChannelMuted(guild_id, id) || !canReadHistory(room.channel)) continue;
    if (!guilds.has(guild_id) && !roomTyping(room).some(isFriend) && !room.occupants.some(peer => isFriend(peer.user.id))) continue;
    const score = voice ? (room.occupants.length ? 1.25 : 0) : textActivity(room, now);
    if (!score) continue;
    activity.set(id, score * (1 + Number(guild_id === voiceGuild) + .4 * Number(guild_id === input.lastGuild)));
    active.push(room);
  }
  function byScore(a: WidgetRoom, b: WidgetRoom) {
    return (activity.get(b.channel.id) ?? 0) - (activity.get(a.channel.id) ?? 0);
  }
  active.sort((a, b) => byScore(a, b) || a.channel.id.localeCompare(b.channel.id));
  section("ACTIVE_NOW", t(voice ? "eiie2x" : "d3yO98"), active.slice(0, voice ? 100 : 8));
  if (voice) {
    section("SUGGESTED_VOICE_CHANNELS", t("9ME4wE"), suggested(input, preferred, excluded));
  } else {
    section("DMS", t("YUU0RF"), dms.sort(newest).slice(0, 5));
    const unread = (room: WidgetRoom) => hasUnread(room.channel.id) || getChannelUnreadState(room.channel.id).mentionCount > 0;
    text.sort((a, b) => byScore(a, b) || Number(unread(b)) - Number(unread(a)) || newest(a, b));
    section("TEXT_CHANNELS", t("uC6Lhg"), text.slice(0, 8));
  }
  return sections;
}
