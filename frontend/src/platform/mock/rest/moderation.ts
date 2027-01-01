import { VIEW_BANS } from "@/discord/memberSearch";
import type { AuditEntry, GuildBan } from "@/stores/actions/moderation";
import { pruneAllowed, pruneRoleOptions } from "@/stores/actions/prunePolicy";
import { computeFromInputs } from "@/stores/permission";
import { sortRoles } from "@/utils/colors";
import { hasPermission, Permissions } from "@/utils/permissions";
import { compareIds, createNonce } from "@/utils/snowflake";
import { dispatch } from "../emitter";
import { failSecurityAction, G, GUILDS, type GuildFixture } from "../fixtures/guilds";
import { ALL_USERS, CROWD, ME, U } from "../fixtures/users";
import { guildPermissions, visibleGuild } from "../permissions";
import type { MockState } from "../state";
import { DAY, HOUR, NOW, sf } from "../util";
import { fail, noContent, notFound, ok, q1, type Req, type Route } from "./core";
import { forgetProjectBot } from "./guildIntegrations";
import { removeMockRole } from "./roles";

interface History {
  bans: Map<string, GuildBan>;
  entries: AuditEntry[];
}

const histories = new WeakMap<GuildFixture, History>();
const banCount = new URLSearchParams(globalThis.location?.search).get("bans") === "many" ? 250 : 28;
const denied = () => fail(403, 50013, "Missing Permissions");

function history(guild: GuildFixture) {
  const stored = histories.get(guild);
  if (stored) return stored;
  const bans = new Map<string, GuildBan>();
  const entries: AuditEntry[] = [];
  if (guild === G.lounge) {
    entries.push({ id: sf(NOW - HOUR), user_id: ME.id, target_id: U.vex.id, action_type: 24,
      changes: [{ key: "communication_disabled_until", new_value: guild.members.find((m) => m.user_id === U.vex.id)?.communication_disabled_until }] });
    entries.push({ id: sf(NOW - DAY), user_id: ME.id, target_id: U.pingu.id, action_type: 28 });
  }
  if (guild === G.homelab) {
    entries.push({
      id: sf(NOW - HOUR), user_id: ME.id, target_id: guild.ch.alerts, action_type: 11,
      reason: "Keep maintenance notices together", changes: [{ key: "name", old_value: "outages", new_value: "alerts" }],
    }, {
      id: sf(NOW - 2 * HOUR), user_id: U.otto.id, target_id: guild.roles.at(-1)?.id ?? guild.id, action_type: 31,
      changes: [{ key: "permissions", old_value: "1024", new_value: "8198" }, { key: "color", old_value: 0, new_value: 0x5865f2 }],
    }, {
      id: sf(NOW - 3 * HOUR), user_id: U.otto.id, target_id: guild.id, action_type: 1,
      changes: [{ key: "verification_level", old_value: 1, new_value: 3 }, { key: "afk_timeout", old_value: 300, new_value: 900 }],
    }, {
      id: sf(NOW - 4 * HOUR), user_id: ME.id, target_id: null, action_type: 26, options: { channel_id: guild.ch.alerts, count: "3" },
    });
    for (const [i, user] of CROWD.slice(0, banCount).entries()) {
      const reason = ["Repeated invite spam", "Posted unrelated ads in #hardware", null][i % 3];
      bans.set(user.id, { user, reason });
      entries.push({ id: sf(NOW - (i + 1) * DAY), action_type: 22, user_id: U.otto.id, target_id: user.id, reason });
    }
  }
  entries.sort((a, b) => compareIds(b.id, a.id));
  const result = { bans, entries };
  histories.set(guild, result);
  return result;
}

