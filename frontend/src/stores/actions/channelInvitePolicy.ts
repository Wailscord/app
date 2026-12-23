import { ChannelType, type Channel, type Guild, type Role } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { hasPermission, parsePermissions, Permissions } from "@/utils/permissions";
import { isModeratorReportChannel, isPrivateChannel, isThread, isVoiceChannel } from "../channel";
import { getGuildExperimentBucket } from "../experiments";
import type { InviteOptions } from "./invites";
import type { RoleAccess } from "./rolePolicy";

export const guestInvite = 1;
export const bypassApplications = 8;
export interface ChannelInviteOptions extends InviteOptions {
  flags?: number;
  role_ids?: string[];
}

export interface ChannelInviteRules {
  maxAge: number;
  initialAge: number;
  restricted: boolean;
  guest: boolean;
  temporary: boolean;
  bypass: boolean;
}

const guestVoice = murmurhash3("2023-02_guest_voice_invites");
const expiration = murmurhash3("2025-08_default_invite_expiration_guild");
const webExpiration = murmurhash3("2026-05_default_invite_expiration_guild_web");
const days = [7, 14, 30, 60];

export function supportsChannelInvites(channel: Channel) {
  return !isThread(channel) && !isPrivateChannel(channel) && channel.type !== ChannelType.GUILD_CATEGORY && !isModeratorReportChannel(channel);
}

export function channelInviteRules(guild: Guild, channel: Channel, everyone: Role | undefined, permissions: bigint): ChannelInviteRules {
  const override = channel.permission_overwrites?.find((entry) => entry.id === guild.id);
  const deny = parsePermissions(override?.deny);
  const base = (parsePermissions(everyone?.permissions) & ~deny) | parsePermissions(override?.allow);
  const restricted = hasPermission(deny, Permissions.VIEW_CHANNEL) || (isVoiceChannel(channel) && !hasPermission(base, Permissions.CONNECT));
  const guest = channel.type === ChannelType.GUILD_VOICE && !restricted && getGuildExperimentBucket(guild.id, guestVoice) === 1;
  const manual = guild.features.includes("MEMBER_VERIFICATION_MANUAL_APPROVAL") && guild.features.includes("MEMBER_VERIFICATION_GATE_ENABLED");
  const bucket = getGuildExperimentBucket(guild.id, expiration);
  const maxAge = (days[bucket > 0 ? bucket : getGuildExperimentBucket(guild.id, webExpiration)] ?? 7) * 86400;
  return { maxAge, initialAge: guild.features.includes("HUB") ? 0 : maxAge, restricted, guest, temporary: !manual && !guest,
    bypass: manual && hasPermission(permissions, Permissions.KICK_MEMBERS) };
}

export function inviteRoleAllowed(access: RoleAccess | null, role: Role | undefined): role is Role {
  return !!role && !role.managed && role.tags?.guild_connections === undefined && !!access?.belowHighest(role);
}

export function validInviteOptions(options: ChannelInviteOptions, rules: ChannelInviteRules) {
  const { max_age, max_uses, temporary, flags = 0, role_ids } = options;
  const allowed = (rules.guest ? guestInvite : 0) | (rules.bypass ? bypassApplications : 0);
  return Number.isInteger(max_age) && max_age >= 0 && (max_age <= 604800 || max_age === rules.maxAge) &&
    Number.isInteger(max_uses) && max_uses >= 0 && max_uses <= 100 && typeof temporary === "boolean" &&
    (flags & allowed) === flags &&
    (!temporary || rules.temporary && !role_ids?.length) &&
    (role_ids === undefined || Array.isArray(role_ids) && new Set(role_ids).size === role_ids.length);
}
