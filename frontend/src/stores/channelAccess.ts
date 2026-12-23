import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { Permissions, restrictedLevel } from "@/utils/permissions";
import { TIER_PREVIEW, getActiveThreads, getChannel, hasJoinedThread, HIDE_MEDIA_DOWNLOAD_OPTIONS, isActiveThread, isAgeRestrictedChannel, isArchivedThread, isPrivateChannel, isSpoilerChannel, isThread, useChannelStore } from "./channel";
import { useDataRestrictions } from "./dataRestrictions";
import { defineStore, readJSON, touch, writeJSON } from "./core";
import { emit, on } from "./dispatcher";
import { getGuild, isLurkingGuild, isUnavailable, useGuildStore } from "./guild";
import { useMemberStore } from "./member";
import { can } from "./permission";
import { getRolePreview, useRolePreviewStore } from "./rolePreview";
import { getMentionCount } from "./readState";
import { restrictedRequest } from "./requests";
import { isCategoryMuted, isChannelMuted, isChannelOrParentOptedIn, isGuildCollapsed, isOptInEnabled, isPinned } from "./userGuildSettings";
import { getCurrentUser, useUserStore } from "./user";
import type { ReadyPayload } from "./normalize";

export const useAgreements = defineStore(() => ({ v: 0, account: "", guilds: new Set<string>(), spoilers: new Set<string>() }));
export const subscribeAgreements = useAgreements.subscribe;
const ageKey = (account: string) => `wailscord-age-agreements:${account}`;
const spoilerKey = (account: string) => `wailscord-spoiler-agreements:${account}`;

function readIds(key: string) {
  const stored = readJSON<unknown>(key, []);
  return new Set<string>(Array.isArray(stored) ? stored : []);
}

on<ReadyPayload>("READY", ({ user }) => {
  useAgreements.setState({ account: user.id, guilds: readIds(ageKey(user.id)), spoilers: readIds(spoilerKey(user.id)) });
});

export function agreeToRestrictedContent(guildId: string) {
  const me = getCurrentUser();
  const { guilds, account } = useAgreements.getState();
  if (me?.nsfw_allowed !== true || account !== me.id || !getGuild(guildId) || isUnavailable(guildId)) return;
  guilds.add(guildId);
  writeJSON(ageKey(account), [...guilds]);
  touch(useAgreements);
}

export function hasSpoilerAgreement(channel: Channel) {
  const { account, spoilers } = useAgreements.getState();
  return isSpoilerChannel(channel) && account === getCurrentUser()?.id && spoilers.has(channel.id);
}

export function setSpoilerAgreement(channelId: string, agreed: boolean) {
  const { account, spoilers } = useAgreements.getState();
  const channel = getChannel(channelId);
  if (!channel?.guild_id || !isSpoilerChannel(channel) || account !== getCurrentUser()?.id) return;
  if (agreed) {
    if (channelBarrier(channel, channel.guild_id) !== "spoiler") return;
    spoilers.add(channelId);
  } else if (!spoilers.delete(channelId)) return;
  writeJSON(spoilerKey(account), [...spoilers]);
  touch(useAgreements);
  if (!agreed) emit("CHANNEL_SPOILER_AGREE_CLEAR", { channelId });
}

export function spoilerSource(channel: Channel) {
  if (isSpoilerChannel(channel)) return channel;
  const parent = getChannel(channel.parent_id);
  if (parent && parent.guild_id === channel.guild_id && isSpoilerChannel(parent)) return parent;
}

function restrictedGuild(guild: Guild) {
  return restrictedLevel(guild.nsfw_level) || restrictedLevel(guild.owner_configured_content_level);
}

export function canEditChannel(channel: Channel | undefined): boolean {
  const current = getChannel(channel?.id);
  if (!current?.guild_id) return false;
  const guild = getGuild(current.guild_id);
  if (!guild || isLurkingGuild(guild.id) || guild.geo_restricted || isUnavailable(guild.id) || !can(Permissions.VIEW_CHANNEL, current)) return false;
  if (!isThread(current)) return can(Permissions.MANAGE_CHANNELS, current);
  const parent = getChannel(current.parent_id);
  return parent?.guild_id === guild.id && (can(Permissions.MANAGE_THREADS, parent) ||
    (!current.thread_metadata?.locked && current.owner_id != null && current.owner_id === getCurrentUser()?.id));
}

