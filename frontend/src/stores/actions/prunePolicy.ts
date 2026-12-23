import type { Guild, Role } from "@/discord/types";
import { hasPermission, Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";

export const PRUNE_RESTRICTION = "PRUNE_REQUIRES_ADMIN";

export function pruneAllowed(guild: Guild, me: string, permissions: bigint) {
  return hasPermission(permissions, Permissions.MANAGE_GUILD | Permissions.KICK_MEMBERS) &&
    (!guild.features.includes(PRUNE_RESTRICTION) || guild.owner_id === me || hasPermission(permissions, Permissions.ADMINISTRATOR));
}

export function pruneRoleOptions(guild: Guild, me: string, assigned: readonly string[], sorted: readonly Role[]) {
  const owner = me === guild.owner_id;
  const highest = owner ? -1 : sorted.findIndex((role) => assigned.includes(role.id));
  if (!owner && highest < 0) return [];
  return sorted.filter((role, index) => index > highest && role.id !== guild.id && snowflake(role.id));
}
