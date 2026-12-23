import { ChannelType, type Channel } from "@/discord/types";
import { channelInviteRules, inviteRoleAllowed, supportsChannelInvites, validInviteOptions } from "@/stores/actions/channelInvitePolicy";
import type { GuildInvite } from "@/stores/actions/invites";
import { roleAccess } from "@/stores/actions/rolePolicy";
import { hasPermission, Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { GUILDS } from "../fixtures/guilds";
import { ME } from "../fixtures/users";
import { channelPermissions, guildPermissions } from "../permissions";
import { mockState, type MockState } from "../state";
import { fail, notFound, ok, q1, type Req, type Route } from "./core";
import { mockInvitedEvent } from "./events";
import { invite } from "./guilds";

type StoredInvite = GuildInvite & { guild_id: string; channel: Pick<Channel, "id" | "type" | "name"> };
const links = new Map<string, StoredInvite>();
const codePattern = /^wc_[a-f0-9]{12}$/;
const invitePath = /^\/invites\/(wc_[a-f0-9]{12})$/;
const denied = () => fail(403, 50013, "Missing Permissions");
const unknown = () => fail(404, 10006, "Unknown Invite");

function canManage(channel: Channel, state: MockState) {
  return supportsChannelInvites(channel) && hasPermission(channelPermissions(state)(channel), Permissions.VIEW_CHANNEL | Permissions.MANAGE_CHANNELS);
}

function groupInvite({ id, type }: Channel, { max_age }: Req["body"]) {
  if (typeof max_age !== "number") return fail(400, 50035, "Invalid invite settings");
  const now = Date.now();
  return ok({ code: `wc_${crypto.randomUUID().slice(-12)}`, type: 1, channel: { id, type, name: null }, max_age, max_uses: 0, uses: 0, temporary: false,
    created_at: new Date(now).toISOString(), expires_at: new Date(now + max_age * 1000).toISOString() });
}

function create({ params, body }: Req, s: MockState) {
  const channel = s.channels.get(params[0]);
  if (channel?.type === ChannelType.GROUP_DM) return groupInvite(channel, body);
  const guild = s.guildOf.get(params[0]);
  if (!channel || !guild) return notFound("Channel");
  const { type, id, name } = channel;
  if (!supportsChannelInvites(channel)) return fail(400, 50024, "Cannot create an invite for this channel");
  if (!hasPermission(channelPermissions(s)(channel), Permissions.VIEW_CHANNEL | Permissions.CREATE_INSTANT_INVITE)) return denied();
  const { max_age = 86400, max_uses = 0, temporary = false, flags = 0, role_ids } = body;
  const permissions = guildPermissions(guild);
  const rules = channelInviteRules(guild.properties, channel, guild.roles.find((role) => role.id === guild.id), permissions);
  if (typeof max_age !== "number" || typeof max_uses !== "number" || typeof temporary !== "boolean" || typeof flags !== "number" ||
    role_ids !== undefined && (!Array.isArray(role_ids) || !role_ids.every(snowflake)) ||
    !validInviteOptions({ max_age, max_uses, temporary, flags, role_ids }, rules)) {
    return fail(400, 50035, "Invalid invite settings");
  }
  const roles = [];
  if (role_ids?.length) {
    const byId = new Map(guild.roles.map((role) => [role.id, role]));
    const access = roleAccess(guild.properties, byId, ME.id, guild.members.find((member) => member.user_id === ME.id), permissions, false);
    for (const id of role_ids) {
      const role = byId.get(id);
      if (!inviteRoleAllowed(access, role)) return denied();
      roles.push({ id, name: role.name, color: role.color, position: role.position });
    }
  }
  const code = `wc_${crypto.randomUUID().slice(-12)}`;
  const now = Date.now();
  const link: StoredInvite = {
    code, guild_id: guild.id, channel: { id, type, name }, max_age, max_uses, temporary, uses: 0, flags, roles,
    inviter: { id: ME.id, username: ME.username, global_name: ME.global_name, discriminator: ME.discriminator, avatar: ME.avatar },
    created_at: new Date(now).toISOString(), expires_at: max_age ? new Date(now + max_age * 1000).toISOString() : null,
  };
  links.set(code, link);
  return ok(link);
}

function active(link: StoredInvite, s: MockState) {
  if (s.guildOf.get(link.channel.id)?.id !== link.guild_id || !s.channels.has(link.channel.id) ||
    (link.expires_at && Date.parse(link.expires_at) <= Date.now()) || (link.max_uses && link.uses >= link.max_uses)) {
    links.delete(link.code);
    return false;
  }
  return true;
}

function list(guildId: string, s: MockState, channelId?: string) {
  const rows = [];
  for (const link of links.values()) {
    if (link.guild_id === guildId && (!channelId || link.channel.id === channelId) && active(link, s)) rows.push(link);
  }
  return ok(rows.reverse());
}

function guildList({ params }: Req, s: MockState) {
  const guild = GUILDS.find((g) => g.id === params[0]);
  if (!guild) return notFound("Guild");
  return hasPermission(guildPermissions(guild), Permissions.MANAGE_GUILD) ? list(guild.id, s) : denied();
}

function channelList({ params }: Req, s: MockState) {
  const channel = s.channels.get(params[0]);
  if (!channel?.guild_id) return notFound("Channel");
  return canManage(channel, s) ? list(channel.guild_id, s, channel.id) : denied();
}

function revoke({ params }: Req, s: MockState) {
  const link = links.get(params[0]);
  if (!link || !active(link, s)) return unknown();
  const guild = s.guildOf.get(link.channel.id);
  const channel = s.channels.get(link.channel.id);
  if (!guild || !channel || (!hasPermission(guildPermissions(guild), Permissions.MANAGE_GUILD) && !canManage(channel, s))) return denied();
  links.delete(link.code);
  return ok(link);
}

export function resolveInvite(code: string, accept = false, eventId?: string) {
  if (!codePattern.test(code)) return invite(code, accept, eventId);
  const link = links.get(code);
  const s = mockState();
  if (!link || !active(link, s)) return unknown();
  const guild = s.guildOf.get(link.channel.id)?.properties;
  const event = eventId && guild ? mockInvitedEvent(guild.id, eventId) : undefined;
  if (eventId && !event) return fail(404, 10070, "Unknown Guild Scheduled Event");
  if (accept) link.uses++;
  return ok({ ...link, type: 0, guild, ...(event ? { guild_scheduled_event: event } : {}) });
}

const friendCodes = new Map<string, { code: string; type: 2; uses: number; max_uses: number; expires_at: string }>();

function createFriendCode() {
  const code = crypto.randomUUID().slice(-10);
  const created = { code, type: 2 as const, uses: 0, max_uses: 5, expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString() };
  friendCodes.set(code, created);
  return ok({ ...created, inviter: ME });
}

export const inviteRoutes: Route[] = [
  { method: "GET", pattern: /^\/users\/@me\/invites$/, handler: () => ok([...friendCodes.values()]) },
  { method: "POST", pattern: /^\/users\/@me\/invites$/, handler: createFriendCode },
  { method: "DELETE", pattern: /^\/users\/@me\/invites$/, handler: () => { friendCodes.clear(); return ok([]); } },
  { method: "POST", pattern: /^\/channels\/(\d+)\/invites$/, handler: create },
  { method: "GET", pattern: /^\/channels\/(\d+)\/invites$/, handler: channelList },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/invites$/, handler: guildList },
  { method: "DELETE", pattern: invitePath, handler: revoke },
];

export const generatedInviteRoutes: Route[] = [
  { method: "GET", pattern: invitePath, handler: (r) => resolveInvite(r.params[0], false, q1(r, "guild_scheduled_event_id")) },
  { method: "POST", pattern: invitePath, handler: (r) => resolveInvite(r.params[0], true) },
];
