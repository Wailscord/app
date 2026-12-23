import { ChannelType, RelationshipType, type Channel, type User } from "@/discord/types";
import { DiscordService } from "@/platform/native";
import { channelPath, getRoute } from "@/router";
import { getChannel, getDMChannelId, isListedConversation, isPrivateChannel, isVoiceChannel, useChannelStore } from "@/stores/channel";
import { canInteractInThread, channelBarrier, useAccess } from "@/stores/channelAccess";
import { on } from "@/stores/dispatcher";
import { isJoinedGuild, isLurkingGuild } from "@/stores/guild";
import { onboardingRequired } from "@/stores/guildOnboarding";
import { guildVerification } from "@/stores/guildVerification";
import { getMember } from "@/stores/member";
import { getRolePreview } from "@/stores/rolePreview";
import { getStage } from "@/stores/stage";
import { can } from "@/stores/permission";
import { getRelationship, getRelationshipType, isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { getCurrentUserId, getUser, useUserStore } from "@/stores/user";
import { Permissions } from "@/utils/permissions";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { gameThreadVoice } from "./threadVoice";

const SNOWFLAKE = /^[1-9]\d{0,19}$/;

function callable(user: User) {
  const type = getRelationshipType(user.id);
  return !user.bot && !user.system && user.id !== getCurrentUserId() && !isBlockedOrIgnored(user.id)
    && type !== RelationshipType.INCOMING_REQUEST && type !== RelationshipType.OUTGOING_REQUEST;
}

export function voiceVerification(channel: Channel) {
  if (channel.type === ChannelType.GUILD_STAGE_VOICE && isLurkingGuild(channel.guild_id) && getStage(channel.id)?.privacy_level === 1) return;
  return guildVerification(channel.guild_id, "voice");
}

export function voiceEntryAllowed(guildId: string) {
  return !getRolePreview(guildId) && !onboardingRequired(guildId) && !getMember(guildId, getCurrentUserId())?.pending;
}

export function canJoinCall(channel: Channel, recipientId?: string) {
  const account = getCurrentUserId();
  if (!account || !SNOWFLAKE.test(channel.id)) return false;
  const guildId = channel.guild_id;
  if (channel.type === ChannelType.PUBLIC_THREAD) {
    const thread = getChannel(channel.id);
    if (!guildId || !SNOWFLAKE.test(guildId) || thread?.guild_id !== guildId || thread.parent_id !== channel.parent_id ||
        typeof thread.thread_metadata?.archived !== "boolean" || !isJoinedGuild(guildId)) return false;
    const parent = getChannel(thread.parent_id);
    const member = getMember(guildId, account);
    return !!parent && SNOWFLAKE.test(parent.id) && gameThreadVoice(thread, parent) && !!member && !member.pending &&
      !channelBarrier(parent, guildId) && !channelBarrier(thread, guildId) && can(Permissions.CONNECT, thread) && canInteractInThread(thread);
  }
  if (isVoiceChannel(channel)) {
    return !!guildId && SNOWFLAKE.test(guildId) && !channelBarrier(channel, guildId) && can(Permissions.CONNECT, channel);
  }
  if (!isListedConversation(channel) || guildId != null) return false;
  const ids = dmRecipientIds(channel);
  if (channel.type === ChannelType.DM && ids.size !== 1) return false;
  for (const id of ids) {
    if (recipientId != null && id !== recipientId) continue;
    const user = getUser(id);
    if (user && callable(user) && !getRelationship(id)?.is_spam_request) return true;
  }
  return false;
}

export function callURL(channelId: string): string | undefined {
  const channel = getChannel(channelId);
  if (!channel || !canJoinCall(channel)) return;
  return `https://discord.com${channelPath(channel.guild_id ?? null, channel.id)}`;
}

export function useCallURL(channel: Channel | undefined) {
  const select = () => channel && callURL(channel.id);
  useRelationshipStore(select);
  return useAccess(select);
}

export function useCanCallUser(user: User) {
  const select = () => {
    const current = getUser(user.id) ?? user;
    if (!getCurrentUserId() || !callable(current)) return false;
    const id = getDMChannelId(user.id);
    return id == null ? getRelationshipType(user.id) === RelationshipType.FRIEND : callURL(id) != null;
  };
  useRelationshipStore(select);
  useUserStore(select);
  return useChannelStore(select);
}

const subscriptions = new Map<string, Promise<void>>();
let disconnected = false;

on(["READY", "LOGOUT", "CONNECTION_CLOSED"], () => subscriptions.clear());
on("CONNECTION_CLOSED", () => { disconnected = true; });
on("READY", () => { disconnected = false; });
on<{ id: string }>("CHANNEL_DELETE", ({ id }) => { subscriptions.delete(id); });

export function watchPrivateCall(channelId: string) {
  if (disconnected || subscriptions.has(channelId)) return;
  const channel = getChannel(channelId);
  if (!channel || !isPrivateChannel(channel) || !callURL(channelId)) return;
  const request = DiscordService.gatewaySend(13, { channel_id: channelId });
  subscriptions.set(channelId, request);
  void request.catch((error: unknown) => {
    if (subscriptions.get(channelId) !== request) return;
    subscriptions.delete(channelId);
    console.error("[calls] Could not subscribe to call updates", error);
  });
}

export function resumeCallUpdates() {
  disconnected = false;
  const route = getRoute();
  if (route.name === "channel" && route.guildId == null && route.channelId) watchPrivateCall(route.channelId);
}
