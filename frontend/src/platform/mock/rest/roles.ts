import type { Role } from "@/discord/types";
import { validIconChange } from "@/discord/roleIcons";
import { ROLE_LIMIT, roleAccess, validRoleFields, type RoleAccess } from "@/stores/actions/rolePolicy";
import { computeFromInputs } from "@/stores/permission";
import { sortRoles } from "@/utils/colors";
import { hasPermission, parsePermissions } from "@/utils/permissions";
import { dispatch } from "../emitter";
import { GUILDS, mockOfficialGuild, type GuildFixture } from "../fixtures/guilds";
import { ALL_USERS, ME } from "../fixtures/users";
import { saveImage } from "../media";
import { sf } from "../util";
import { fail, isRecord, noContent, notFound, ok, type Req, type Route } from "./core";

const denied = () => fail(403, 50013, "Missing Permissions");
const invalid = () => fail(400, 50035, "Invalid role settings");
let sequence = 100;

export function publish(g: GuildFixture, role: Role) {
  g.roles[g.roles.findIndex((r) => r.id === role.id)] = role;
  dispatch("GUILD_ROLE_UPDATE", { guild_id: g.id, role });
}

function reorder(g: GuildFixture, items: unknown[] | undefined, access: RoleAccess) {
  if (!items?.length) return invalid();
  const sorted = sortRoles(g.roles);
  const ordered = sorted.slice();
  for (const item of items) {
    if (!isRecord(item) || !Number.isInteger(item.position)) return invalid();
    const from = ordered.findIndex((role) => role.id === item.id);
    const to = sorted.findIndex((role) => role.position === item.position);
    if (from < 0 || to < 0) return invalid();
    if (!access.canEdit(ordered[from]) || !access.belowHighest(ordered[to])) return denied();
    ordered.splice(to, 0, ...ordered.splice(from, 1));
  }
  ordered.forEach((role, i) => {
    const position = sorted[i].position;
    if (position !== role.position) publish(g, { ...role, position });
  });
  return ok(g.roles);
}

export function addMockRole(g: GuildFixture, role: Role) {
  for (const other of g.roles) if (other.position > 0) publish(g, { ...other, position: other.position + 1 });
  g.roles.push(role);
  g.role[role.name] = role.id;
  dispatch("GUILD_ROLE_CREATE", { guild_id: g.id, role });
}

export function removeMockRole(g: GuildFixture, role: Role) {
  if (role.icon) saveImage(`/role-icons/${role.id}/`, role.icon, null);
  g.roles.splice(g.roles.indexOf(role), 1);
  g.role = Object.fromEntries(g.roles.map((item) => [item.name, item.id]));
  dispatch("GUILD_ROLE_DELETE", { guild_id: g.id, role_id: role.id });
  if (g.properties.verification_role_id === role.id) {
    g.properties.verification_role_id = null;
    dispatch("GUILD_UPDATE", { id: g.id, verification_role_id: null });
  }
  for (const other of g.roles) if (other.position > role.position) publish(g, { ...other, position: other.position - 1 });
  for (const member of g.members) {
    if (!member.roles.includes(role.id)) continue;
    member.roles = member.roles.filter((id) => id !== role.id);
    dispatch("GUILD_MEMBER_UPDATE", { ...member, guild_id: g.id });
  }
  for (const channel of g.channels) {
    if (!channel.permission_overwrites?.some((o) => o.id === role.id)) continue;
    channel.permission_overwrites = channel.permission_overwrites.filter((o) => o.id !== role.id);
    dispatch("CHANNEL_UPDATE", channel);
  }
  return noContent();
}

export function rolePermission(g: GuildFixture) {
  const roles = new Map(g.roles.map((role) => [role.id, role]));
  const member = g.members.find((m) => m.user_id === ME.id);
  const permissions = computeFromInputs({
    guild: g.properties, member, roles, overwrites: [], userId: ME.id, currentUserId: ME.id,
    currentUserMfa: ME.mfa_enabled === true, currentUserIsGuest: ((member?.flags ?? 0) & 16) !== 0,
  });
  return roleAccess(g.properties, roles, ME.id, member, permissions, mockOfficialGuild(g));
}

function roleMembers({ method, params: [guildId, target, singleRole], body }: Req) {
  const guild = GUILDS.find((g) => g.id === guildId);
  if (!guild) return notFound("Guild");
  if (!guild.members.some((m) => m.user_id === ME.id)) return denied();
  if (!target) {
    const counts: Record<string, number> = Object.fromEntries(guild.roles.map((role) => [role.id, 0]));
    for (const member of guild.members) for (const id of member.roles) if (Object.hasOwn(counts, id)) counts[id]++;
    return ok(counts);
  }
  const role = guild.roles.find((r) => r.id === (singleRole ?? target));
  if (!role) return notFound("Role");
  if (method === "GET") return ok(guild.members.filter((m) => m.roles.includes(role.id)).slice(0, 100).map((m) => m.user_id));
  if (role.managed || !rolePermission(guild)?.canEdit(role)) return denied();
  const ids = singleRole ? [target] : body.member_ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 30 || new Set(ids).size !== ids.length || ids.some((id) => typeof id !== "string")) return invalid();
  const added: Record<string, unknown> = {};
  for (const id of ids) {
    const member = guild.members.find((m) => m.user_id === id);
    if (!member) {
      if (singleRole) return notFound("Member");
      continue;
    }
    if (member.roles.includes(role.id) === (method !== "DELETE")) continue;
    member.roles = method === "DELETE" ? member.roles.filter((r) => r !== role.id) : [...member.roles, role.id];
    const updated = { ...member, user: ALL_USERS.find((u) => u.id === id), guild_id: guild.id };
    added[id] = updated;
    dispatch("GUILD_MEMBER_UPDATE", updated);
  }
  return singleRole ? noContent() : ok(added);
}

