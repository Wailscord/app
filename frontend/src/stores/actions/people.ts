import { useEffect } from "react";
import { ChannelType, type Channel, type Member, type User } from "@/discord/types";
import { applyHooks } from "@/extensions/hooks";
import { t } from "@/i18n";
import { snowflake } from "@/utils/snowflake";
import { getChannel } from "../channel";
import { getCurrentUserId, upsertUser, useUser, useUserStore } from "../user";
import { emit } from "../dispatcher";
import { BYPASSES_VERIFICATION } from "../guildVerification";
import { api, DiscordAPIError, requestInSession, sendMessage } from "./messages";
import { openPrivateChannel } from "./misc";

const ctx = (location?: string) => (location != null ? { context: { location } } : undefined);

function hasRecipient(channel: Channel, userId: string): boolean {
  return channel.recipient_ids?.includes(userId) === true || channel.recipients?.some((u) => u.id === userId) === true;
}

export function canManageGroupDMRecipient(channel: Channel, userId: string): boolean {
  const me = getCurrentUserId();
  return channel.type === ChannelType.GROUP_DM && me != null && channel.owner_id === me && userId !== me && hasRecipient(channel, userId);
}

export async function removeGroupDMRecipient(channelId: string, user: User): Promise<void> {
  const channel = getChannel(channelId);
  if (channel == null || !canManageGroupDMRecipient(channel, user.id)) throw new Error(t("RW4lJz"));
  await api("DELETE", `/channels/${channelId}/recipients/${user.id}`);
  const current = getChannel(channelId);
  if (current?.type === ChannelType.GROUP_DM && hasRecipient(current, user.id)) {
    emit("CHANNEL_RECIPIENT_REMOVE", { channel_id: channelId, user });
  }
}

export async function updateGroupDM(channelId: string, patch: Partial<Pick<Channel, "name" | "icon" | "owner_id">>): Promise<void> {
  const channel = getChannel(channelId);
  if (channel?.type !== ChannelType.GROUP_DM || (patch.owner_id !== undefined && !canManageGroupDMRecipient(channel, patch.owner_id))) {
    throw new Error(t("RW4lJz"));
  }
  const saved = await api<Channel>("PATCH", `/channels/${channelId}`, patch);
  const current = getChannel(channelId);
  if (current?.type !== ChannelType.GROUP_DM) return;
  const update: Partial<Channel> = { id: channelId };
  for (const key of Object.keys(patch)) {
    if (current[key] === channel[key] && current[key] !== saved[key]) update[key] = saved[key];
  }
  if (Object.keys(update).length > 1) emit("CHANNEL_UPDATE", update);
}

export function useFetchedUser(id: string | undefined): User | undefined {
  const user = useUser(id);
  const missing = !user && snowflake(id);
  useEffect(() => {
    if (!missing) return;
    const owner = useUserStore.getState().authSession;
    api<User>("GET", `/users/${id}`).then((found) => {
      if (found.id === id && useUserStore.getState().authSession === owner) upsertUser(found);
    }, () => {});
  }, [id, missing]);
  return user;
}

export function fetchMutualFriends(userId: string): Promise<User[]> {
  return api<User[]>("GET", `/users/${userId}/relationships`);
}

export async function fetchUserNote(userId: string): Promise<string> {
  try {
    const body = await api<{ user_id?: string; note_user_id: string; note?: string | null }>("GET", `/users/@me/notes/${userId}`);
    if (body.note_user_id !== userId || (body.user_id != null && body.user_id !== getCurrentUserId())) {
      throw new Error("Discord returned a different user’s note.");
    }
    return body.note ?? "";
  } catch (err) {
    if (err instanceof DiscordAPIError && err.status === 404) return "";
    throw err;
  }
}

export function updateUserNote(userId: string, note: string): Promise<void> {
  return api<void>("PUT", `/users/@me/notes/${userId}`, { note });
}

export async function ignoreUser(userId: string, location?: string, assertCurrent?: () => void): Promise<void> {
  await requestInSession("PUT", `/users/@me/relationships/${userId}/ignore`, undefined, undefined, ctx(location), undefined, assertCurrent);
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId, timestamp: Date.now() });
}

export async function unignoreUser(userId: string, location?: string, assertCurrent?: () => void): Promise<void> {
  await requestInSession("DELETE", `/users/@me/relationships/${userId}/ignore`, undefined, undefined, ctx(location), undefined, assertCurrent);
  emit("RELATIONSHIP_UNIGNORE_USER_SUCCESS", { userId });
}

export const kickMember = (guildId: string, userId: string, reason?: string, report?: string) =>
  api("DELETE", `/guilds/${guildId}/members/${userId}`, undefined, { ...(reason != null && { reason: [reason] }), ...(report && { moderator_report_id: [report] }) });

export const banMember = (guildId: string, userId: string, deleteMessageSeconds: number, reason?: string, report?: string) =>
  api("PUT", `/guilds/${guildId}/bans/${userId}`, { delete_message_seconds: deleteMessageSeconds, moderator_report_id: report }, undefined,
    reason ? { auditLogReason: reason } : undefined);

export const timeoutMember = (guildId: string, userId: string, until: string | null, reason?: string, report?: string) =>
  api<Member>("PATCH", `/guilds/${guildId}/members/${userId}`, { communication_disabled_until: until, moderator_report_id: report }, undefined,
    reason ? { auditLogReason: reason } : undefined);

export function setMemberVerified(member: Member, guildId: string, userId: string, verified: boolean) {
  const flags = member.flags ?? 0;
  return api<Member>("PATCH", `/guilds/${guildId}/members/${userId}`, { flags: verified ? flags | BYPASSES_VERIFICATION : flags & ~BYPASSES_VERIFICATION });
}

export async function inviteUserToGuild(userId: string, channelId: string, vanityCode?: string | null): Promise<void> {
  let code = vanityCode ?? null;
  if (code == null) {
    const invite = await api<{ code: string }>("POST", `/channels/${channelId}/invites`, { max_uses: 1, unique: true }, undefined, ctx("User Invite Context Menu"));
    code = invite.code;
  }
  const dmId = await openPrivateChannel(userId, false);
  await sendMessage(dmId, `https://discord.gg/${code}`);
}

export async function sendDirectMessage(userId: string, content: string, location: string): Promise<Channel["id"]> {
  const id = await openPrivateChannel(userId, true, location);
  await sendMessage(id, applyHooks("message.content", content, { channelId: id }));
  return id;
}
