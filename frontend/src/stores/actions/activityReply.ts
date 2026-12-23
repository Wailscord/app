import type { MemberActivityEntry } from "@/discord/memberActivity";
import { ChannelType, type Channel, type User } from "@/discord/types";
import { t } from "@/i18n";
import { hasPermission, Permissions } from "@/utils/permissions";
import { snowflake, timestampFromId } from "@/utils/snowflake";
import { typedBuiltin } from "@/views/composer/autocomplete/builtins";
import { outgoingContent } from "@/views/composer/content";
import { getChannel, getDMChannelId, isInterviewChannel, isListedConversation, isModeratorReportChannel, isSystemDM } from "../channel";
import { channelBarrier } from "../channelAccess";
import { codedLinkSession } from "../codedLinks";
import { emit, on } from "../dispatcher";
import { usablePackEmoji, useEmojiPacks } from "../emojiPacks";
import { getEmojis, getGuilds, isJoinedGuild, isUnavailable } from "../guild";
import { useLurkingStore } from "../lurking";
import { getMember } from "../member";
import { getMessages } from "../message";
import { can, computePermissions } from "../permission";
import { getRelationship, isBlockedOrIgnored } from "../relationship";
import { currentUserInRestrictedHours, useRestrictedHours } from "../restrictedHours";
import { getRolePreview } from "../rolePreview";
import { getSelectedChannelId, getSelectedGuildId } from "../selected";
import { canPostExpression } from "../stickerAccess";
import { getCurrentUser, getUser, useUserStore } from "../user";
import { DiscordAPIError, messageContent, requestInSession, sendActivityMessage } from "./messages";

export const activityReplyLimit = 200;

export interface ActivityReplyTarget {
  entry: MemberActivityEntry;
  channel: Channel;
  author: User;
  current(): boolean;
}

export function canReplyInChannel(channel: Channel) {
  const live = getChannel(channel.id);
  return !!live && live.guild_id === channel.guild_id && live.type === channel.type &&
    (live.type === ChannelType.GUILD_TEXT || live.type === ChannelType.GUILD_ANNOUNCEMENT) && canPostExpression(live);
}

function activeCard({ entry, author, channel, current }: ActivityReplyTarget) {
  const me = getCurrentUser(), user = getUser(author.id), relation = getRelationship(author.id);
  const source = getChannel(channel.id);
  const member = getMember(channel.guild_id, me?.id);
  return current() && me && !me.bot && !me.system && !!useUserStore.getState().authSession &&
    !useRestrictedHours.getState().active && !(me.restricted_schedule && currentUserInRestrictedHours()) &&
    user && snowflake(user.id) && user.id !== me.id && !user.bot && !user.system && !!user.username &&
    !/^deleted_user_[0-9a-f]{12}$/.test(user.username) && !isBlockedOrIgnored(user.id) && !relation?.is_spam_request &&
    entry.author_type === 1 && entry.author_id === user.id && (!entry.expires_at || Date.parse(entry.expires_at) > Date.now()) &&
    !!source && !!source.guild_id && source.guild_id === channel.guild_id && source.type === channel.type &&
    getSelectedGuildId() === source.guild_id && getSelectedChannelId() === source.id && isJoinedGuild(source.guild_id) &&
    member && !member.pending && !getRolePreview(source.guild_id) && !channelBarrier(source, source.guild_id);
}

const unavailableDMFlags = (1 << 8) | (1 << 9) | (1 << 17) | (1 << 22);

function personalDM(channel: Channel | undefined, userId: string): channel is Channel {
  if (!channel || !snowflake(channel.id) || channel.type !== ChannelType.DM || channel.guild_id != null || channel.parent_id != null ||
    channel.application_id != null || !isListedConversation(channel) || isSystemDM(channel) || isInterviewChannel(channel) ||
    isModeratorReportChannel(channel) || ((channel.flags ?? 0) & unavailableDMFlags)) return false;
  const { recipients, recipient_ids: ids, safety_warnings: warnings } = channel;
  if (ids != null && (!Array.isArray(ids) || ids.length !== 1 || ids[0] !== userId)) return false;
  if (recipients != null && (!Array.isArray(recipients) || recipients.length !== 1 || recipients[0]?.id !== userId ||
    recipients[0].bot || recipients[0].system)) return false;
  if (!ids && !recipients) return false;
  const now = Date.now();
  return warnings == null || (Array.isArray(warnings) && warnings.every((warning) =>
    (warning?.dismiss_timestamp != null && Date.parse(warning.dismiss_timestamp) <= now) ||
    (warning?.expiry != null && Date.parse(warning.expiry) <= now)));
}

export type EmojiAccess = "ready" | "nitro" | "unavailable";

function findEmoji(destination: Channel | undefined, id: string): { access: EmojiAccess; name?: string | null; animated?: boolean } {
  const me = getCurrentUser();
  if (!me || !snowflake(id)) return { access: "unavailable" };
  const packed = useEmojiPacks.getState().byEmoji.get(id)?.emojis.find((item) => item.id === id);
  if (packed) return { access: usablePackEmoji(id) ? "ready" : "unavailable", name: packed.name, animated: packed.animated };
  for (const guild of getGuilds()) {
    const item = getEmojis(guild.id).find((emoji) => emoji.id === id);
    if (!item) continue;
    const { name, animated } = item;
    const member = getMember(guild.id, me.id);
    const external = guild.id !== destination?.guild_id;
    const usable = !!member && !member.pending && !isUnavailable(guild.id) && item.available !== false &&
      (!item.roles?.length || item.roles.some((role) => member.roles.includes(role))) &&
      (!external || !destination?.guild_id || can(Permissions.USE_EXTERNAL_EMOJIS, destination));
    return { access: !usable ? "unavailable" : !(external || animated) || me.premium_type ? "ready" : "nitro", name, animated };
  }
  return { access: "unavailable" };
}