function handle({ method, params: [guildId, roleId], body, items }: Req) {
  const g = GUILDS.find((guild) => guild.id === guildId);
  if (!g) return notFound("Guild");
  if (method === "GET") return ok(g.roles);
  const access = rolePermission(g);
  if (!access) return denied();
  if (method === "PATCH" && !roleId) return reorder(g, items, access);
  const current = g.roles.find((role) => role.id === roleId);
  if (roleId && !current) return fail(404, 10011, "Unknown Role");
  if (current && !access.canEditPermissions(current)) return denied();
  if (current?.id === guildId && (method !== "PATCH" || Object.keys(body).some((key) => key !== "permissions"))) return denied();
  if (current && method === "DELETE") return removeMockRole(g, current);
  const { description, icon, unicode_emoji } = body;
  const changeIcon = icon !== undefined || unicode_emoji !== undefined;
  if (changeIcon && !g.properties.features.includes("ROLE_ICONS")) return denied();
  if (changeIcon && !validIconChange(icon ?? null, unicode_emoji ?? null)) return invalid();
  if (description !== undefined && (typeof description !== "string" || description.length > 90)) return invalid();
  if (items || !validRoleFields(body) || Object.keys(body).some((key) =>
    !["name", "color", "colors", "hoist", "mentionable", "permissions", "description", "icon", "unicode_emoji"].includes(key))) return invalid();
  if (body.colors?.secondary_color != null && !g.properties.features.includes("ENHANCED_ROLE_COLORS")) return denied();
  if (body.permissions !== undefined && !hasPermission(access.editablePermissions(current), parsePermissions(current?.permissions) ^ BigInt(body.permissions))) return denied();
  if (current?.id === guildId) {
    const updated = { ...current, permissions: body.permissions ?? current.permissions };
    publish(g, updated);
    return ok(updated);
  }
  if (!current && g.roles.length >= ROLE_LIMIT) return fail(400, 30005, "Maximum number of roles reached");
  const color = body.colors?.primary_color ?? body.color ?? current?.color ?? 0;
  const role: Role = {
    ...current, ...(description !== undefined && { description }),
    id: current?.id ?? sf(Date.now(), ++sequence), name: body.name?.trim() ?? current?.name ?? "new role",
    position: current?.position ?? 1, color, managed: false,
    colors: body.colors ?? (body.color === undefined && current?.colors ? current.colors : { primary_color: color, secondary_color: null, tertiary_color: null }),
    permissions: body.permissions ?? current?.permissions ?? "0",
    hoist: body.hoist ?? current?.hoist ?? false, mentionable: body.mentionable ?? current?.mentionable ?? false,
  };
  if (changeIcon) {
    role.icon = saveImage(`/role-icons/${role.id}/`, current?.icon, typeof icon === "string" ? icon : null);
    role.unicode_emoji = typeof unicode_emoji === "string" ? unicode_emoji : null;
  }
  if (current) {
    publish(g, role);
    if (current.name !== role.name) g.role = Object.fromEntries(g.roles.map((item) => [item.name, item.id]));
  } else addMockRole(g, role);
  return ok(role);
}

const collection = /^\/guilds\/(\d+)\/roles$/;
const individual = /^\/guilds\/(\d+)\/roles\/(\d+)$/;
export const roleRoutes: Route[] = [
  { method: "GET", pattern: /^\/guilds\/(\d+)\/roles\/member-counts$/, handler: roleMembers },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/roles\/(\d+)\/member-ids$/, handler: roleMembers },
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/roles\/(\d+)\/members$/, handler: roleMembers },
  { method: "PUT", pattern: /^\/guilds\/(\d+)\/members\/(\d+)\/roles\/(\d+)$/, handler: roleMembers },
  { method: "DELETE", pattern: /^\/guilds\/(\d+)\/members\/(\d+)\/roles\/(\d+)$/, handler: roleMembers },
  { method: "GET", pattern: collection, handler: handle },
  { method: "POST", pattern: collection, handler: handle },
  { method: "PATCH", pattern: collection, handler: handle },
  { method: "PATCH", pattern: individual, handler: handle },
  { method: "DELETE", pattern: individual, handler: handle },
];