export function channelVisibilityLocked(channel: Channel) {
  const guild = getGuild(channel.guild_id);
  return channel.linked_lobby != null || (guild != null && restrictedGuild(guild)) ||
    (getCurrentUser()?.nsfw_allowed === false && channel.nsfw === true);
}

export function restrictedSpace(channel: Channel) {
  const guild = getGuild(channel.guild_id);
  if (guild && restrictedGuild(guild)) return "guild";
  if (isAgeRestrictedChannel(channel)) return "channel";
}

function hasAgreement(guildId: string) {
  const me = getCurrentUser();
  const { guilds, account } = useAgreements.getState();
  if ((useDataRestrictions.getState().ageGates & 1) !== 0 && me?.age_verification_status !== 3 && me?.age_verification_status !== 4) return false;
  return me?.nsfw_allowed === true && account === me.id && guilds.has(guildId);
}

export function canViewGuildContent(guildId: string): boolean {
  const guild = getGuild(guildId);
  if (!guild || guild.geo_restricted || isUnavailable(guildId)) return false;
  return !restrictedGuild(guild) || hasAgreement(guildId);
}

export function ageGate(channel: Channel) {
  const space = restrictedSpace(channel);
  if (space && channel.guild_id && !hasAgreement(channel.guild_id)) return space;
}

export function isChannelListed(channel: Channel, selectedId?: string | null): boolean {
  const guildId = channel.guild_id;
  if (!guildId || !can(Permissions.VIEW_CHANNEL, channel)) return false;
  const preview = getRolePreview(guildId)?.newcomer;
  if (preview?.channelIds.size) return channel.id === selectedId || preview.channelIds.has(channel.id) ||
    !!channel.parent_id && preview.channelIds.has(channel.parent_id);
  if (channel.id === selectedId || isPinned(channel) || getMentionCount(channel.id) > 0) return true;
  const hidden = (isOptInEnabled(guildId) && !isChannelOrParentOptedIn(channel)) ||
    (isGuildCollapsed(guildId) && (isChannelMuted(guildId, channel.id) || isCategoryMuted(guildId, channel.id)));
  return !hidden || getActiveThreads(guildId, channel.id).some((t) => getMentionCount(t.id) > 0 && isThreadListed(t));
}

export function isThreadListed(thread: Channel, selectedId?: string | null): boolean {
  if (!thread.guild_id || !can(Permissions.VIEW_CHANNEL, thread)) return false;
  if (thread.id === selectedId) return true;
  if (!hasJoinedThread(thread)) return false;
  const parent = getChannel(thread.parent_id);
  if (getMentionCount(thread.id) > 0 || (parent && isPinned(parent))) return true;
  if (isOptInEnabled(thread.guild_id) && !isChannelOrParentOptedIn(thread)) return false;
  return !isGuildCollapsed(thread.guild_id) || (!isChannelMuted(thread.guild_id, thread.id) && !isCategoryMuted(thread.guild_id, thread.id));
}

export type ChannelBarrier = "denied" | "channel" | "guild" | "spoiler" | "preview";

export function channelBarrier(channel: Channel | undefined, guildId: string | null): ChannelBarrier | undefined {
  if (!guildId) {
    const current = getChannel(channel?.id);
    return current && isPrivateChannel(current) ? undefined : "denied";
  }
  const guild = getGuild(guildId);
  if (!guild || guild.geo_restricted || isUnavailable(guildId)) return "denied";
  if (!channel) return;
  const current = getChannel(channel.id);
  if (!current || current.guild_id !== guildId || current.type === ChannelType.GUILD_CATEGORY || isPrivateChannel(current)) return "denied";
  if (isThread(current) && getChannel(current.parent_id)?.guild_id !== guildId) return "denied";
  if ((current.flags ?? 0) & TIER_PREVIEW) return "preview";
  if (!can(Permissions.VIEW_CHANNEL, current)) return "denied";
  const restricted = ageGate(current);
  if (restricted) return restricted;
  const source = spoilerSource(current);
  if (source && !hasSpoilerAgreement(source)) return "spoiler";
}

