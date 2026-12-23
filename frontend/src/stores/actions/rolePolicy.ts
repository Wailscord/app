import type { Guild, Member, Role } from "@/discord/types";
import { validRoleColors } from "@/discord/roleColors";
import { isProfileColor } from "@/utils/profileColors";
import { monetizationEnabled } from "@/utils/monetizationEnabled";
import { ALL, hasPermission, parsePermissions, Permissions, type PermissionName } from "@/utils/permissions";

export const ROLE_NAME_LIMIT = 100;
export const ROLE_LIMIT = 250;

export interface RoleAccess {
  permissions: bigint;
  visible: bigint;
  editablePermissions: (role: Role | undefined) => bigint;
  canEditPermissions: (role: Role | undefined) => role is Role;
  canEdit: (role: Role | undefined) => role is Role;
  canDelete: (role: Role | undefined) => role is Role;
  belowHighest: (role: Role) => boolean;
}

export const riskyPermissions = [
  "ADMINISTRATOR", "KICK_MEMBERS", "BAN_MEMBERS", "MANAGE_GUILD", "MANAGE_CHANNELS", "MANAGE_ROLES", "MANAGE_MESSAGES",
  "MANAGE_GUILD_EXPRESSIONS", "CREATE_GUILD_EXPRESSIONS", "MANAGE_EVENTS", "CREATE_EVENTS", "MODERATE_MEMBERS",
  "MENTION_EVERYONE", "MANAGE_OFFICIAL_MESSAGES",
] as const satisfies readonly PermissionName[];

export function visibleRolePermissions(guild: Guild, officialMessages: boolean) {
  let visible = ALL;
  if (!officialMessages) visible &= ~Permissions.MANAGE_OFFICIAL_MESSAGES;
  if (!guild.features.includes("COMMUNITY")) visible &= ~(Permissions.VIEW_GUILD_ANALYTICS | Permissions.REQUEST_TO_SPEAK);
  if (!monetizationEnabled(guild)) visible &= ~Permissions.VIEW_CREATOR_MONETIZATION_ANALYTICS;
  return visible;
}

export function verificationCandidate(guildId: string, role: Role) {
  return role.id !== guildId && (role.managed === false || linkedRole(role));
}

export function linkedRole(role: Role) {
  const tags = role.tags;
  return tags?.guild_connections === null && tags.bot_id == null && tags.integration_id == null &&
    tags.premium_subscriber === undefined && tags.subscription_listing_id == null && tags.available_for_purchase === undefined;
}

export function roleAccess(guild: Guild, roles: ReadonlyMap<string, Role>, userId: string, member: Member | undefined,
  permissions: bigint, officialMessages: boolean, preview?: readonly string[]): RoleAccess | null {
  if (!hasPermission(permissions, Permissions.MANAGE_ROLES)) return null;
  let ceiling = 0;
  if (guild.owner_id === userId) ceiling = Infinity;
  else for (const id of member?.roles ?? []) ceiling = Math.max(ceiling, roles.get(id)?.position ?? 0);
  if (preview) {
    let highest = 0;
    for (const id of preview) highest = Math.max(highest, roles.get(id)?.position ?? 0);
    ceiling = Math.min(ceiling, highest);
  }
  if (ceiling === 0) return null;
  const belowHighest = (role: Role) => role.id !== guild.id && role.position > 0 && role.position < ceiling;
  const canEditPermissions = (role: Role | undefined): role is Role => role != null && (role.id === guild.id
    ? role.position === 0 && role.managed === false : belowHighest(role));
  const canEdit = (role: Role | undefined): role is Role => canEditPermissions(role) && role.id !== guild.id;
  const canDelete = (role: Role | undefined): role is Role => canEdit(role) && (role.managed === false || linkedRole(role));
  const visible = visibleRolePermissions(guild, officialMessages);
  const granted = permissions & visible;
  function editablePermissions(role: Role | undefined) {
    if (!role || guild.owner_id === userId || (role.id !== guild.id && !member?.roles.includes(role.id))) return granted;
    let other = role.id === guild.id ? 0n : parsePermissions(roles.get(guild.id)?.permissions);
    for (const id of member?.roles ?? []) if (id !== role.id) other |= parsePermissions(roles.get(id)?.permissions);
    if (hasPermission(other, Permissions.ADMINISTRATOR)) return granted;
    if (hasPermission(parsePermissions(role.permissions), Permissions.ADMINISTRATOR)) return granted & ~Permissions.ADMINISTRATOR;
    return granted & other;
  }
  return { canEdit, canDelete, canEditPermissions, belowHighest, editablePermissions, permissions: granted, visible };
}

export type RolePatch = Partial<Pick<Role, "name" | "color" | "colors" | "hoist" | "mentionable" | "permissions">>;

export function validRoleFields(patch: Record<string, unknown>): patch is RolePatch {
  const { name, color, colors, hoist, mentionable, permissions } = patch;
  return (name === undefined || (typeof name === "string" && name.trim().length > 0 && name.length <= ROLE_NAME_LIMIT)) &&
    (color === undefined || isProfileColor(color)) &&
    (colors === undefined || validRoleColors(colors) && (color === undefined || color === colors.primary_color)) &&
    (hoist === undefined || typeof hoist === "boolean") && (mentionable === undefined || typeof mentionable === "boolean") &&
    (permissions === undefined || (typeof permissions === "string" && /^\d+$/.test(permissions)));
}
