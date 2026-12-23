import { linkKey, roleRequirements, type RoleRequirement } from "@/discord/roleConnections";
import { dispatch } from "../emitter";
import { gameCommerceApplication } from "../fixtures/gameCommerce";
import { G, GUILDS } from "../fixtures/guilds";
import { pixelRoleConnection } from "../fixtures/profileApps";
import { ME } from "../fixtures/users";
import type { MockState } from "../state";
import { mockConnections } from "./connections";
import { fail, noContent, notFound, ok, q1, type Handler, type Route } from "./core";
import { publish, rolePermission } from "./roles";

const pixel = pixelRoleConnection(ME.username);
const { application } = pixel;
const builder = {
  connection_type: "application", application_id: application.id, connection_metadata_field: "builder",
  operator: 1, value: "1", description: pixel.application_metadata.builder.name,
};
const mode = new URLSearchParams(globalThis.location?.search).get("gameCommands");
const provider = mode === "provider-missing" ? "twitch" : mode === "provider-disabled" ? "instagram" : "github";
const scopes = ["managed_platform.application_identities.write", "activities.write"];
const game = {
  connection_type: "application_identity", application_id: gameCommerceApplication.id,
  ...(mode?.startsWith("provider") && { identity_connected_account_type: provider, identity_auth_required_scopes: scopes }),
};
const club = G.lounge.role["Moonvale Club"];
if (club) G.lounge.properties.game_application_ids = [game.application_id];
const requirements = new Map<string, RoleRequirement[][]>([
  [G.lounge.role.Supporter, [[{ connection_type: "spotify" }], [{ connection_type: "twitch" }]]],
  [G.lounge.role.Contributors, [[{ connection_type: "github" }]]],
  [G.lounge.role.Artists, [[builder, { connection_type: "instagram" }, { connection_type: "youtube" }]]],
  [club, [[game]]],
]);

function pixelConnected(state: MockState) {
  return mockConnections(state).grants.some((grant) => grant.application.id === application.id && grant.scopes.includes("role_connections.write"));
}

const configuration: Handler = ({ params: [guildId, roleId], items, method }) => {
  const guild = GUILDS.find((g) => g.id === guildId);
  if (!guild) return notFound("Guild");
  const role = guild.roles.find((r) => r.id === roleId);
  if (!role) return notFound("Role");
  if (!rolePermission(guild)?.canEdit(role)) return fail(403, 50013, "Missing Permissions");
  if (method === "GET") return ok(roleRequirements(requirements.get(roleId) ?? []));
  const rules = roleRequirements(items);
  if (!rules) return fail(400, 50035, "Invalid connection configuration");
  const providers = new Set(requirements.get(roleId)?.flat().map(linkKey));
  if (rules.some((group) => group.some((rule) => !providers.has(linkKey(rule)))) && guild.members.some((m) => m.roles.includes(roleId))) {
    return fail(400, 50035, "This role already has members");
  }
  const tags = { ...role.tags };
  if (rules.length) {
    requirements.set(roleId, rules);
    tags.guild_connections = null;
  } else {
    requirements.delete(roleId);
    delete tags.guild_connections;
  }
  publish(guild, { ...role, tags, managed: role.managed && rules.length > 0 });
  return ok(rules);
};

const isGame = (rule: RoleRequirement) => rule.application_id === game.application_id && rule.connection_type === "application_identity";
const isPixel = (rule: RoleRequirement) => rule.application_id === application.id && rule.connection_type === "application";

function matchesField(rule: RoleRequirement, metadata: unknown) {
  const field = rule.connection_metadata_field;
  if (!field) return true;
  if (!metadata || typeof metadata !== "object" || !Object.hasOwn(metadata, field)) return false;
  const raw = (metadata as Record<string, unknown>)[field];
  const value = typeof raw === "string" && (field === "created_at" || field === "joined")
    ? Math.floor((Date.now() - Date.parse(raw)) / 86_400_000) : Number(raw);
  const expected = Number(rule.value);
  if (!Number.isFinite(value) || !Number.isFinite(expected)) return false;
  switch (rule.operator) {
    case 1: return value === expected;
    case 2: return value !== expected;
    case 3: return value < expected;
    case 4: return value > expected;
    default: return false;
  }
}