function auditLog(req: Req, entries: AuditEntry[], limit: number) {
  const before = q1(req, "before"), target = q1(req, "target_id");
  if (target != null) entries = entries.filter((entry) => entry.target_id === target);
  const user = q1(req, "user_id"), action = q1(req, "action_type");
  if (user != null) entries = entries.filter((entry) => entry.user_id === user);
  if (action != null) entries = entries.filter((entry) => String(entry.action_type) === action);
  const start = before ? entries.findIndex((entry) => compareIds(entry.id, before) < 0) : 0;
  const page = start < 0 ? [] : entries.slice(start, start + limit);
  const ids = new Set(page.flatMap((entry) => [entry.user_id, entry.target_id]));
  const users = ALL_USERS.filter((user) => ids.has(user.id)).map(({ id, username, global_name, discriminator, avatar }) =>
    ({ id, username, global_name, discriminator, avatar }));
  return ok({ audit_log_entries: page, users });
}

function removeMessages(guild: GuildFixture, userId: string, seconds: number, state: MockState) {
  const cutoff = Date.now() - seconds * 1000;
  for (const [channelId, owner] of state.guildOf) {
    if (owner !== guild) continue;
    const messages = state.messages.get(channelId);
    if (!messages) continue;
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i];
      if (Date.parse(message.timestamp) < cutoff) break;
      if (message.author.id !== userId) continue;
      messages.splice(i, 1);
      dispatch("MESSAGE_DELETE", { id: message.id, channel_id: channelId, guild_id: guild.id });
    }
  }
}

function handle(req: Req, state: MockState) {
  const [guildId, userId] = req.params;
  const guild = GUILDS.find((g) => g.id === guildId);
  if (!guild) return notFound("Guild");
  const member = guild.members.find((m) => m.user_id === ME.id);
  const roles = new Map(guild.roles.map((role) => [role.id, role]));
  const permissions = computeFromInputs({
    guild: guild.properties, member, roles, overwrites: [], userId: ME.id, currentUserId: ME.id,
    currentUserMfa: ME.mfa_enabled === true, currentUserIsGuest: ((member?.flags ?? 0) & 16) !== 0,
  });
  const audit = req.path.endsWith("/audit-logs");
  const kick = req.path.includes("/members/");
  const permission = audit ? Permissions.VIEW_AUDIT_LOG : kick ? Permissions.KICK_MEMBERS : Permissions.BAN_MEMBERS;
  const readingBans = !audit && req.method === "GET";
  if (!member || !visibleGuild(guildId) || (readingBans ? !(permissions & VIEW_BANS) : !hasPermission(permissions, permission))) return denied();
  const { bans, entries } = history(guild);
  if (req.method === "GET") {
    if (req.path.endsWith("/bans/search")) {
      const ids = req.query.user_ids ?? [];
      const term = q1(req, "query")?.toLowerCase();
      const limit = Number(q1(req, "limit") ?? 10);
      if (!Number.isInteger(limit) || limit < 1 || limit > 10 || ids.length > 10 || ids.some((id) => !/^\d{17,19}$/.test(id)) ||
        (!term && !ids.length) || (term && Array.from(term).length > 32)) return fail(400, 50035, "Invalid search");
      const results: GuildBan[] = [];
      for (const ban of bans.values()) {
        const { user } = ban;
        if (ids.includes(user.id) || term && (user.username.toLowerCase().includes(term) || user.global_name?.toLowerCase().includes(term))) {
          results.push(ban);
          if (results.length === limit) break;
        }
      }
      return ok(results);
    }
    const limit = Number(q1(req, "limit") ?? (audit ? 50 : 1000));
    if (!Number.isInteger(limit) || limit < 1 || limit > (audit ? 100 : 1000)) return fail(400, 50035, "Invalid limit");
    if (audit) return auditLog(req, entries, limit);
    const after = q1(req, "after");
    return ok([...bans.values()].filter(({ user }) => compareIds(user.id, after) > 0)
      .sort((a, b) => compareIds(a.user.id, b.user.id)).slice(0, limit));
  }

  const removing = !kick && req.method === "DELETE";
  const user = ALL_USERS.find((u) => u.id === userId);
  if (!user) return notFound("User");
  if (removing) {
    if (!bans.delete(userId)) return fail(404, 10026, "Unknown Ban");
  } else {
    if (userId === ME.id || userId === guild.properties.owner_id) return denied();
    const index = guild.members.findIndex((m) => m.user_id === userId);
    if (index >= 0 && guild.properties.owner_id !== ME.id) {
      const position = (ids: string[]) => Math.max(0, ...ids.map((id) => roles.get(id)?.position ?? 0));
      if (position(member.roles) <= position(guild.members[index].roles)) return denied();
    }
    if (kick && index < 0) return notFound("Member");
    const seconds = kick ? 0 : req.body.delete_message_seconds ?? 0;
    if (typeof seconds !== "number" || !Number.isInteger(seconds) || seconds < 0 || seconds > 604800) return fail(400, 50035, "Invalid message history interval");
    if (!kick) {
      if (bans.has(user.id)) return noContent();
      bans.set(user.id, { user, reason: req.auditLogReason ?? null });
    }
    if (index >= 0) {
      guild.members.splice(index, 1);
      guild.memberCount--;
      dispatch("GUILD_MEMBER_REMOVE", { guild_id: guild.id, user });
      if (user.bot) {
        forgetProjectBot(state, guild, user.id);
        const role = guild.roles.find((item) => item.managed && item.tags?.bot_id === user.id);
        if (role) removeMockRole(guild, role);
      }
      state.refreshMemberLists.get(guild.id)?.();
    }
    if (seconds) removeMessages(guild, user.id, seconds, state);
  }
  entries.unshift({ id: createNonce(), action_type: kick ? 20 : removing ? 23 : 22, user_id: ME.id, target_id: user.id, reason: kick ? q1(req, "reason") : req.auditLogReason });
  if (!kick) dispatch(removing ? "GUILD_BAN_REMOVE" : "GUILD_BAN_ADD", { guild_id: guildId, user });
  return noContent();
}