export function useAccess<T>(select: () => T): T {
  useAgreements(select);
  useRolePreviewStore(select);
  useChannelStore(select);
  useGuildStore(select);
  useMemberStore(select);
  return useUserStore(select);
}

export function useChannelBarrier(channel: Channel | undefined, guildId: string | null) {
  return useAccess(() => channelBarrier(channel, guildId));
}

export function historyBarrier(channel: Channel, guildId = channel.guild_id ?? null): ChannelBarrier | undefined {
  const current = getChannel(channel.id);
  if (!current) return "denied";
  const barrier = channelBarrier(current, guildId);
  if (barrier === "denied" || isPrivateChannel(current)) return barrier;
  return can(Permissions.READ_MESSAGE_HISTORY, isThread(current) ? getChannel(current.parent_id) : current) ? barrier : "denied";
}

export function listedThread(id: string, parentId: string) {
  const thread = getChannel(id);
  if (!thread || !isThread(thread) || thread.parent_id !== parentId) return;
  const barrier = historyBarrier(thread);
  if (!barrier || barrier === "spoiler") return thread;
}

export function listedPost(id: string, parentId: string) {
  const post = getChannel(id);
  if (!post || !isThread(post) || post.parent_id !== parentId) return;
  if (isArchivedThread(post) && !can(Permissions.READ_MESSAGE_HISTORY, getChannel(parentId))) return;
  const barrier = channelBarrier(post, post.guild_id ?? null);
  if (!barrier || barrier === "spoiler") return post;
}

export function canReadHistory(channel: Channel | undefined): boolean {
  return channel != null && !historyBarrier(channel);
}

export function canRemoveThreadMember(channelId: string, userId: string): boolean {
  const thread = getChannel(channelId);
  const me = getCurrentUser();
  if (!me || me.id === userId || !thread?.guild_id || !isThread(thread) ||
    thread.type === ChannelType.MEDIA_THREAD || channelBarrier(thread, thread.guild_id)) return false;
  return (thread.type === ChannelType.PRIVATE_THREAD && thread.owner_id === me.id) ||
    can(Permissions.MANAGE_THREADS, thread);
}

export function canInteractInThread(channel: Channel): boolean {
  return !isArchivedThread(channel) || (!channel.thread_metadata?.locked && channel.type !== ChannelType.MEDIA_THREAD &&
    can(Permissions.SEND_MESSAGES_IN_THREADS | Permissions.SEND_MESSAGES, channel) &&
    can(Permissions.SEND_MESSAGES, getChannel(channel.parent_id)));
}

export function threadClosed(channel: Channel): boolean {
  return channel.type === ChannelType.MEDIA_THREAD ||
    isArchivedThread(channel) && !!channel.thread_metadata?.locked && !can(Permissions.MANAGE_THREADS, channel);
}

export function canUseThreadActions(channel: Channel) {
  return !isThread(channel) || isActiveThread(channel) || (isArchivedThread(channel) && !channel.thread_metadata?.locked &&
    can(Permissions.SEND_MESSAGES_IN_THREADS, channel) && can(Permissions.SEND_MESSAGES_IN_THREADS, getChannel(channel.parent_id)));
}


export function canDownloadMedia(channelId: string): boolean {
  const channel = getChannel(channelId);
  if (!channel || !canReadHistory(channel) || restrictedRequest(channel)) return false;
  const parent = isThread(channel) ? getChannel(channel.parent_id) : undefined;
  return (((channel.flags ?? 0) | (parent?.flags ?? 0)) & HIDE_MEDIA_DOWNLOAD_OPTIONS) === 0;
}

export function useCanReadHistory(channel: Channel | undefined): boolean {
  return useAccess(() => canReadHistory(channel));
}
