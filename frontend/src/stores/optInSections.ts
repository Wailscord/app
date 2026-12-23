import { ChannelType, type Channel } from "@/discord/types";
import { timestampFromId } from "@/utils/snowflake";
import { Permissions } from "@/utils/permissions";
import { getActiveThreads, getChannel, getGuildChannels, hasJoinedThread, isThread, isVoiceChannel, sidebarOrder } from "./channel";
import { isChannelListed } from "./channelAccess";
import { defineStore, readJSON, touch, writeJSON } from "./core";
import { getGuild } from "./guild";
import { getMember } from "./member";
import { can } from "./permission";
import { getAckTimestamp, getMentionCount, hasUnread, useReadStateStore } from "./readState";
import { getCurrentUserId } from "./user";
import { isCategoryMuted, isChannelMuted, isChannelOrParentOptedIn, isOptInEnabled, isPinned } from "./userGuildSettings";
import { setting } from "./userSettings";
import { getVoiceStatesForChannel } from "./voiceState";

const day = 86_400_000;
const resource = 1 << 7;
const key = "wailscord:voice-category-expanded";
const expanded = new Set(readJSON<string[]>(key, []));
export const useVoiceCategories = defineStore(() => ({ v: 0 }));

export const isVoiceCategoryCollapsed = (guildId: string) => !expanded.has(guildId);

export function setVoiceCategoryCollapsed(guildId: string, collapsed: boolean) {
  if (collapsed) expanded.delete(guildId);
  else expanded.add(guildId);
  writeJSON(key, [...expanded]);
  touch(useVoiceCategories);
}

export function recentsDismissedAt(guildId: string) {
  const value = setting("guilds", "guilds", guildId, "guildRecentsDismissedAt");
  return typeof value === "string" ? Date.parse(value) || 0 : 0;
}

export function newChannelIds(guildId: string): string[] {
  const joined = Date.parse(getMember(guildId, getCurrentUserId())?.joined_at ?? "");
  if (!Number.isFinite(joined)) return [];
  const after = Math.max(Date.now() - 7 * day, recentsDismissedAt(guildId), joined);
  const { states } = useReadStateStore.getState();
  return getGuildChannels(guildId)
    .filter((channel) => channel.type !== ChannelType.GUILD_CATEGORY && channel.type !== ChannelType.GUILD_SPACE && !isVoiceChannel(channel) &&
      timestampFromId(channel.id) > after && states.get(channel.id)?.ackMessageId == null && can(Permissions.VIEW_CHANNEL, channel) && !isChannelOrParentOptedIn(channel))
    .map(({ id }) => id).sort((a, b) => timestampFromId(b) - timestampFromId(a));
}

export function isNewChannel(channel: Channel) {
  return !!channel.guild_id && !!getGuild(channel.guild_id)?.features.includes("COMMUNITY") && newChannelIds(channel.guild_id).includes(channel.id);
}

function recentlyRead(channelId: string, dismissed: number) {
  const state = useReadStateStore.getState().states.get(channelId);
  if (!state?.lastMessageId || state.ackMessageId == null || hasUnread(channelId)) return false;
  return getAckTimestamp(state) > Math.max(Date.now() - 3 * day, dismissed);
}

function occupied(channel: Channel) {
  return getVoiceStatesForChannel(channel.id).length > 0;
}

function joinedThreads(channel: Channel) {
  return getActiveThreads(channel.guild_id ?? "", channel.id).filter(hasJoinedThread);
}

function important(channel: Channel, selected: string | null | undefined, fresh: string[]) {
  return channel.id === selected || getMentionCount(channel.id) > 0 || joinedThreads(channel).some(({ id }) => getMentionCount(id) > 0) ||
    fresh.length <= 2 && fresh.includes(channel.id);
}

export function suggestedChannels(guildId: string, selectedId?: string | null): Channel[] {
  if (!isOptInEnabled(guildId)) return [];
  const current = getChannel(selectedId);
  const selected = current && isThread(current) ? current.parent_id : selectedId;
  const dismissed = recentsDismissedAt(guildId);
  const fresh = newChannelIds(guildId);
  const guideShown = !!getGuild(guildId)?.features.includes("GUILD_SERVER_GUIDE");
  const shown: Channel[] = [];
  let first = 0;
  for (const channel of getGuildChannels(guildId).toSorted(sidebarOrder)) {
    if (channel.type === ChannelType.GUILD_CATEGORY || channel.type === ChannelType.GUILD_SPACE || channel.type === ChannelType.GUILD_DIRECTORY ||
      isChannelOrParentOptedIn(channel) || isPinned(channel) || guideShown && ((channel.flags ?? 0) & resource) !== 0 ||
      !can(Permissions.VIEW_CHANNEL, channel) || isVoiceChannel(channel) && (!isVoiceCategoryCollapsed(guildId) || occupied(channel))) continue;
    const required = important(channel, selected, fresh);
    const suggested = required || joinedThreads(channel).some(({ id }) => hasUnread(id) || recentlyRead(id, dismissed)) ||
      !isChannelMuted(guildId, channel.id) && !isCategoryMuted(guildId, channel.id) &&
      (fresh.slice(0, 2).includes(channel.id) || recentlyRead(channel.id, dismissed));
    if (suggested && (++first <= 5 || required)) shown.push(channel);
  }
  return shown;
}

export interface VoiceSection {
  collapsed: boolean;
  groups: { category?: Channel; channels: Channel[] }[];
}

export function voiceSection(guildId: string): VoiceSection | undefined {
  if (!isOptInEnabled(guildId)) return;
  const collapsed = isVoiceCategoryCollapsed(guildId);
  const groups = new Map<string, VoiceSection["groups"][number]>();
  let any = false;
  for (const channel of getGuildChannels(guildId).toSorted(sidebarOrder)) {
    if (!isVoiceChannel(channel) || isChannelOrParentOptedIn(channel) || isPinned(channel) ||
      !can(Permissions.VIEW_CHANNEL, channel) || collapsed && getMentionCount(channel.id) > 0 && !occupied(channel)) continue;
    any = true;
    if (collapsed && !occupied(channel)) continue;
    const category = getChannel(channel.parent_id);
    const id = category?.id ?? "";
    let group = groups.get(id);
    if (!group) groups.set(id, group = { category, channels: [] });
    group.channels.push(channel);
  }
  if (!any) return;
  return { collapsed, groups: [...groups.values()].sort((a, b) => (a.category?.position ?? -1) - (b.category?.position ?? -1)) };
}

export function listedInCategory(channel: Channel, selectedId: string | null | undefined) {
  return (!isOptInEnabled(channel.guild_id) || isPinned(channel) || isChannelOrParentOptedIn(channel)) && isChannelListed(channel, selectedId);
}
