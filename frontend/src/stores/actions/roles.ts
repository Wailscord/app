import type { Role } from "@/discord/types";
import { sameColors, solidColor, validRoleColors } from "@/discord/roleColors";
import { validIconChange, type RoleIconChange } from "@/discord/roleIcons";
import { t } from "@/i18n";
import { hasPermission, parsePermissions, Permissions, type PermissionName } from "@/utils/permissions";
import { canViewGuildContent } from "../channelAccess";
import { batch } from "../core";
import { emit } from "../dispatcher";
import { getEveryoneRole, getGuild, getRole, getRoles, getSortedRoles, isJoinedGuild } from "../guild";
import { getMember } from "../member";
import { getOfficialGuild } from "../officialMessages";
import { computePermissions } from "../permission";
import { getRolePreview } from "../rolePreview";
import { getCurrentUserId } from "../user";
import { api } from "./messages";
import { privatePanelSession } from "./privatePanelSession";
import { ROLE_LIMIT, linkedRole, riskyPermissions, roleAccess, validRoleFields, visibleRolePermissions, type RolePatch } from "./rolePolicy";

export type RoleDraft = Omit<RolePatch, "permissions" | "color"> & {
  permissions?: Partial<Record<PermissionName, boolean>>;
  badge?: RoleIconChange;
};

export function getRoleAccess(guildId: string) {
  const guild = getGuild(guildId);
  const me = getCurrentUserId();
  if (!guild || !me || !isJoinedGuild(guildId) || !canViewGuildContent(guildId)) return null;
  return roleAccess(guild, getRoles(guildId), me, getMember(guildId, me), computePermissions(guild), !!getOfficialGuild(guildId), getRolePreview(guildId)?.roleIds);
}

export function disabledGrants(bits: bigint) {
  const changes: NonNullable<RoleDraft["permissions"]> = {};
  for (const key of Object.keys(Permissions) as PermissionName[]) if (bits & Permissions[key]) changes[key] = false;
  return changes;
}

const riskyMask = riskyPermissions.reduce((mask, name) => mask | Permissions[name], 0n);

export function getRoleRisks(guildId: string) {
  const guild = getGuild(guildId);
  const role = getEveryoneRole(guildId);
  if (!guild || !role || !canViewGuildContent(guildId)) return;
  const access = getRoleAccess(guildId);
  const visible = riskyMask & (access?.visible ?? visibleRolePermissions(guild, !!getOfficialGuild(guildId)));
  const enabled = visible & parsePermissions(role.permissions);
  const permitted = !!access?.canEditPermissions(role) && hasPermission(access.permissions, Permissions.MANAGE_GUILD) &&
    hasPermission(access.editablePermissions(role), visible);
  return { visible, enabled, permitted };
}

export async function removeRiskyPermissions(guildId: string, reviewed: bigint) {
  const current = getRoleRisks(guildId);
  if (!current?.permitted || !reviewed || reviewed !== current.enabled) throw new Error(t("RW4lJz"));
  await saveRole(guildId, guildId, { permissions: disabledGrants(reviewed) });
}

export function roleForm(role: Role | undefined, draft: RoleDraft) {
  const name = draft.name ?? role?.name ?? "";
  const saved = role?.colors ?? solidColor(role?.color ?? 0);
  const colors = draft.colors ?? saved;
  const hoist = draft.hoist ?? role?.hoist ?? false;
  const mentionable = draft.mentionable ?? role?.mentionable ?? false;
  const original = parsePermissions(role?.permissions);
  let permissions = original;
  for (const [key, checked] of Object.entries(draft.permissions ?? {})) {
    if (!Object.hasOwn(Permissions, key) || typeof checked !== "boolean") throw new Error(t("4P+Xgt"));
    const bit = Permissions[key as PermissionName];
    permissions = checked ? permissions | bit : permissions & ~bit;
  }
  const patch: RolePatch & Pick<Role, "icon" | "unicode_emoji"> = {};
  if (draft.badge && (draft.badge.icon !== (role?.icon ?? null) || draft.badge.unicode_emoji !== (role?.unicode_emoji ?? null))) {
    patch.icon = draft.badge.icon;
    patch.unicode_emoji = draft.badge.unicode_emoji;
  }
  if (!role || (draft.name !== undefined && name.trim() !== role.name)) patch.name = name.trim();
  if (!role || !sameColors(colors, saved)) {
    const { primary_color, secondary_color, tertiary_color } = colors;
    patch.color = primary_color;
    patch.colors = { primary_color, secondary_color, tertiary_color };
  }
  if (!role || (draft.hoist !== undefined && hoist !== role.hoist)) patch.hoist = hoist;
  if (!role || (draft.mentionable !== undefined && mentionable !== role.mentionable)) patch.mentionable = mentionable;
  if (permissions !== original || !role) patch.permissions = String(permissions);
  return { name, colors, hoist, mentionable, permissions, patch, changedBits: original ^ permissions, dirty: Object.keys(patch).length !== 0 };
}

