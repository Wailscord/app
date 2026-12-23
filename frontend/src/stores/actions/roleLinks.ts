import { linkKey, MAX_LINK_REQUIREMENTS, roleRequirements, sameRequirement, sameRules, type LinkRules, type RoleRequirement } from "@/discord/roleConnections";
import { comparison, linkFields, linkProviders, type LinkField } from "@/discord/roleLinkFields";
import type { Role, User } from "@/discord/types";
import { t } from "@/i18n";
import { murmurhash3 } from "@/utils/murmurhash";
import { snowflake } from "@/utils/snowflake";
import { emit } from "../dispatcher";
import { getGuildExperimentBucket } from "../experiments";
import { getGuild, getRole } from "../guild";
import { getMembers } from "../member";
import { getRolePreview } from "../rolePreview";
import { canManageIntegrations, fetchGuildIntegrations, publicApplications } from "./guildIntegrations";
import { privatePanelSession, type PrivatePanelSession } from "./privatePanelSession";
import { refreshRoleCounts, roleMemberIds } from "./roleMembers";
import { linkedRole } from "./rolePolicy";
import { getRoleAccess } from "./roles";

export interface LinkApplication {
  rule: RoleRequirement;
  name: string;
  description?: string | null;
  bot?: User | null;
  fields: LinkField[];
}
const identityExperiment = murmurhash3("2026-04_application_identity_linked_roles");

async function claimedGames(session: PrivatePanelSession, guildId: string) {
  const ids = getGuild(guildId)?.game_application_ids;
  if (!Array.isArray(ids) || !ids.length || !ids.every(snowflake)) return [];
  if (getGuildExperimentBucket(guildId, identityExperiment) !== 1) {
    const gates = await session.request<{ application_identity_linked_roles_enabled?: boolean }>("GET", `/guilds/${guildId}/config-gates`);
    session.assertCurrent();
    if (gates?.application_identity_linked_roles_enabled !== true) return [];
  }
  return (await publicApplications(session, ids)).values();
}

async function applications(session: PrivatePanelSession, guildId: string) {
  const [integrations, games] = await Promise.all([
    canManageIntegrations(guildId) ? fetchGuildIntegrations(guildId, () => { session.assertCurrent(); return true; }) : undefined,
    claimedGames(session, guildId),
  ]);
  session.assertCurrent();
  const apps = new Map<string, LinkApplication>();
  if (integrations) for (const { application, role_connections_metadata } of integrations.apps.values()) {
    const { id, name, description, bot, role_connections_verification_url: url } = application;
    if (!bot || typeof url !== "string" || !url.startsWith("https://")) continue;
    const rule = { connection_type: "application", application_id: id };
    apps.set(linkKey(rule), { rule, name, bot, description, fields: linkFields("application", role_connections_metadata) });
  }
  for (const { id, name, bot, description } of games) {
    const rule = { connection_type: "application_identity", application_id: id };
    apps.set(linkKey(rule), { rule, name, bot, description, fields: [] });
  }
  return apps;
}

function checkRole(guildId: string, role: Role) {
  if (getRole(guildId, role.id) !== role || !getRoleAccess(guildId)?.canEdit(role) || getRolePreview(guildId)) {
    throw new DOMException("Role changed", "AbortError");
  }
}

export async function putRoleLinks(session: PrivatePanelSession, guildId: string, role: Role, rules: LinkRules, check?: () => void) {
  const result = await session.request("PUT", `/guilds/${guildId}/roles/${role.id}/connections/configuration`, rules, undefined, () => {
    checkRole(guildId, role);
    check?.();
  });
  session.assertCurrent();
  if (!sameRules(roleRequirements(result), rules)) throw new Error(t("4sILBU"));
  if (getRole(guildId, role.id) === role && linkedRole(role) !== !!rules.length) {
    const tags = { ...role.tags };
    if (rules.length) tags.guild_connections = null;
    else delete tags.guild_connections;
    emit("GUILD_ROLE_UPDATE", { guild_id: guildId, role: { ...role, tags, managed: role.managed && !!rules.length } });
  }
}

function validateChange(before: RoleRequirement[], next: RoleRequirement[], apps: Map<string, LinkApplication>) {
  const ids = new Set(before.map(linkKey));
  const adding = next.some((rule) => !ids.has(linkKey(rule)));
  if (adding && new Set(next.map(linkKey)).size > MAX_LINK_REQUIREMENTS) throw new Error(t("4P+Xgt"));
  const seen = new Set<string>();
  for (const rule of next) {
    const key = linkKey(rule);
    const field = rule.connection_metadata_field;
    const item = `${key}:${field ?? ""}`;
    if (seen.has(item)) throw new Error(t("4P+Xgt"));
    seen.add(item);
    if (before.some((old) => sameRequirement(old, rule))) continue;
    const app = apps.get(key);
    if (rule.identity_connected_account_type || rule.identity_auth_required_scopes ||
        (!app && !linkProviders.includes(rule.connection_type) && !ids.has(key))) throw new Error(t("RW4lJz"));
    if (!field) continue;
    const spec = (app?.fields ?? linkFields(rule.connection_type)).find((candidate) => candidate.key === field);
    const value = Number(rule.value);
    if (!spec || rule.operator !== spec.operator || !/^-?\d+$/.test(rule.value ?? "") || !Number.isSafeInteger(value) ||
        (spec.toggle && rule.value !== "1") || (spec.operator === comparison.greater && value < 0) ||
        (spec.operator === comparison.less && value < 1)) throw new Error(t("4P+Xgt"));
  }
  return adding;
}

export async function reviewRoleLinks(guildId: string, role: Role, mounted: () => boolean) {
  const session = privatePanelSession(() => mounted() && !getRolePreview(guildId) && !!getRoleAccess(guildId));
  const url = `/guilds/${guildId}/roles/${role.id}/connections/configuration`;
  session.assertCurrent();
  checkRole(guildId, role);
  const [response, apps] = await Promise.all([session.request("GET", url), applications(session, guildId)]);
  session.assertCurrent();
  checkRole(guildId, role);
  const original = roleRequirements(response);
  if (!original || linkedRole(role) && !original.length) throw new Error(t("4sILBU"));
  async function save(draft: LinkRules) {
    session.assertCurrent();
    checkRole(guildId, role);
    const rules = roleRequirements(draft);
    if (!rules || !original) throw new Error(t("4P+Xgt"));
    if (sameRules(original, rules)) return;
    const before = original.flat(), next = rules.flat();
    const adding = validateChange(before, next, apps);
    const check = () => {
      if (adding && getMembers(guildId).some((m) => m.roles.includes(role.id))) throw new Error(t("2aFeef"));
    };
    check();
    const appChanged = next.some((rule) => rule.application_id && !before.some((old) => sameRequirement(old, rule)));
    const [live, ids, latest] = await Promise.all([session.request("GET", url),
      adding ? roleMemberIds(session, guildId, role.id) : undefined, appChanged ? applications(session, guildId) : undefined]);
    session.assertCurrent();
    if (!sameRules(roleRequirements(live), original)) throw new Error(t("iLdiqY"));
    if (ids?.length) throw new Error(t("2aFeef"));
    if (latest) validateChange(before, next, latest);
    await putRoleLinks(session, guildId, role, rules, check);
    void refreshRoleCounts(guildId, role.id).catch(() => undefined);
  }
  return { role, original, apps, save };
}

export type ReviewedLinks = Awaited<ReturnType<typeof reviewRoleLinks>>;
