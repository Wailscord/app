import type { Guild, Role } from "./types";
import { surrogateToName } from "@/markdown/emoji";
import { compareIds } from "@/utils/snowflake";

export const ROLE_ICON_BYTES = 256_000;
export type RoleIconChange = { icon: string; unicode_emoji: null } | { icon: null; unicode_emoji: string | null };

export function validIconChange(icon: unknown, emoji: unknown): boolean {
  if (icon === null) return emoji === null || (typeof emoji === "string" && !!surrogateToName(emoji));
  if (emoji !== null || typeof icon !== "string") return false;
  const prefix = /^data:image\/(?:png;base64,(?=iVBORw0KGgo)|jpeg;base64,(?=\/9j\/))/.exec(icon);
  if (!prefix) return false;
  const offset = prefix[0].length;
  const length = icon.length - offset;
  if (length % 4 || length > Math.ceil(ROLE_ICON_BYTES / 3) * 4) return false;
  const padding = icon.endsWith("==") ? 2 : icon.endsWith("=") ? 1 : 0;
  return length * 3 / 4 - padding <= ROLE_ICON_BYTES && /^[A-Za-z0-9+/]+={0,2}$/.test(icon.slice(offset));
}

export function showsRoleIcon(guild: Guild | undefined, role: Role | undefined): role is Role {
  return !!guild && !!role && !!(role.icon || role.unicode_emoji) &&
    (role.tags?.subscription_listing_id != null || guild.features.includes("ROLE_ICONS"));
}

export function highestIconRole(guild: Guild, roles: ReadonlyMap<string, Role>, ids: readonly string[]) {
  let highest: Role | undefined;
  for (const id of ids) {
    const role = roles.get(id);
    if (showsRoleIcon(guild, role) && (!highest || role.position > highest.position ||
      role.position === highest.position && compareIds(role.id, highest.id) < 0)) highest = role;
  }
  return highest;
}
