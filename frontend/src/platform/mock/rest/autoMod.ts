import { Action, Trigger, alertChannel, filters, isRule, ruleError, type AutoModRule } from "@/stores/actions/autoModRules";
import { computeFromInputs } from "@/stores/permission";
import { hasPermission, Permissions } from "@/utils/permissions";
import { G, GUILDS, type GuildFixture } from "../fixtures/guilds";
import { ME } from "../fixtures/users";
import { sf } from "../util";
import { fail, isRecord, noContent, notFound, ok, type Req, type Route } from "./core";

const rules = new WeakMap<GuildFixture, AutoModRule[]>();
let sequence = 0;
rules.set(G.homelab, [{
  id: sf(Date.UTC(2025, 6, 12)), guild_id: G.homelab.id, creator_id: ME.id,
  name: "Block giveaway spam", event_type: 1, trigger_type: Trigger.Keyword, enabled: true,
  trigger_metadata: { keyword_filter: ["free nitro", "claim your prize"], regex_patterns: [], allow_list: [] },
  actions: [{ type: Action.Block }, { type: Action.Alert, metadata: { channel_id: G.homelab.ch.alerts } }],
  exempt_roles: [G.homelab.role.Staff], exempt_channels: [],
}]);

const denied = () => fail(403, 50013, "Missing Permissions");
const invalid = (message = "Invalid AutoMod rule") => fail(400, 50035, message);

function handle({ method, params: [guildId, ruleId], body }: Req) {
  const guild = GUILDS.find((g) => g.id === guildId);
  if (!guild) return notFound("Guild");
  const member = guild.members.find((m) => m.user_id === ME.id);
  const permissions = computeFromInputs({
    guild: guild.properties, member, roles: new Map(guild.roles.map((r) => [r.id, r])), overwrites: [],
    userId: ME.id, currentUserId: ME.id, currentUserMfa: ME.mfa_enabled === true, currentUserIsGuest: ((member?.flags ?? 0) & 16) !== 0,
  });
  if (!hasPermission(permissions, Permissions.MANAGE_GUILD)) return denied();
  const list = rules.get(guild) ?? [];
  if (method === "GET") return ok(list);
  const index = list.findIndex((r) => r.id === ruleId);
  const current = list[index];
  if (ruleId && !current) return notFound("AutoMod Rule");
  if (method === "DELETE") {
    if (current.trigger_type === Trigger.Mention && guild.properties.features.includes("COMMUNITY")) return invalid();
    list.splice(index, 1);
    return noContent();
  }
  if (current && ("trigger_type" in body || "event_type" in body)) return invalid();
  const rule = {
    ...current, ...body, id: ruleId ?? sf(Date.now(), ++sequence), guild_id: guildId, creator_id: current?.creator_id ?? ME.id,
  };
  if (!isRule(rule, guildId)) return invalid();
  const error = ruleError(rule, current);
  if (error) return invalid(error);
  if (rule.actions.some((a) => a.type === Action.Timeout) && body.actions && !hasPermission(permissions, Permissions.MODERATE_MEMBERS)) return denied();
  if (rule.actions.some((a) => a.type === Action.Alert && !guild.channels.some((c) => c.id === a.metadata?.channel_id && alertChannel(c))) ||
    rule.exempt_channels.some((id) => !guild.channels.some((c) => c.id === id)) ||
    rule.exempt_roles.some((id) => id === guildId || !guild.roles.some((r) => r.id === id))) return invalid();
  if (current) list[index] = rule;
  else {
    const filter = filters.find((f) => f.type === rule.trigger_type);
    if (!filter || list.filter((r) => r.trigger_type === filter.type).length >= filter.limit) return invalid("Maximum number of rules reached");
    list.push(rule);
    rules.set(guild, list);
  }
  return ok(rule);
}

function validate({ body }: Req) {
  const metadata = isRecord(body.trigger_metadata) ? body.trigger_metadata : {};
  const patterns = Array.isArray(metadata.regex_patterns) ? metadata.regex_patterns : [];
  const errors: Record<string, unknown> = {};
  for (const pattern of patterns) {
    try { new RegExp(String(pattern)); }
    catch { errors[String(pattern)] = { _errors: [{ code: "AUTO_MODERATION_INVALID_REGEX", message: "Regex pattern is invalid" }] }; }
  }
  if (!Object.keys(errors).length) return ok({ ...body });
  return { status: 400, body: { code: 50035, message: "Invalid Form Body", errors: { trigger_metadata: { regex_patterns: errors } } } };
}

const collection = /^\/guilds\/(\d+)\/auto-moderation\/rules$/;
const item = /^\/guilds\/(\d+)\/auto-moderation\/rules\/(\d+)$/;
export const autoModRoutes: Route[] = [
  { method: "GET", pattern: collection, handler: handle },
  { method: "POST", pattern: collection, handler: handle },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/auto-moderation\/rules\/validate$/, handler: validate },
  { method: "PATCH", pattern: item, handler: handle },
  { method: "DELETE", pattern: item, handler: handle },
];
