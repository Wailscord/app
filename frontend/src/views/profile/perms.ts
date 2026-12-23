import type { Guild } from "@/discord/types";
import { can, getCurrentUserId, getGuild, getMember, getRoles } from "@/stores";
import { getRolePreview } from "@/stores/rolePreview";
import { Permissions } from "@/utils";

export function highestRolePosition(guildId: string, userId: string): number {
  const roles = getRoles(guildId);
  let best = 0;
  const preview = getRolePreview(guildId);
  const ids = preview?.userId === userId ? preview.roleIds : getMember(guildId, userId)?.roles;
  for (const id of ids ?? []) best = Math.max(best, roles.get(id)?.position ?? 0);
  return best;
}

export function outranks(guild: Guild, userId: string): boolean {
  const me = getCurrentUserId();
  if (me == null || userId === guild.owner_id || userId === me) return false;
  if (me === guild.owner_id && !getRolePreview(guild.id)) return true;
  return highestRolePosition(guild.id, me) > highestRolePosition(guild.id, userId);
}

export interface ModerationRights {
  kick: boolean;
  ban: boolean;
  timeout: boolean;
  manageRoles: boolean;
  nickname: boolean;
  verify: boolean;
  myTopRole: number;
  isOwner: boolean;
}

export function moderationRights(guildId: string | null | undefined, userId: string): ModerationRights | null {
  const guild = getGuild(guildId);
  const me = getCurrentUserId();
  if (guild == null || me == null) return null;
  const above = outranks(guild, userId);
  return {
    kick: above && can(Permissions.KICK_MEMBERS, guild),
    ban: above && can(Permissions.BAN_MEMBERS, guild),
    timeout: above && can(Permissions.MODERATE_MEMBERS, guild),
    manageRoles: can(Permissions.MANAGE_ROLES, guild),
    nickname: above && can(Permissions.MANAGE_NICKNAMES, guild),
    verify: above && (can(Permissions.MANAGE_GUILD, guild) || can(Permissions.MANAGE_ROLES, guild) ||
      can(Permissions.MODERATE_MEMBERS | Permissions.KICK_MEMBERS | Permissions.BAN_MEMBERS, guild)),
    myTopRole: highestRolePosition(guild.id, me),
    isOwner: me === guild.owner_id && !getRolePreview(guild.id),
  };
}
