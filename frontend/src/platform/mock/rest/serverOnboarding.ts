import type { Connection } from "@/views/guilds/onboarding";
import type { PromptDraft } from "@/stores/actions/serverOnboardingPrompts";
import { hasPermission, Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { dispatch } from "../emitter";
import { G, type GuildFixture } from "../fixtures/guilds";
import { guildPermissions } from "../permissions";
import type { MockState } from "../state";
import { fail, isRecord, ok, type Route } from "./core";
import { managedGuild } from "./serverAccess";

const scenario = new URLSearchParams(globalThis.location?.search).get("serverOnboarding");
const application = { id: "1520000000000000123", name: "Lounge Arcade", icon: null };
const config = new WeakMap<MockState, Map<string, Settings>>();
interface Settings extends PromptDraft { enabled: boolean; guild_id: string; connections: Connection[] }

export function onboardingSettings(state: MockState, id: string, initialPrompts: PromptDraft["prompts"]) {
  let servers = config.get(state);
  if (!servers) { servers = new Map(); config.set(state, servers); }
  let settings = servers.get(id);
  if (!settings) {
    const lounge = id === G.lounge.id;
    settings = { guild_id: id, enabled: lounge && G.lounge.properties.features.includes("GUILD_ONBOARDING"),
      mode: scenario === "advanced" ? 1 : 0, prompts: lounge ? initialPrompts : [],
      default_channel_ids: lounge ? [G.lounge.ch.rules, G.lounge.ch.general] : [],
      connections: scenario === "connections" && lounge ? [{ connection_type: 1, provider_id: "steam" }] : [] };
    servers.set(id, settings);
  }
  return settings;
}

function editor(id: string) {
  const guild = managedGuild(id);
  return guild?.properties.features.includes("COMMUNITY") && hasPermission(guildPermissions(guild), Permissions.MANAGE_ROLES) ? guild : undefined;
}

function valid(guild: GuildFixture, body: Record<string, unknown>) {
  if (!Object.keys(body).length || Object.keys(body).some((field) => !["enabled", "mode", "default_channel_ids", "prompts", "connections"].includes(field))) return false;
  if ("enabled" in body && typeof body.enabled !== "boolean" || "mode" in body && body.mode !== 0 && body.mode !== 1) return false;
  const ids = (value: unknown) => Array.isArray(value) && value.every((id) => guild.channels.some((channel) => id === channel.id));
  if ("default_channel_ids" in body && !ids(body.default_channel_ids)) return false;
  if ("connections" in body && (scenario !== "connections" || !Array.isArray(body.connections) || body.connections.length > 10 ||
    body.connections.some((row) => row?.connection_type === 0 ? row.application_id !== application.id : row?.connection_type !== 1 || !row.provider_id))) return false;
  if ("prompts" in body) {
    if (!Array.isArray(body.prompts) || body.prompts.filter((item) => item?.in_onboarding).length > 4) return false;
    for (const prompt of body.prompts) {
      if (!isRecord(prompt) || !snowflake(prompt.id) || !prompt.title || !Array.isArray(prompt.options) || !prompt.options.length) return false;
      for (const option of prompt.options) {
        if (!isRecord(option) || !snowflake(option.id) || !option.title || !ids(option.channel_ids ?? [])) return false;
        if (option.role_ids != null && (!Array.isArray(option.role_ids) || option.role_ids.some((id) =>
          !guild.roles.some((role) => role.id === id && !role.managed && id !== guild.id)))) return false;
      }
    }
  }
  return true;
}

const denied = () => fail(403, 50013, "Missing permissions");
export const serverOnboardingRoutes: Route[] = [
  { method: "GET", pattern: /^\/guilds\/(\d+)\/top-read-channels$/, handler: ({ params: [id] }) => {
    const guild = editor(id);
    return guild ? ok(guild.channels.filter((c) => c.type === 0 || c.type === 5).slice(0, 5).map((c) => c.id)) : denied();
  } },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/onboarding\/allowed-applications$/, handler: ({ params: [id] }) =>
    scenario === "connections" && editor(id) ? ok({ application_ids: [application.id] }) : denied() },
  { method: "GET", pattern: /^\/applications\/(\d+)\/public$/, matches: ({ params: [id] }) => scenario === "connections" && id === application.id,
    handler: () => ok(application) },
  { method: "PUT", pattern: /^\/guilds\/(\d+)\/onboarding$/, handler: ({ params: [id], body }, state) => {
    const guild = editor(id);
    if (!guild) return denied();
    const settings = config.get(state)?.get(id);
    if (!settings || !valid(guild, body)) return fail(400, 50035, "Invalid onboarding settings");
    if (scenario === "error") return fail(503, 0, "Unavailable");
    Object.assign(settings, body);
    const features = new Set(guild.properties.features);
    if (settings.enabled) {
      features.add("GUILD_ONBOARDING");
      features.add("GUILD_ONBOARDING_EVER_ENABLED");
    } else features.delete("GUILD_ONBOARDING");
    if (settings.prompts.some((prompt) => !prompt.disabled && prompt.in_onboarding)) features.add("GUILD_ONBOARDING_HAS_PROMPTS");
    else features.delete("GUILD_ONBOARDING_HAS_PROMPTS");
    guild.properties.features = [...features];
    dispatch("GUILD_UPDATE", { id, features: guild.properties.features });
    return ok({ ...settings });
  } },
];
