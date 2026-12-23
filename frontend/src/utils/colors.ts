import type { Guild, Role } from "@/discord/types";
import { compareIds } from "./snowflake";

export function intToHex(color: number | null | undefined): string | null {
  if (color == null || color === 0) return null;
  return `#${color.toString(16).padStart(6, "0")}`;
}

export function hexToInt(hex: string): number {
  return Number.parseInt(hex.replace(/^#/, ""), 16);
}

export function intToRgba(color: number, alpha = 1): string {
  return `rgba(${(color >> 16) & 255}, ${(color >> 8) & 255}, ${color & 255}, ${alpha})`;
}

export function sortRoles<T extends Pick<Role, "id" | "position">>(roles: Iterable<T>): T[] {
  return [...roles].sort((a, b) => b.position - a.position || compareIds(a.id, b.id));
}

export interface RoleColorStrings {
  primaryColor: string;
  secondaryColor: string | null;
  tertiaryColor: string | null;
}

export interface ResolvedRoleColor {
  roleId: string;
  color: string;
  colors: RoleColorStrings | null;
}

function primaryOf(role: Role): number {
  return role.colors?.primary_color ?? role.color;
}

export function roleColor(role: Role, guild?: Pick<Guild, "features"> | null): ResolvedRoleColor | null {
  const color = intToHex(primaryOf(role));
  if (color == null) return null;
  const enhanced = guild?.features.includes("ENHANCED_ROLE_COLORS") === true;
  const secondary = role.colors?.secondary_color ?? null;
  const colors =
    enhanced && secondary != null
      ? { primaryColor: color, secondaryColor: intToHex(secondary), tertiaryColor: intToHex(role.colors?.tertiary_color) }
      : null;
  return { roleId: role.id, color, colors };
}

export function resolveMemberColor(
  guild: Pick<Guild, "features"> | null | undefined,
  rolesById: Readonly<Record<string, Role>>,
  memberRoleIds: readonly string[],
): ResolvedRoleColor | null {
  let best: Role | undefined;
  for (const id of memberRoleIds) {
    const role = rolesById[id];
    if (role == null || primaryOf(role) === 0) continue;
    if (best == null || role.position > best.position || (role.position === best.position && compareIds(role.id, best.id) < 0)) {
      best = role;
    }
  }
  return best == null ? null : roleColor(best, guild);
}

export function roleGradientCSS(colors: RoleColorStrings): string {
  const stops = [colors.primaryColor, colors.secondaryColor, colors.tertiaryColor].filter((c) => c != null);
  return `linear-gradient(to right, ${[...stops, stops[0]].join(", ")})`;
}