const handle: Handler = ({ params: [guildId, roleId, action] }, state) => {
  const guild = GUILDS.find((g) => g.id === guildId);
  if (!guild) return notFound("Guild");
  const member = guild.members.find((m) => m.user_id === ME.id);
  if (!member) return fail(403, 50001, "Missing Access");
  const linked = (id: string) => guild.roles.some((role) => role.id === id && role.tags?.guild_connections === null);
  if (!roleId) return ok(Array.from(requirements).filter(([id]) => linked(id)).map(([role_id, groups]) => ({
    role_id,
    rules: groups,
    applications: {
      ...(groups.some((group) => group.some(isGame)) && { [game.application_id]: gameCommerceApplication }),
      ...(groups.some((group) => group.some(isPixel)) && { [application.id]: application }),
    },
  })));
  const groups = requirements.get(roleId);
  if (!groups || !linked(roleId)) return fail(404, 10011, "Unknown Role");
  const { accounts, grants } = mockConnections(state);
  const results = groups.map((group) => group.map((rule) => isGame(rule)
    ? { ...rule, application: gameCommerceApplication, result: grants.some((grant) => grant.application.id === game.application_id && grant.scopes.includes(scopes[0])) }
    : isPixel(rule)
    ? { ...rule, description: Object.values(pixel.application_metadata).find((field) => field.key === rule.connection_metadata_field)?.name,
      application, result: pixelConnected(state) && matchesField(rule, pixel.metadata) }
    : { ...rule, result: accounts.some((account) => account.type === rule.connection_type && account.verified && !account.revoked && matchesField(rule, account.metadata)) }));
  if (action === "eligibility") return ok(results);
  if (action === "assign" && !results.some((group) => group.every((rule) => rule.result))) {
    return fail(403, 50013, "You don't meet the requirements for this role.");
  }
  if (member.roles.includes(roleId) !== (action === "assign")) {
    member.roles = action === "assign" ? [...member.roles, roleId] : member.roles.filter((id) => id !== roleId);
    dispatch("GUILD_MEMBER_UPDATE", { ...member, guild_id: guildId });
  }
  return noContent();
};

export const linkedRolesRoutes: Route[] = [
  { method: "GET", pattern: /^\/applications\/(\d+)\/disclosures$/, matches: (req) => req.params[0] === game.application_id,
    handler: () => ok({ disclosures: [1], all_acked: false }) },
  { method: "POST", pattern: /^\/applications\/(\d+)\/disclosures$/, matches: (req) => req.params[0] === game.application_id,
    handler: () => noContent() },
  { method: "GET", pattern: /^\/oauth2\/authorize$/, matches: (req) => q1(req, "client_id") === game.application_id,
    handler: (req) => q1(req, "connected_account_provider") === provider && q1(req, "integration_type") === "1" && q1(req, "scope") === scopes.join(" ")
      ? ok({ application: gameCommerceApplication, user: { id: ME.id } }) : fail(400, 50035, "Invalid identity consent") },
  { method: "POST", pattern: /^\/oauth2\/authorize$/, matches: (req) => q1(req, "client_id") === game.application_id,
    handler: (req, state) => {
      const { accounts, grants } = mockConnections(state), { body } = req;
      if (!game.identity_connected_account_type || body.connected_account_provider !== provider || body.integration_type !== 1 ||
        body.authorize !== true || body.permissions !== "0" || body.guild_id != null || q1(req, "scope") !== scopes.join(" ") ||
        !accounts.some((a) => a.type === provider && a.verified && !a.revoked)) return fail(403, 50013, "Missing connected account");
      grants.push({ id: "1400000000000081005", application: gameCommerceApplication, scopes });
      dispatch("USER_APPLICATION_IDENTITY_UPDATE", { user_id: ME.id, application_id: game.application_id });
      return ok({ location: "https://discord.com/oauth2/authorized" });
    } },
  { method: "GET", pattern: /^\/users\/@me\/applications\/role-connections$/, handler: (_, state) => ok(pixelConnected(state) ? [pixel] : []) },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/roles\/connections-configurations$/, handler: handle },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/roles\/(\d+)\/connections\/configuration$/, handler: configuration },
  { method: "PUT", pattern: /^\/guilds\/(\d+)\/roles\/(\d+)\/connections\/configuration$/, handler: configuration },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/roles\/(\d+)\/connections\/(eligibility)$/, handler: handle },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/roles\/(\d+)\/connections\/(assign|unassign)$/, handler: handle },
];