function checkRole(role: Role, guildId: string, roleId?: string) {
  if (!role || typeof role.id !== "string" || !/^\d+$/.test(role.id) || (roleId !== undefined && role.id !== roleId) ||
    role.guild_id != null && role.guild_id !== guildId ||
    role.icon != null && (typeof role.icon !== "string" || !/^[\w-]+$/.test(role.icon)) ||
    role.unicode_emoji != null && (role.icon != null || typeof role.unicode_emoji !== "string") ||
    (role.id === guildId ? roleId !== guildId || role.position !== 0 || role.managed : role.position < 1) ||
    !Number.isInteger(role.position) || typeof role.managed !== "boolean" || typeof role.name !== "string" ||
    typeof role.permissions !== "string" || !validRoleFields(role)) throw new Error(t("4sILBU"));
}

function shiftRoles(guildId: string, before: Role[], position: number, delta: number) {
  for (const other of before) {
    if (other.position >= position && getRole(guildId, other.id) === other) {
      emit("GUILD_ROLE_UPDATE", { guild_id: guildId, role: { ...other, position: other.position + delta } });
    }
  }
}

export async function saveRole(guildId: string, roleId: string | null, draft: RoleDraft, mounted = () => true): Promise<string | undefined> {
  const role = roleId === null ? undefined : getRole(guildId, roleId);
  if (roleId === guildId && Object.keys(draft).some((key) => key !== "permissions")) throw new Error(t("RW4lJz"));
  if (draft.colors !== undefined && !validRoleColors(draft.colors)) throw new Error(t("4P+Xgt"));
  if (draft.badge !== undefined && !validIconChange(draft.badge?.icon, draft.badge?.unicode_emoji)) throw new Error(t("4P+Xgt"));
  const { patch, dirty, changedBits } = roleForm(role, draft);
  function check() {
    const access = getRoleAccess(guildId);
    if (!access || roleId !== null && (!access.canEditPermissions(role) || getRole(guildId, roleId) !== role) ||
      !hasPermission(access.editablePermissions(role), changedBits) ||
      patch.colors?.secondary_color != null && !getGuild(guildId)?.features.includes("ENHANCED_ROLE_COLORS") ||
      patch.icon !== undefined && !getGuild(guildId)?.features.includes("ROLE_ICONS")) {
      throw new Error(t("RW4lJz"));
    }
    if (!role && getRoles(guildId).size >= ROLE_LIMIT) throw new Error(t("4P+Xgt"));
  }
  check();
  if (!validRoleFields(patch)) throw new Error(t("4P+Xgt"));
  if (!dirty) return;
  const session = privatePanelSession(mounted);
  const path = `/guilds/${guildId}/roles`;
  if (role) {
    const updated = await session.request<Role>("PATCH", `${path}/${role.id}`, patch, undefined, check);
    session.assertCurrent();
    checkRole(updated, guildId, role.id);
    if (getRole(guildId, role.id) === role) {
      emit("GUILD_ROLE_UPDATE", { guild_id: guildId, role: roleId === guildId ? { ...role, permissions: updated.permissions } : updated });
    }
    return;
  }
  const before = getSortedRoles(guildId);
  const created = await session.request<Role>("POST", path, patch, undefined, check);
  session.assertCurrent();
  applyCreatedRole(guildId, before, created);
  return created.id;
}

