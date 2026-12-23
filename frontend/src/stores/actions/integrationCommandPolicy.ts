import type { Member } from "@/discord/types";
import { hasPermission, Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";

export const COMMAND_PERMISSION_LIMIT = 100;
export const Target = { Role: 1, Member: 2, Channel: 3 } as const;
export interface CommandTarget {
  id: string;
  type: typeof Target[keyof typeof Target];
}
export interface CommandPermission extends CommandTarget {
  permission: boolean;
}

export const allChannelsId = (guildId: string) => String(BigInt(guildId) - 1n);
export const targetKey = ({ type, id }: CommandTarget) => `${id}:${type}`;

export function validPermissions(entries: unknown): entries is CommandPermission[] {
  if (!Array.isArray(entries) || entries.length > COMMAND_PERMISSION_LIMIT) return false;
  const keys = new Set<string>();
  for (const entry of entries) {
    if (!snowflake(entry?.id) || typeof entry.permission !== "boolean" ||
      (entry.type !== Target.Role && entry.type !== Target.Member && entry.type !== Target.Channel)) return false;
    const key = targetKey(entry);
    if (keys.has(key)) return false;
    keys.add(key);
  }
  return true;
}

export function appDefaults(guildId: string, entries: CommandPermission[]) {
  const channels = allChannelsId(guildId);
  if (!entries.some((p) => p.type === Target.Role && p.id === guildId)) entries.push({ type: Target.Role, id: guildId, permission: true });
  if (!entries.some((p) => p.type === Target.Channel && p.id === channels)) entries.push({ type: Target.Channel, id: channels, permission: true });
  return entries;
}

export function appDefault(guildId: string, target: CommandTarget) {
  return (target.type === Target.Role && target.id === guildId) || (target.type === Target.Channel && target.id === allChannelsId(guildId));
}

function memberOverride(guildId: string, member: Member, entries: CommandPermission[]) {
  let everyone: boolean | undefined, role: boolean | undefined;
  for (const p of entries) {
    if (p.type === Target.Member && p.id === member.user_id) return p.permission;
    if (p.type !== Target.Role) continue;
    if (p.id === guildId) everyone = p.permission;
    else if (member.roles.includes(p.id)) role ||= p.permission;
  }
  return role ?? everyone;
}

export function commandAccessible(guildId: string, member: Member, grants: bigint, app: CommandPermission[],
  overrides?: CommandPermission[], required?: bigint) {
  if (hasPermission(grants, Permissions.ADMINISTRATOR)) return true;
  const command = overrides && memberOverride(guildId, member, overrides);
  if (command != null) return command;
  return memberOverride(guildId, member, app) !== false && (required == null || (required !== 0n && hasPermission(grants, required)));
}

export function changedPermissions(original: CommandPermission[], next: CommandPermission[]) {
  const changed: CommandPermission[] = [];
  const remaining = new Map(original.map((entry) => [targetKey(entry), entry]));
  for (const entry of next) {
    const key = targetKey(entry);
    if (remaining.get(key)?.permission !== entry.permission) changed.push(entry);
    remaining.delete(key);
  }
  for (const entry of remaining.values()) changed.push(entry);
  return changed;
}
