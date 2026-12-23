import type { Role } from "@/discord/types";
import { validIconChange } from "@/discord/roleIcons";
import { roleRequirements, type RoleRequirement } from "@/discord/roleConnections";
import { t } from "@/i18n";
import { hasPermission, parsePermissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { getGuild, getRole, getRoles, getSortedRoles } from "../guild";
import { getRolePreview } from "../rolePreview";
import { privatePanelSession, type PrivatePanelSession } from "./privatePanelSession";
import { putRoleLinks } from "./roleLinks";
import { linkedRole, ROLE_LIMIT, ROLE_NAME_LIMIT, validRoleFields } from "./rolePolicy";
import { applyCreatedRole, applyRolePositions, getRoleAccess } from "./roles";

function copyName(source: string, roles: Role[]) {
  const names = new Set(roles.map((role) => role.name));
  let name = source;
  do {
    const next = t("775dKw", { name });
    if (next.length > ROLE_NAME_LIMIT || next === name) throw new Error(t("4P+Xgt"));
    name = next;
  } while (names.has(name));
  return name;
}

function fields(source: Role, name: string) {
  const { color, colors, description, hoist, mentionable, permissions, unicode_emoji } = source;
  return { name, color, permissions, hoist, mentionable,
    ...(colors && { colors: { primary_color: colors.primary_color, secondary_color: colors.secondary_color, tertiary_color: colors.tertiary_color } }),
    ...(typeof description === "string" && { description }), ...(unicode_emoji && { unicode_emoji }),
  };
}

function requireSource(guildId: string, source: Role) {
  const access = getRoleAccess(guildId);
  if (!access?.canDelete(source) || getRole(guildId, source.id) !== source || !snowflake(source.id) ||
    source.colors?.secondary_color != null && !getGuild(guildId)?.features.includes("ENHANCED_ROLE_COLORS") ||
    source.unicode_emoji != null && (!getGuild(guildId)?.features.includes("ROLE_ICONS") || !validIconChange(null, source.unicode_emoji)) ||
    !validRoleFields(source) || !hasPermission(access.editablePermissions(undefined), parsePermissions(source.permissions))) {
    throw new Error(t("RW4lJz"));
  }
  if (getRoles(guildId).size >= ROLE_LIMIT) throw new Error(t("4P+Xgt"));
}

async function placeCopy(session: PrivatePanelSession, guildId: string, source: Role, created: Role) {
  const roles = getSortedRoles(guildId);
  const index = roles.findIndex((role) => role.id === source.id);
  const current = roles[index];
  const target = roles[index + 1];
  if (!current || !target || current.name !== source.name || current.permissions !== source.permissions ||
      !getRoleAccess(guildId)?.canEdit(current)) throw new Error(t("RW4lJz"));
  if (target.id === created.id) return;
  if (target.position === current.position || target.id === guildId) throw new Error(t("4sILBU"));
  const position = target.position;
  const updated = await session.request<Role[]>("PATCH", `/guilds/${guildId}/roles`, [{ id: created.id, position }], undefined, () => {
    const access = getRoleAccess(guildId);
    if (!access?.canEdit(current) || !access.canEdit(getRole(guildId, created.id)) ||
        roles.some((role) => getRole(guildId, role.id) !== role)) throw new DOMException("Roles changed", "AbortError");
  });
  session.assertCurrent();
  applyRolePositions(guildId, roles, created.id, updated);
  if (getRole(guildId, created.id)?.position !== position) throw new Error(t("4sILBU"));
}

export async function duplicateRole(guildId: string, source: Role, mounted: () => boolean) {
  const session = privatePanelSession(() => mounted() && !getRolePreview(guildId) && !!getRoleAccess(guildId));
  session.assertCurrent();
  requireSource(guildId, source);
  const path = `/guilds/${guildId}/roles`;
  let rules: RoleRequirement[][] | null = null;
  if (linkedRole(source)) {
    rules = roleRequirements(await session.request("GET", `${path}/${source.id}/connections/configuration`));
    session.assertCurrent();
    if (!rules?.length) throw new Error(t("4sILBU"));
  }
  const before = getSortedRoles(guildId);
  const name = copyName(source.name, before);
  const created = await session.request<Role>("POST", path, fields(source, name), undefined, () => {
    requireSource(guildId, source);
    if (before.some((role) => role !== getRole(guildId, role.id)) || getRoles(guildId).size !== before.length) {
      throw new DOMException("Roles changed", "AbortError");
    }
  });
  session.assertCurrent();
  if (!snowflake(created?.id) || created.name !== name || created.permissions !== source.permissions || created.guild_id != null && created.guild_id !== guildId ||
      linkedRole(created)) throw new Error(t("4sILBU"));
  applyCreatedRole(guildId, before, created);
  const copy = getRole(guildId, created.id);
  if (!copy || copy.name !== name || copy.permissions !== created.permissions || copy.managed || linkedRole(copy) ||
      !getRoleAccess(guildId)?.canEdit(copy)) throw new Error(t("4sILBU"));
  const result = { id: created.id, positioned: false, linked: !rules };
  try {
    await placeCopy(session, guildId, source, copy);
    result.positioned = true;
    if (rules) {
      const current = getRole(guildId, created.id);
      const original = getRole(guildId, source.id);
      if (current?.name !== name || current.permissions !== source.permissions || !getRoleAccess(guildId)?.canEdit(original) ||
          !linkedRole(original) || original.permissions !== source.permissions) return result;
      if (linkedRole(current) || current.managed) return result;
      await putRoleLinks(session, guildId, current, rules);
      result.linked = true;
    }
  } catch { session.assertCurrent(); }
  return result;
}
