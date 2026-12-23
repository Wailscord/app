import type { RoleColors } from "./types";
import { isProfileColor } from "@/utils/profileColors";

export type RoleStyle = "solid" | "gradient" | "holographic";
export const defaultRoleColor = 0x99aab5;
export const solidColor = (primary_color: number): RoleColors => ({ primary_color, secondary_color: null, tertiary_color: null });
export const styleDefaults: Record<RoleStyle, RoleColors> = {
  solid: solidColor(defaultRoleColor),
  gradient: { primary_color: 0x9e6bff, secondary_color: 0x9fc1ff, tertiary_color: null },
  holographic: { primary_color: 0xa9c9ff, secondary_color: 0xffbbec, tertiary_color: 0xffc3a0 },
};

export function roleStyle(colors: RoleColors): RoleStyle {
  return colors.tertiary_color != null ? "holographic" : colors.secondary_color != null ? "gradient" : "solid";
}

export function sameColors(a: RoleColors, b: RoleColors) {
  return a.primary_color === b.primary_color && a.secondary_color === b.secondary_color && a.tertiary_color === b.tertiary_color;
}

export function validRoleColors(value: unknown): value is RoleColors {
  if (!value || typeof value !== "object" || !("primary_color" in value) || !("secondary_color" in value) || !("tertiary_color" in value)) return false;
  const { primary_color, secondary_color, tertiary_color } = value;
  if (!isProfileColor(primary_color)) return false;
  if (secondary_color === null) return tertiary_color === null;
  if (!isProfileColor(secondary_color) || primary_color === 0 || secondary_color === 0) return false;
  if (tertiary_color === null) return true;
  return isProfileColor(tertiary_color) && sameColors({ primary_color, secondary_color, tertiary_color }, styleDefaults.holographic);
}