function bulkBan(req: Req, state: MockState) {
  const guild = visibleGuild(req.params[0]);
  if (!guild || !hasPermission(guildPermissions(guild), Permissions.MANAGE_GUILD | Permissions.BAN_MEMBERS)) return denied();
  const ids = req.body.user_ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 200) return fail(400, 50035, "Invalid user IDs");
  const banned: string[] = [], failed: string[] = [];
  for (const id of ids) {
    const result = handle({ ...req, method: "PUT", path: `/guilds/${guild.id}/bans/${id}`, params: [guild.id, id] }, state);
    (result.status < 300 ? banned : failed).push(id);
  }
  dispatch("GUILD_BULK_BAN_UPDATE", { guild_id: guild.id, bulk_ban: { banned_users: banned, failed_users: failed } });
  return ok({});
}

const lastSeenDays = new Map(CROWD.filter((user) => !user.bot).map((user, i) => [user.id, i % 45]));

function prune(req: Req, state: MockState) {
  const guild = visibleGuild(req.params[0]);
  const me = guild?.members.find((member) => member.user_id === ME.id);
  if (!guild || !me || !pruneAllowed(guild.properties, ME.id, guildPermissions(guild))) return denied();
  const preview = req.method === "GET";
  const days = preview ? Number(q1(req, "days")) : req.body.days;
  const include = preview ? req.query.include_roles ?? [] : req.body.include_roles;
  if (days !== 7 && days !== 30 || !Array.isArray(include) || new Set(include).size !== include.length ||
    !preview && req.body.compute_prune_count !== false) return fail(400, 50035, "Invalid prune selection");
  const allowed = pruneRoleOptions(guild.properties, ME.id, me.roles, sortRoles(guild.roles));
  if (!include.every((id) => allowed.some((role) => role.id === id))) return denied();
  const eligible = guild.members.filter((member) => member.user_id && member.user_id !== guild.properties.owner_id &&
    member.user_id !== ME.id && (lastSeenDays.get(member.user_id) ?? 0) > days && member.roles.every((id) => include.includes(id)));
  const result = { guild_id: guild.id, prune: { days, include_roles: include, is_preview: preview, is_finished: true, prune_count: eligible.length } };
  if (preview) {
    dispatch("GUILD_PRUNE_UPDATE", result);
    return noContent();
  }
  const removed = new Set(eligible);
  guild.members = guild.members.filter((member) => !removed.has(member));
  guild.memberCount -= eligible.length;
  for (const member of eligible) dispatch("GUILD_MEMBER_REMOVE", { guild_id: guild.id, user: { id: member.user_id } });
  state.refreshMemberLists.get(guild.id)?.();
  history(guild).entries.unshift({ id: createNonce(), action_type: 21, user_id: ME.id, target_id: null,
    options: { members_removed: String(eligible.length) } });
  dispatch("GUILD_PRUNE_UPDATE", result);
  return ok({ pruned: null });
}