export function applyCreatedRole(guildId: string, before: Role[], created: Role) {
  checkRole(created, guildId);
  if (created.managed || before.some((role) => role.id === created.id)) throw new Error(t("4sILBU"));
  if (!getGuild(guildId) || getRole(guildId, created.id)) return;
  batch(() => {
    shiftRoles(guildId, before, created.position, 1);
    emit("GUILD_ROLE_CREATE", { guild_id: guildId, role: created });
  });
}

export async function deleteRole(guildId: string, roleId: string, mounted = () => true): Promise<void> {
  const role = getRole(guildId, roleId);
  if (!mounted() || getRolePreview(guildId) || !getRoleAccess(guildId)?.canDelete(role)) throw new Error(t("RW4lJz"));
  const before = getSortedRoles(guildId);
  const path = `/guilds/${guildId}/roles/${roleId}`;
  if (linkedRole(role)) {
    const session = privatePanelSession(() => mounted() && !getRolePreview(guildId));
    const check = () => {
      const current = getRole(guildId, roleId);
      if (!getRoleAccess(guildId)?.canDelete(current) || current.name !== role.name || current.permissions !== role.permissions ||
          current.position !== role.position) throw new DOMException("Role changed", "AbortError");
    };
    const rules = await session.request<unknown>("PUT", `${path}/connections/configuration`, [], undefined, check);
    if (!Array.isArray(rules) || rules.length) throw new Error(t("4sILBU"));
    await session.request("DELETE", path, undefined, undefined, check);
    session.assertCurrent();
  } else await api("DELETE", path);
  if (!getRole(guildId, roleId)) return;
  batch(() => {
    emit("GUILD_ROLE_DELETE", { guild_id: guildId, role_id: roleId });
    shiftRoles(guildId, before, role.position + 1, -1);
  });
}

function rolePositions(guildId: string, order: readonly string[]) {
  const roles = getSortedRoles(guildId).filter(({ id }) => id !== guildId);
  const from = order.findIndex((id, i) => id !== roles[i]?.id), to = order.findLastIndex((id, i) => id !== roles[i]?.id);
  if (from < 0) return [];
  const slots = roles.map(({ position }) => position);
  const distinct = slots.slice(from, to + 1).every((position, i, range) => i === 0 || position < range[i - 1]);
  return order.map((id, index) => ({ id, position: distinct ? slots[index] : order.length - index }))
    .filter(({ id, position }) => getRole(guildId, id)?.position !== position);
}

export async function saveRoleOrder(guildId: string, order: readonly string[]): Promise<void> {
  const access = getRoleAccess(guildId);
  const roles = getSortedRoles(guildId);
  const known = new Set(roles.filter(({ id }) => id !== guildId).map(({ id }) => id));
  if (!access || getRolePreview(guildId) || order.length !== known.size || new Set(order).size !== order.length || !order.every((id) => known.has(id))) {
    throw new Error(t("RW4lJz"));
  }
  const changes = rolePositions(guildId, order);
  if (!changes.every(({ id }) => access.canEdit(getRole(guildId, id)))) throw new Error(t("RW4lJz"));
  if (!changes.length) return;
  const updated = await api<Role[]>("PATCH", `/guilds/${guildId}/roles`, changes);
  applyRolePositions(guildId, roles, changes[0].id, updated);
}

export function applyRolePositions(guildId: string, roles: Role[], roleId: string, updated: Role[]) {
  if (!Array.isArray(updated) || !updated.some((row) => row?.id === roleId) ||
    updated.some((row) => !row || !Number.isInteger(row.position) || row.position < (row.id === guildId ? 0 : 1))) throw new Error(t("4sILBU"));
  batch(() => {
    for (const { id, position } of updated) {
      const current = getRole(guildId, id);
      if (current && current.position !== position && current.id !== guildId && roles.includes(current)) {
        emit("GUILD_ROLE_UPDATE", { guild_id: guildId, role: { ...current, position } });
      }
    }
  });
}
