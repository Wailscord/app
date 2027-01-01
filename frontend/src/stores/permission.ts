import { ChannelType, type Channel, type Guild, type PermissionOverwrite } from "@/discord/types";
import {
  ALL,
  ELEVATED,
  LURKER_MASK,
  NONE,
  Permissions,
  QUARANTINED_MASK,
  TIMED_OUT_MASK,
  hasPermission,
  parsePermissions,
} from "@/utils/permissions";
import { createMemo } from "./core";
import { getChannel, getGuildChannels, hasJoinedThread, isThread, useChannelStore } from "./channel";
import { getEveryoneRole, getGuild, getRoles, getSortedRoles, isGuestGuild, isJoinedGuild, useGuildStore } from "./guild";
import { getMember, useMemberStore } from "./member";
import { getRolePreview, useRolePreviewStore } from "./rolePreview";
import { getCurrentUser, getCurrentUserId, useUserStore } from "./user";

export const QUARANTINED_BIO_FLAG = 1 << 8;
export const SERVER_TAG_FLAG = 1 << 10;
export const QUARANTINE_FLAGS = (1 << 7) | QUARANTINED_BIO_FLAG | SERVER_TAG_FLAG;
const SCHEDULED_FOR_DELETION = 1 << 9;
const GUEST_MASK = [
  "VIEW_CHANNEL", "SEND_MESSAGES", "CONNECT", "SPEAK", "STREAM", "USE_EMBEDDED_ACTIVITIES", "USE_EXTERNAL_APPS",
  "USE_EXTERNAL_EMOJIS", "USE_EXTERNAL_SOUNDS", "USE_EXTERNAL_STICKERS", "USE_SOUNDBOARD", "USE_VAD",
  "SEND_MESSAGES_IN_THREADS", "EMBED_LINKS", "ATTACH_FILES", "ADD_REACTIONS",
].reduce((a, n) => a | Permissions[n as keyof typeof Permissions], 0n);

export interface PermissionInputs {
  guild: Guild;
  member: { roles: readonly string[]; flags?: number; communication_disabled_until?: string | null; pending?: boolean } | undefined;
  userId: string;
  roles: ReadonlyMap<string, { permissions: string }>;
  overwrites: readonly PermissionOverwrite[];
  currentUserId: string | null;
  currentUserMfa: boolean;
  currentUserIsGuest: boolean;
  lurking?: boolean;
}

function applyOverwrites(base: bigint, i: PermissionInputs): bigint {
  const byId = new Map(i.overwrites.map((o) => [o.id, o]));
  let p = base;
  const everyone = byId.get(i.guild.id);
  if (everyone != null) {
    p &= ~parsePermissions(everyone.deny);
    if (i.roles.has(i.guild.id)) p |= parsePermissions(everyone.allow);
  }
  const own = byId.get(i.userId);
  if (i.member == null) return own ? p & ~parsePermissions(own.deny) : p;
  let allow = NONE;
  let deny = NONE;
  for (const roleId of i.member.roles) {
    const o = byId.get(roleId);
    if (o != null) {
      if (i.roles.has(roleId)) allow |= parsePermissions(o.allow);
      deny |= parsePermissions(o.deny);
    }
  }
  p = (p & ~deny) | allow;
  if (own != null) p = (p & ~parsePermissions(own.deny)) | parsePermissions(own.allow);
  if (!hasPermission(p, Permissions.ADMINISTRATOR)) {
    if (((i.member.flags ?? 0) & QUARANTINE_FLAGS) !== 0) p &= QUARANTINED_MASK;
    const until = i.member.communication_disabled_until;
    if (until != null && new Date(until) > new Date()) p &= TIMED_OUT_MASK;
  }
  return p;
}

export function computeFromInputs(i: PermissionInputs, preview = false): bigint {
  let p: bigint;
  if (!preview && i.guild.owner_id === i.userId) {
    p = ALL;
  } else {
    const everyone = i.roles.get(i.guild.id);
    p = everyone != null ? parsePermissions(everyone.permissions) : NONE;
    for (const id of i.member?.roles ?? []) {
      const r = i.roles.get(id);
      if (r != null) p |= parsePermissions(r.permissions);
    }
    p = hasPermission(p, Permissions.ADMINISTRATOR) ? ALL : applyOverwrites(p, i);
    if (i.lurking === true || i.member?.pending === true) p &= LURKER_MASK;
    if (i.currentUserIsGuest) p &= GUEST_MASK;
  }
  if ((i.guild.mfa_level ?? 0) === 1 && i.userId === i.currentUserId && !i.currentUserMfa) p &= ~ELEVATED;
  return p;
}

export function threadPermissions(thread: Channel, parent: bigint, joined: boolean, guest: boolean): bigint {
  if (thread.type === ChannelType.MEDIA_THREAD) {
    return hasPermission(parent, Permissions.VIEW_CHANNEL) ? Permissions.READ_MESSAGE_HISTORY | Permissions.VIEW_CHANNEL : NONE;
  }
  if (thread.type === ChannelType.PRIVATE_THREAD && !joined && !guest && !hasPermission(parent, Permissions.MANAGE_THREADS)) return NONE;
  if (!hasPermission(parent, Permissions.SEND_MESSAGES_IN_THREADS)) return parent & ~Permissions.SEND_MESSAGES;
  if (thread.thread_metadata?.locked === true && !hasPermission(parent, Permissions.MANAGE_THREADS)) return parent & ~Permissions.SEND_MESSAGES;
  return parent | Permissions.SEND_MESSAGES;
}

const memo = createMemo<bigint>();

function versions(): number[] {
  return [useChannelStore.getState().v, useGuildStore.getState().v, useMemberStore.getState().v, useUserStore.getState().v, useRolePreviewStore.getState().v];
}

