import { ChannelType, type Channel, type Message, type ThreadMember, type ThreadMetadata, type User } from "@/discord/types";
import { isThread } from "@/stores/channel";
import { hasPermission, Permissions } from "@/utils/permissions";
import { createNonce } from "@/utils/snowflake";
import type { APIResponse } from "../types";
import { dispatch } from "./emitter";
import type { GuildFixture } from "./fixtures/guilds";
import { messageMember, Writer } from "./fixtures/kit";
import { ALL_USERS, ME } from "./fixtures/users";
import { buildThreadMemberListUpdate } from "./memberList";
import { channelPermissions } from "./permissions";
import { fail, noContent, notFound } from "./rest/core";
import type { MockState } from "./state";
import { appendMessage } from "./threadMessages";
import { iso } from "./util";

export function threadParticipants(s: MockState, thread: Channel): Set<string> {
  let participants = s.threadParticipants.get(thread.id);
  if (participants == null) {
    participants = new Set(thread.member_ids_preview ?? []);
    if (thread.owner_id != null) participants.add(thread.owner_id);
    if (thread.member != null) participants.add(thread.member.user_id ?? ME.id);
    s.threadParticipants.set(thread.id, participants);
  }
  return participants;
}

export interface ThreadAccess {
  thread: Channel;
  metadata: ThreadMetadata;
  guild: GuildFixture;
  parent: Channel;
  permissions: (channel: Channel, thread?: Channel, userId?: string) => bigint;
  owner: boolean;
  manager: boolean;
  canView: boolean;
  canSend: boolean;
  canInvite: boolean;
}

export function threadAccess(s: MockState, thread: Channel): ThreadAccess | undefined {
  if (!isThread(thread) || thread.type === ChannelType.MEDIA_THREAD || !thread.thread_metadata) return;
  const guild = s.guildOf.get(thread.id);
  const parent = s.channels.get(thread.parent_id ?? "");
  if (!guild || thread.guild_id !== guild.id || !parent || parent.guild_id !== guild.id || s.guildOf.get(parent.id) !== guild) return;
  const validParent = thread.type === ChannelType.ANNOUNCEMENT_THREAD ? parent.type === ChannelType.GUILD_ANNOUNCEMENT
    : thread.type === ChannelType.PRIVATE_THREAD ? parent.type === ChannelType.GUILD_TEXT
    : parent.type === ChannelType.GUILD_TEXT || parent.type === ChannelType.GUILD_FORUM || parent.type === ChannelType.GUILD_MEDIA;
  if (!validParent) return;
  const permissions = channelPermissions(s);
  const parentPermissions = permissions(parent);
  const currentPermissions = permissions(parent, thread);
  const owner = thread.type === ChannelType.PRIVATE_THREAD && thread.owner_id === ME.id;
  const manager = hasPermission(parentPermissions, Permissions.MANAGE_THREADS);
  const canView = ((thread.flags ?? 0) & (1 << 9)) === 0 && hasPermission(parentPermissions, Permissions.VIEW_CHANNEL) &&
    (hasPermission(currentPermissions, Permissions.VIEW_CHANNEL) || owner);
  const canSend = canView && (hasPermission(currentPermissions, Permissions.SEND_MESSAGES) ||
    (owner && hasPermission(parentPermissions, Permissions.SEND_MESSAGES_IN_THREADS) && (!thread.thread_metadata.locked || manager)));
  const canInvite = canSend && (thread.type !== ChannelType.PRIVATE_THREAD || owner || manager ||
    (thread.thread_metadata.invitable !== false && thread.member != null));
  return { thread, metadata: thread.thread_metadata, guild, parent, permissions, owner, manager, canView, canSend, canInvite };
}

