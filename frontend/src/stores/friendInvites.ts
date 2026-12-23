import { ChannelType, type Channel, type User } from "@/discord/types";
import { snowflake } from "@/utils/snowflake";
import type { Invite } from "./actions/guilds";
import { getChannel, getDMChannelId, isInterviewChannel, isListedConversation, isSystemDM, useChannelStore } from "./channel";
import { isBlockedOrIgnored, isFriend, useRelationshipStore } from "./relationship";
import { getCurrentUserId, getUser } from "./user";

function matchesDM(channel: Channel, id: string): boolean {
  const { recipients, recipient_ids: ids } = channel;
  return channel.type === ChannelType.DM && snowflake(channel.id) && channel.guild_id == null && channel.parent_id == null &&
    isListedConversation(channel) && !isInterviewChannel(channel) && !isSystemDM(channel) && !((channel.flags ?? 0) & (1 << 9)) &&
    (ids == null || Array.isArray(ids) && ids.length === 1 && ids[0] === id) &&
    (recipients == null || Array.isArray(recipients) && recipients.length === 1 && recipients[0]?.id === id && !recipients[0].bot);
}

export function friendInviter(invite: Invite): User | undefined {
  const { inviter, type, channel } = invite;
  if ((type != null && type !== 2) || invite.guild != null || invite.guild_id != null || invite.profile != null ||
      invite.target_type != null || invite.target_user != null || invite.target_application != null || invite.guild_scheduled_event != null ||
      (invite.roles != null && (!Array.isArray(invite.roles) || invite.roles.length)) || ((invite.flags ?? 0) & 9) ||
      !inviter || !snowflake(inviter.id) || inviter.bot || inviter.system || typeof inviter.username !== "string" ||
      !inviter.username.trim() || typeof inviter.discriminator !== "string" || !/^\d{1,4}$/.test(inviter.discriminator) ||
      (inviter.avatar != null && (typeof inviter.avatar !== "string" || !/^[\w-]+$/.test(inviter.avatar))) ||
      (channel != null && !matchesDM(channel, inviter.id))) return;
  return inviter;
}

export function canAddInviter(id: string) {
  const user = getUser(id);
  return !!getCurrentUserId() && id !== getCurrentUserId() && !user?.bot && !user?.system && !isBlockedOrIgnored(id) && !isFriend(id);
}

export function friendInviteDM(id: string, expected?: string) {
  if (id === getCurrentUserId() || !isFriend(id) || isBlockedOrIgnored(id)) return;
  const peer = getUser(id);
  if (peer?.bot || peer?.system) return;
  const channel = getChannel(getDMChannelId(id));
  if (channel && (!expected || expected === channel.id) && matchesDM(channel, id)) return channel.id;
}

export function useFriendInvite(invite?: Invite) {
  const inviter = invite && friendInviter(invite);
  const blocked = useRelationshipStore(() => !!inviter && isBlockedOrIgnored(inviter.id));
  const friend = useRelationshipStore(() => !!inviter && isFriend(inviter.id));
  const dm = useChannelStore(() => inviter && friend && !blocked ? friendInviteDM(inviter.id, invite?.channel?.id) : undefined);
  return { inviter, blocked, friend, dm };
}
