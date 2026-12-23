import { useEffect } from "react";
import { ChannelType, type Channel, type Guild, type Message, type Role } from "@/discord/types";
import { discordAppHosts } from "@/discord/inviteLinks";
import { threadLinkPath } from "@/markdown/contentURL";
import { discordMediaURL, safeURL } from "@/utils/externalURL";
import { hasPermission, parsePermissions, Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { api } from "./actions/messages";
import { getChannel, getForumParent } from "./channel";
import { ageGate, canReadHistory, canViewGuildContent, hasSpoilerAgreement, spoilerSource, useAccess } from "./channelAccess";
import { queueCodedLink, visibleLinkLookups } from "./codedLinks";
import { defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { getGuild, getRoles, isJoinedGuild, isUnavailable } from "./guild";
import { getMember } from "./member";
import { can } from "./permission";
import { isBlockedOrIgnored, useRelationshipStore } from "./relationship";
import { getCurrentUserId } from "./user";

export function mediaPostTarget(raw: string) {
  const match = /^https:\/\/([^/?#]+)(\/[^?#]*)/i.exec(raw);
  if (!match || raw.includes("\\")) return;
  const url = safeURL(raw);
  if (url && Object.hasOwn(discordAppHosts, url.host) && match[1].toLowerCase() === url.host && match[2] === url.pathname) {
    const target = threadLinkPath(url.pathname);
    if (target?.messageId != null) return target;
  }
}

type Target = NonNullable<ReturnType<typeof mediaPostTarget>>;
type Access = "view" | "subscribe" | "preview";
interface Preview {
  guildName?: string;
  authorId?: string;
  title?: string;
  description?: string;
  hasMedia: boolean;
  thumbnail?: string;
  flags: number;
  thumbnailFlags: number;
}

export function isSubscriptionChannel(guild: Guild, channel: Channel, assigned: string[]) {
  if (!guild.features.includes("ROLE_SUBSCRIPTIONS_ENABLED") ||
    !guild.features.some((f) => f === "CREATOR_MONETIZABLE" || f === "CREATOR_MONETIZABLE_PROVISIONAL")) return false;
  const roles = getRoles(guild.id);
  const eligible = (role?: Role) => role?.tags?.subscription_listing_id != null &&
    (role.tags.available_for_purchase !== undefined || assigned.includes(role.id));
  const view = (mask?: string) => hasPermission(parsePermissions(mask), Permissions.VIEW_CHANNEL);
  let denied = false;
  for (const overwrite of channel.permission_overwrites ?? []) {
    if (overwrite.type !== 0) continue;
    if (overwrite.id === guild.id) denied = view(overwrite.deny);
    if (view(overwrite.allow) && !view(overwrite.deny) && eligible(roles.get(overwrite.id))) return true;
  }
  if (!denied && !view(roles.get(guild.id)?.permissions)) {
    for (const role of roles.values()) if (eligible(role) && view(role.permissions)) return true;
  }
  return false;
}

const usePrompts = defineStore(() => ({ v: 0, posts: new Map<string, boolean>() }));
on(["READY", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => {
  usePrompts.getState().posts.clear();
  touch(usePrompts);
});
on<Message & { isPushNotification?: boolean; optimistic?: boolean }>("MESSAGE_CREATE", (message) => {
  const account = getCurrentUserId();
  if (!account || message.isPushNotification || message.optimistic || message.id !== message.channel_id ||
    message.author?.id !== account || usePrompts.getState().posts.has(message.id)) return;
  const post = getChannel(message.id);
  if (!post?.guild_id || (message.guild_id != null && message.guild_id !== post.guild_id) ||
    (post.owner_id && post.owner_id !== account) || !canReadHistory(post)) return;
  const parent = getForumParent(post), guild = getGuild(post.guild_id);
  if (parent?.type !== ChannelType.GUILD_MEDIA || !guild || !isSubscriptionChannel(guild, parent, getMember(guild.id, account)?.roles ?? [])) return;
  usePrompts.getState().posts.set(post.id, true);
  touch(usePrompts);
});
export function useMediaPostPrompt(id: string) {
  return usePrompts(() => usePrompts.getState().posts.get(id) === true);
}
export function dismissMediaPostPrompt(id: string) {
  if (usePrompts.getState().posts.get(id)) {
    usePrompts.getState().posts.set(id, false);
    touch(usePrompts);
  }
}

function concealed(channel: Channel) {
  const spoiler = spoilerSource(channel);
  return ageGate(channel) || (spoiler && !hasSpoilerAgreement(spoiler));
}

export function mediaPostAccess({ guildId, channelId, threadId }: Target, crosspost: boolean): Access | undefined {
  const account = getCurrentUserId();
  if (!account || isUnavailable(guildId)) return;
  const guild = getGuild(guildId), parent = getChannel(channelId), thread = getChannel(threadId);
  if (!guild) return !crosspost && !parent && !thread ? "preview" : undefined;
  const member = getMember(guildId, account);
  if (!canViewGuildContent(guildId) || member?.pending) return;
  if (!parent) return !crosspost && !thread && !isJoinedGuild(guildId) ? "preview" : undefined;
  if (parent.guild_id !== guildId || parent.type !== ChannelType.GUILD_MEDIA || concealed(parent)) return;
  if (thread && (thread.guild_id !== guildId || thread.parent_id !== channelId ||
    (thread.type !== ChannelType.MEDIA_THREAD && thread.type !== ChannelType.PUBLIC_THREAD) || concealed(thread))) return;
  if (!isJoinedGuild(guildId)) return !crosspost ? "preview" : undefined;
  if (!member || !isSubscriptionChannel(guild, parent, member.roles)) return;
  if (!can(Permissions.VIEW_CHANNEL, parent)) return "subscribe";
  if (canReadHistory(parent) && (!thread || canReadHistory(thread))) return "view";
}

interface Projection {
  guild_id: string; parent_channel_id: string; channel_id: string; message_id: string;
  title?: string; description?: string; author_id?: string; guild_name?: string; has_media_attachment?: boolean;
  flags?: number; thumbnail?: { proxy_url?: string; url?: string; flags?: number };
}
function projection(data: Projection | undefined, target: Target, access: Access): Preview | undefined {
  if (!data || data.guild_id !== target.guildId || data.parent_channel_id !== target.channelId ||
    data.channel_id !== target.threadId || data.message_id !== target.messageId ||
    (data.author_id != null && !snowflake(data.author_id)) ||
    (data.flags != null && !Number.isSafeInteger(data.flags)) ||
    (data.thumbnail?.flags != null && !Number.isSafeInteger(data.thumbnail.flags))) return;
  const text = (value: unknown) => typeof value === "string" && value ? value : undefined;
  return { authorId: data.author_id, title: text(data.title), description: text(data.description), guildName: text(data.guild_name),
    hasMedia: data.has_media_attachment === true, flags: data.flags ?? 0, thumbnailFlags: data.thumbnail?.flags ?? 0,
    thumbnail: access === "view" ? discordMediaURL(data.thumbnail?.proxy_url ?? data.thumbnail?.url) : undefined };
}

const lookups = visibleLinkLookups();
export const useMediaPostStore = defineStore(() => ({ v: 0, entries: new Map<string, Preview | null>() }));
on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => {
  useMediaPostStore.getState().entries.clear();
  touch(useMediaPostStore);
});
function cacheKey(target: Target, access: Access) {
  return `${target.guildId}:${target.channelId}:${target.threadId}:${target.messageId}:${access}`;
}

export function watchMediaPost(target: Target, crosspost: boolean, source: () => boolean) {
  const access = mediaPostAccess(target, crosspost);
  if (!access || !source()) return;
  const key = cacheKey(target, access);
  const { entries } = useMediaPostStore.getState();
  if (entries.has(key)) return;
  return lookups.watch(key, () => source() && mediaPostAccess(target, crosspost) === access, async (signal, current) => {
    const response = await queueCodedLink(signal, () => current() ? api<{ media?: Projection }>(
      "GET", `/channels/${target.threadId}/media-post-preview`, undefined, undefined, undefined, signal) : Promise.resolve(undefined)).catch(() => undefined);
    if (!current()) return;
    entries.set(key, projection(response?.media, target, access) ?? null);
    touch(useMediaPostStore);
  });
}

export function useMediaPost(target: Target, crosspost: boolean, source: () => boolean) {
  const access = useAccess(() => mediaPostAccess(target, crosspost));
  const post = useMediaPostStore((s) => access && s.entries.get(cacheKey(target, access)));
  const hidden = useRelationshipStore(() => post?.authorId && isBlockedOrIgnored(post.authorId));
  useEffect(() => {
    if (access && post === undefined) return watchMediaPost(target, crosspost, source);
  }, [access, post, source, target, crosspost]);
  if (access && post && !hidden) return { post, access };
}