export function computePermissions(context: Channel | Guild, userId: string | null = getCurrentUserId()): bigint {
  if (userId == null) return NONE;
  return memo(`${context.id}:${userId}`, versions(), () => {
    const current = isChannel(context) ? getChannel(context.id) : getGuild(context.id);
    if (!current) return NONE;
    const actual = compute(current, userId);
    const preview = getRolePreview(isChannel(current) ? current.guild_id : current.id);
    return actual && preview?.userId === userId ? actual & compute(current, userId, preview.roleIds) : actual;
  });
}

function isChannel(c: Channel | Guild): c is Channel {
  return typeof c.type === "number" && !("owner_id" in c && "roles" in c);
}

export function canKeepManagementDraft(guildId: string) {
  const guild = getGuild(guildId), userId = getCurrentUserId();
  return !!guild && !!userId && isJoinedGuild(guildId) && hasPermission(compute(guild, userId), Permissions.MANAGE_GUILD);
}

export function canKeepShopPreview(guildId: string) {
  const guild = getGuild(guildId), userId = getCurrentUserId();
  return !!guild && !!userId && isJoinedGuild(guildId) && !getMember(guildId, userId)?.pending &&
    guild.features.includes("ROLE_SUBSCRIPTIONS_ENABLED") && !guild.features.includes("CREATOR_MONETIZABLE_DISABLED") &&
    !guild.features.includes("CREATOR_MONETIZABLE_PENDING_NEW_OWNER_ONBOARDING") &&
    (guild.features.includes("CREATOR_MONETIZABLE") || guild.features.includes("CREATOR_MONETIZABLE_PROVISIONAL")) &&
    hasPermission(compute(guild, userId), Permissions.ADMINISTRATOR);
}

export function commandPreview(channel: Channel) {
  const preview = getRolePreview(channel.guild_id);
  if (preview && preview.userId === getCurrentUserId()) return { roleIds: preview.roleIds, actualGrants: compute(channel, preview.userId) };
}

export function previewableRoles(guildId: string) {
  const guild = getGuild(guildId), me = getCurrentUserId(), everyone = getEveryoneRole(guildId);
  const member = getMember(guildId, me);
  if (!guild || !me || !member || member.pending || !everyone || !isJoinedGuild(guildId) ||
    !hasPermission(compute(guild, me), Permissions.MANAGE_GUILD | Permissions.MANAGE_ROLES)) return [];
  const roles = getSortedRoles(guildId);
  const highest = guild.owner_id === me ? 0 : roles.findIndex((r) => r.id !== guildId && member.roles.includes(r.id));
  if (highest === -1) return [];
  const choices = roles.filter((role, index) => index >= highest && role.id !== guildId);
  choices.push(everyone);
  return choices;
}

function compute(context: Channel | Guild, userId: string, preview?: readonly string[], ignoreMfa = false): bigint {
  let guild: Guild | undefined;
  let overwrites: readonly PermissionOverwrite[] = [];
  if (isChannel(context)) {
    const channel = context;
    if (((channel.flags ?? 0) & SCHEDULED_FOR_DELETION) !== 0) return NONE;
    if (isThread(channel)) {
      const parent = getChannel(channel.parent_id);
      if (!parent || parent.guild_id !== channel.guild_id || isThread(parent) || ((parent.flags ?? 0) & SCHEDULED_FOR_DELETION) !== 0) return NONE;
      const joined = userId === getCurrentUserId() && hasJoinedThread(channel);
      return threadPermissions(channel, compute(parent, userId, preview), joined, isGuestGuild(channel.guild_id));
    }
    overwrites = channel.permission_overwrites ?? [];
    guild = getGuild(channel.guild_id);
  } else {
    guild = context;
  }
  if (guild == null) return NONE;
  const me = getCurrentUser();
  const member = getMember(guild.id, userId);
  return computeFromInputs({
    guild,
    member: preview && member ? { ...member, roles: preview } : member,
    userId,
    roles: getRoles(guild.id),
    overwrites,
    currentUserId: me?.id ?? null,
    currentUserMfa: ignoreMfa || me?.mfa_enabled === true,
    currentUserIsGuest: isGuestGuild(guild.id),
    lurking: guild.joined_at === null && !isGuestGuild(guild.id),
  }, preview != null);
}

export function hasElevatedPermissions(guild: Guild): boolean {
  const me = getCurrentUserId();
  return me != null && [guild, ...getGuildChannels(guild.id)].some((context) => (compute(context, me, undefined, true) & ELEVATED) !== 0n);
}

export function can(permission: bigint, context: Channel | Guild | null | undefined): boolean {
  if (context == null) return false;
  return hasPermission(computePermissions(context), permission);
}

export function everyoneCan(permission: bigint, channel: Channel): boolean {
  const guildId = channel.guild_id;
  const everyone = guildId ? getEveryoneRole(guildId) : undefined;
  if (!everyone) return false;
  const own = channel.permission_overwrites?.find(({ id }) => id === guildId);
  const base = parsePermissions(everyone.permissions);
  return hasPermission(own ? base & ~parsePermissions(own.deny) | parsePermissions(own.allow) : base, permission);
}

export const everyoneCanView = (channel: Channel) => everyoneCan(Permissions.VIEW_CHANNEL, channel);

export function canInChannel(permission: bigint, channelId: string): boolean {
  return can(permission, getChannel(channelId));
}

export function useCan(permission: bigint, context: Channel | Guild | null | undefined): boolean {
  const allowed = () => can(permission, context);
  useRolePreviewStore(allowed);
  useGuildStore(allowed);
  useMemberStore(allowed);
  useUserStore(allowed);
  return useChannelStore(allowed);
}