function securityAction({ method, params: [id], body }: Req) {
  const guild = visibleGuild(id);
  if (!guild || !hasPermission(guildPermissions(guild), Permissions.MANAGE_GUILD)) return denied();
  if (failSecurityAction) return fail(500, 0, "Could not update incident");
  const incident = { ...guild.properties.incidents_data };
  if (method === "PUT") {
    const { invites_disabled_until: invites, dms_disabled_until: dms, lockdown_duration_hours: hours } = body;
    const now = Date.now();
    const valid = (value: unknown): value is string | null => value === null || typeof value === "string" && Date.parse(value) > now && Date.parse(value) <= now + DAY;
    if (!valid(invites) || !valid(dms) || (invites || dms ? typeof hours !== "number" || ![1, 2, 4, 6, 12, 24].includes(hours) : hours !== null)) {
      return fail(400, 50035, "Invalid incident duration");
    }
    incident.invites_disabled_until = invites;
    incident.dms_disabled_until = dms;
    incident.lockdown_duration_hours = typeof hours === "number" ? hours : null;
  } else {
    if (!incident.raid_detected_at && !incident.dm_spam_detected_at) return notFound("Incident");
    if (typeof body.reason !== "string" || !["LEGITIMATE_ACTIVITY", "JOIN_RAID", "DM_SPAM", "OTHER"].includes(body.reason)) {
      return fail(400, 50035, "Invalid incident reason");
    }
    incident.raid_detected_at = incident.dm_spam_detected_at = null;
  }
  guild.properties.incidents_data = incident;
  dispatch("GUILD_UPDATE", { id, incidents_data: incident });
  return method === "PUT" ? ok(incident) : noContent();
}

function reportRaid({ params: [id] }: Req) {
  const guild = visibleGuild(id);
  if (!guild) return denied();
  const { KICK_MEMBERS, BAN_MEMBERS, MODERATE_MEMBERS, MANAGE_GUILD } = Permissions;
  if (!(guildPermissions(guild) & (KICK_MEMBERS | BAN_MEMBERS | MODERATE_MEMBERS | MANAGE_GUILD))) return denied();
  const incidents_data = { ...guild.properties.incidents_data, raid_detected_at: new Date().toISOString() };
  guild.properties.incidents_data = incidents_data;
  dispatch("GUILD_UPDATE", { id, incidents_data });
  return noContent();
}

export const moderationRoutes: Route[] = [
  { method: "POST", pattern: /^\/guilds\/(\d+)\/auto-moderation\/clear-mention-raid$/, handler: () => noContent() },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/auto-moderation\/report-raid$/, handler: reportRaid },
  { method: "PUT", pattern: /^\/guilds\/(\d+)\/incident-actions$/, handler: securityAction },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/auto-moderation\/false-alarm$/, handler: securityAction },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/prune\/v2$/, handler: prune },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/bulk-ban\/v2$/, handler: bulkBan },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/prune$/, handler: prune },
  { method: "DELETE", pattern: /^\/guilds\/(\d+)\/members\/(\d+)$/, handler: handle },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/bans$/, handler: handle },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/bans\/search$/, handler: handle },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/audit-logs$/, handler: handle },
  { method: "PUT", pattern: /^\/guilds\/(\d+)\/bans\/(\d+)$/, handler: handle },
  { method: "DELETE", pattern: /^\/guilds\/(\d+)\/bans\/(\d+)$/, handler: handle },
];
