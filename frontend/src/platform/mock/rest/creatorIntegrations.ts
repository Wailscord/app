import { gracePeriods, type CreatorIntegration } from "@/discord/connections";
import { ROLE_LIMIT } from "@/stores/actions/rolePolicy";
import { hasPermission, Permissions } from "@/utils/permissions";
import { G } from "../fixtures/guilds";
import { ME, U } from "../fixtures/users";
import { guildPermissions, visibleGuild } from "../permissions";
import type { MockState } from "../state";
import { DAY, HOUR, NOW, iso, sf } from "../util";
import { addMockRole, removeMockRole } from "./roles";
import { fail, noContent, notFound, type Req, type Route } from "./core";

const sessions = new WeakMap<MockState, CreatorIntegration[]>();

export function mockCreatorIntegrations(state: MockState, guildId: string): CreatorIntegration[] {
  if (guildId !== G.lounge.id) return [];
  const saved = sessions.get(state);
  if (saved) return saved;
  const subscriber = G.lounge.role["Twitch Subscriber"];
  const rows: CreatorIntegration[] = [
    { id: "1302105372216967168", type: "twitch", name: "Lounge Live", account: { id: "424242", name: "lounge_live" },
      enabled: true, user: U.nova, role_id: subscriber, subscriber_count: G.lounge.members.filter((m) => m.roles.includes(subscriber)).length, synced_at: iso(NOW - HOUR),
      expire_behavior: 0, expire_grace_period: 7, enable_emoticons: true },
    { id: sf(NOW - 90 * DAY, 16), type: "youtube", name: "Lounge Replays", account: { id: "UCofflineLoungeReplays01", name: "Lounge Replays" },
      enabled: true, user: U.nova, subscriber_count: 4, synced_at: iso(NOW - 14 * DAY), revoked: true,
      expire_behavior: 1, expire_grace_period: 14 },
    { id: sf(NOW - 15 * DAY, 17), type: "youtube", name: "Lounge Workshop", account: { id: "UCofflineLoungeWorkshop1", name: "Lounge Workshop" }, enabled: false },
  ];
  sessions.set(state, rows);
  return rows;
}

const forbidden = fail(403, 50013, "Missing permissions");
const invalid = () => fail(400, 50035, "Invalid integration settings");

function changeCreator({ params: [guildId, id], method, body }: Req, state: MockState) {
  const guild = visibleGuild(guildId);
  if (!guild) return notFound("Guild");
  const permissions = guildPermissions(guild);
  if (!hasPermission(permissions, Permissions.MANAGE_GUILD)) return forbidden;
  const rows = mockCreatorIntegrations(state, guildId);
  const row = rows.find((item) => item.id === (id ?? body.id));
  if (!row) return notFound("Integration");
  if (row.syncing) return invalid();
  if (id == null) {
    if (row.enabled || row.revoked || row.type !== body.type) return invalid();
    if (guild.roles.length >= ROLE_LIMIT) return fail(400, 30005, "Maximum number of roles reached");
    row.role_id = sf(Date.now(), 30);
    addMockRole(guild, { id: row.role_id, name: row.name, tags: { integration_id: row.id }, managed: true,
      position: 1, permissions: "0", mentionable: false, color: 0, hoist: false });
    const { id, username, discriminator, global_name, avatar } = ME;
    row.enabled = true;
    row.user = { id, username, discriminator, global_name, avatar };
    row.expire_behavior = 0;
    row.expire_grace_period = 1;
    row.synced_at = iso(Date.now());
    return noContent();
  }
  if (!row.enabled) return notFound("Integration");
  if (method === "POST") {
    if (row.revoked) return invalid();
    row.synced_at = iso(Date.now());
    return noContent();
  }
  const behavior = method === "DELETE" ? row.expire_behavior : body.expire_behavior;
  if (behavior === 1 && !hasPermission(permissions, Permissions.KICK_MEMBERS)) return forbidden;
  if (method === "DELETE") {
    rows.splice(rows.indexOf(row), 1);
    const role = guild.roles.find((r) => r.id === row.role_id && r.tags?.integration_id === row.id);
    if (role) removeMockRole(guild, role);
    return noContent();
  }
  const { expire_grace_period, enable_emoticons } = body;
  if ((behavior !== 0 && behavior !== 1) || typeof expire_grace_period !== "number" || !gracePeriods.includes(expire_grace_period) ||
    (enable_emoticons !== undefined && (row.type !== "twitch" || typeof enable_emoticons !== "boolean"))) return invalid();
  row.expire_behavior = behavior;
  row.expire_grace_period = expire_grace_period;
  if (enable_emoticons !== undefined) row.enable_emoticons = enable_emoticons;
  return noContent();
}

const integration = /^\/guilds\/(\d+)\/integrations\/(\d+)$/;
export const creatorIntegrationRoutes: Route[] = [
  { method: "POST", pattern: /^\/guilds\/(\d+)\/integrations$/, handler: changeCreator },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/integrations\/(\d+)\/sync$/, handler: changeCreator },
  { method: "PATCH", pattern: integration, handler: changeCreator },
  { method: "DELETE", pattern: integration, handler: changeCreator,
    matches: ({ params: [guildId, id] }, state) => mockCreatorIntegrations(state, guildId).some((row) => row.id === id) },
];