export const emojiAccess = (destination: Channel | undefined, id: string): EmojiAccess => findEmoji(destination, id).access;

export function replyEmojiAllowed(destination: Channel | undefined, id: string, name: string, animated: boolean) {
  if (!/^\w{1,32}$/.test(name)) return false;
  const found = findEmoji(destination, id);
  return found.access === "ready" && found.name === name && !!found.animated === animated;
}

function channelIssue(channel: Channel, authorId: string) {
  if (!canReplyInChannel(channel)) return t("RW4lJz");
  if (!getMember(channel.guild_id, authorId) || !hasPermission(computePermissions(channel, authorId), Permissions.VIEW_CHANNEL)) return t("BC5vfD");
  const rate = channel.rate_limit_per_user;
  if (!rate || can(Permissions.BYPASS_SLOWMODE, channel)) return;
  const me = getCurrentUser();
  const previous = getMessages(channel.id).findLast((message) => message.author.id === me?.id && message.state !== "SEND_FAILED");
  if (!previous) return;
  if (previous.state === "SENDING") return t("9UAXh4");
  const at = Date.parse(previous.timestamp) || timestampFromId(previous.id);
  const seconds = Math.ceil((at + rate * 1000 - Date.now()) / 1000);
  if (seconds > 0) return t("4rMiHy", { seconds });
}

let pending = new Map<string, Set<string>>();
on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => { pending = new Map(); });
on<{ id: string }>("CHANNEL_DELETE", ({ id }) => {
  for (const deleted of pending.values()) deleted.add(id);
});

export type ActivityReplyResult = { channelId: string } | { error: string };

export async function replyToActivity(target: ActivityReplyTarget, toChannel: boolean, text: string, nonce: string): Promise<ActivityReplyResult> {
  const { channel, author, entry } = target;
  const denied = { error: t("RW4lJz") };
  const failed = { error: t("LdlH2M") };
  const gateway = useLurkingStore.getState();
  const login = codedLinkSession();
  const deleted = new Set<string>();
  const current = () => !login.aborted && gateway.connected && !!gateway.sessionId &&
    gateway.sessionId === useLurkingStore.getState().sessionId && !deleted.has(channel.id) && !!activeCard(target);
  if (!current()) return denied;
  if (text.length > activityReplyLimit) return { error: t("ycEPx/", { maximum: activityReplyLimit }) };
  const value = text.trim();
  const plain = messageContent(value).content;
  if (!plain || /[\r\n]/.test(text)) return failed;
  if (typedBuiltin(plain)) return { error: t("exOQVY") };
  const content = outgoingContent(value, toChannel ? channel.guild_id ?? null : null, { channelId: toChannel ? channel.id : getDMChannelId(author.id) });
  function usable() {
    for (const [, animated, name, id] of content.matchAll(/<(a?):([\w+-]+):(\d+)>/g)) {
      if (!replyEmojiAllowed(toChannel ? channel : undefined, id, name, !!animated)) return false;
    }
    return true;
  }
  if (!usable()) return { error: t("a0FPOb") };
  const key = toChannel ? `channel:${channel.id}` : `dm:${author.id}`;
  const requests = pending;
  if (requests.has(key)) return { error: t("9UAXh4") };
  requests.set(key, deleted);
  try {
    let id = toChannel ? channel.id : getDMChannelId(author.id);
    if (!id) {
      const response = await requestInSession<Channel>("POST", "/users/@me/channels", { recipients: [author.id] }, undefined, undefined, login, () => {
        if (!current() || !usable() || getDMChannelId(author.id)) throw new DOMException("", "AbortError");
      });
      const dm = response.body;
      if (!current() || response.status !== 200 || !personalDM(dm, author.id) || deleted.has(dm.id)) return denied;
      id = dm.id;
      if (!getChannel(id)) {
        if (getDMChannelId(author.id)) return denied;
        emit("CHANNEL_CREATE", dm);
      }
      if (!usable()) return { error: t("a0FPOb") };
    }
    const destination = getChannel(id);
    if (!destination) return denied;
    if (toChannel) {
      const issue = channelIssue(destination, author.id);
      if (issue) return { error: issue };
    }
    const valid = () => current() && !deleted.has(destination.id) && (toChannel ? canReplyInChannel(channel) :
      getDMChannelId(author.id) === destination.id && personalDM(getChannel(destination.id), author.id));
    const message = await sendActivityMessage(id, content, nonce, {
      entry, sessionId: gateway.sessionId, sourceChannelId: channel.id, current: valid,
    });
    return message && valid() ? { channelId: id } : failed;
  } catch (error) {
    if (error instanceof DiscordAPIError) {
      if (error.status === 429) return { error: t("Whhv4w") };
      if (error.status === 403) return denied;
    }
    return failed;
  } finally {
    requests.delete(key);
  }
}