function mutate(s: MockState, access: ThreadAccess, user: User, add: boolean): void {
  const { thread, guild } = access;
  const userId = user.id;
  const participants = threadParticipants(s, thread);
  const wasMember = participants.has(userId);
  if (wasMember === add && (userId !== ME.id || (thread.member != null) === add)) return;
  const count = thread.member_count ?? participants.size;
  const joined: ThreadMember = { id: thread.id, user_id: userId, join_timestamp: iso(Date.now()), flags: 1 };
  thread.member_count = Math.max(0, count + (wasMember === add ? 0 : add ? 1 : -1));
  if (add) {
    participants.add(userId);
    if (!thread.member_ids_preview?.includes(userId)) thread.member_ids_preview = [...(thread.member_ids_preview ?? []), userId];
    if (userId === ME.id) {
      thread.member = joined;
      dispatch("THREAD_CREATE", thread);
      dispatch("THREAD_MEMBER_UPDATE", { ...joined, guild_id: guild.id });
    }
  } else {
    participants.delete(userId);
    thread.member_ids_preview = thread.member_ids_preview?.filter((id) => id !== userId);
    if (userId === ME.id) delete thread.member;
  }
  const added = add ? buildThreadMemberListUpdate(guild, thread, [userId]).members.map(({ member, presence }) => ({ ...joined, member, presence })) : undefined;
  dispatch("THREAD_MEMBERS_UPDATE", {
    id: thread.id, guild_id: guild.id, member_count: thread.member_count, member_ids_preview: thread.member_ids_preview,
    ...(added ? { added_members: added } : { removed_member_ids: [userId] }),
  });
  dispatch("THREAD_UPDATE", thread);
  const parent = s.channels.get(thread.parent_id ?? "");
  if (userId !== ME.id && parent?.type !== ChannelType.GUILD_FORUM && parent?.type !== ChannelType.GUILD_MEDIA) {
    const message = new Writer(thread.id, guild).system(0, ME, add ? 1 : 2, "", {
      id: createNonce(), timestamp: iso(Date.now()), mentions: [{ ...user, member: messageMember(guild, userId) }],
    });
    appendMessage(s, message);
  }
}

export function changeThreadMembership(s: MockState, threadId: string, target: string, add: boolean): APIResponse {
  const thread = s.channels.get(threadId);
  const access = thread && threadAccess(s, thread);
  if (!thread || !access) return notFound("Channel");
  if (!access.canView) return fail(403, 50001, "Missing Access");
  if (access.metadata.archived) return fail(400, 50083, "Thread is archived");
  const self = target === "@me";
  const userId = self ? ME.id : target;
  if (!self && userId === ME.id) return fail(403, 50013, "Missing Permissions");
  if (!self && (add ? !access.canInvite : !access.owner && !access.manager)) return fail(403, 50013, "Missing Permissions");
  const user = ALL_USERS.find((user) => user.id === userId);
  if (!access.guild.members.some((member) => member.user_id === userId) || !user) return fail(404, 10007, "Unknown Member");
  if (add && !hasPermission(access.permissions(access.parent, undefined, userId), Permissions.VIEW_CHANNEL)) return fail(403, 50001, "Missing Access");
  mutate(s, access, user, add);
  return noContent();
}

export function acceptThreadMessage(s: MockState, access: ThreadAccess, message: Message, mentionedUserIds: Iterable<string>, delay: number): void {
  const { thread, metadata } = access;
  if (metadata.archived) {
    metadata.archived = false;
    metadata.archive_timestamp = iso(Date.now());
    dispatch("THREAD_UPDATE", thread);
  }
  mutate(s, access, ME, true);
  appendMessage(s, message, delay);
  inviteThreadMembers(s, access, mentionedUserIds);
}

export function inviteThreadMembers(s: MockState, access: ThreadAccess, mentionedUserIds: Iterable<string>): void {
  if (access.thread.type !== ChannelType.PRIVATE_THREAD || !access.canInvite) return;
  for (const id of mentionedUserIds) {
    const user = ALL_USERS.find((user) => user.id === id);
    if (id === ME.id || !user || !access.guild.members.some((member) => member.user_id === id) ||
      !hasPermission(access.permissions(access.parent, undefined, id), Permissions.VIEW_CHANNEL)) continue;
    mutate(s, access, user, true);
  }
}
