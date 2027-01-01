import type { ReactNode } from "react";
import { comparison } from "@/discord/roleLinkFields";
import { t, tx, type MessageKey } from "@/i18n";
import { getGuild, getMember, getRole, isUnavailable, useUserStore } from "@/stores";
import { api } from "@/stores/actions/messages";
import { isLurkingGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import type { AvatarUser } from "@/utils/cdn";
import { safeURL } from "@/utils/externalURL";
import { snowflake } from "@/utils/snowflake";
import { roleAppConnection } from "@/views/profile/publicConnection";
import { isAccountText } from "../../utils/isAccountText";

interface Application { id: string; name: string; bot?: AvatarUser & { public_flags?: number } | null; role_connections_verification_url?: string | null }
interface Requirement {
  connection_type: string;
  application_id?: string | null;
  application?: Application | null;
  identity_connected_account_type?: string | null;
  identity_auth_required_scopes?: string[] | null;
  description?: string | null;
  connection_metadata_field?: string | null;
  operator?: number | null;
  value?: string | null;
}
interface Configuration {
  role_id: string;
  rules: Requirement[][];
  applications?: Record<string, Application>;
}
export type Eligibility = (Requirement & { result: boolean })[][];

const providers: Record<string, string> = {
  github: "GitHub", spotify: "Spotify", youtube: "YouTube", twitch: "Twitch", reddit: "Reddit", paypal: "PayPal",
  battlenet: "Battle.net", tiktok: "TikTok", playstation: "PlayStation Network", riotgames: "Riot Games", xbox: "Xbox",
};

export function requirementName(rule: Requirement, applications?: Configuration["applications"]) {
  const type = rule.connection_type;
  if (rule.application_id) {
    const app = rule.application ?? applications?.[rule.application_id];
    return app?.id === rule.application_id && isAccountText(app.name) ? app.name : t("GZa4J0");
  }
  return Object.hasOwn(providers, type) ? providers[type] : type.charAt(0).toUpperCase() + type.slice(1);
}

type Quantity = (count: number) => string;
const plural = (key: MessageKey, name = "count"): Quantity => (count) => t(key, { [name]: count });
const accountAge = plural("TPbtEu", "days");
const quantities: Partial<Record<string, Partial<Record<string, Quantity>>>> = {
  reddit: { created_at: accountAge, total_karma: plural("P2JAEc", "karma"), gold: () => t("+/5TCx"), mod: () => t("9rPbEs") },
  steam: { created_at: accountAge, game_count: plural("H9eLoe"), item_count_tf2: plural("MceZJ6"), item_count_dota2: plural("dMnRar") },
  bluesky: { created_at: accountAge, followers_count: plural("xIdKU8"), statuses_count: plural("dy3+NR") },
  letterboxd: { watches: plural("szM3Fw"), films_in_diary_this_year: plural("6SIEpt") },
  twitter: { created_at: accountAge, verified: () => t("xRygZL"), followers_count: plural("bkajar"), statuses_count: plural("MI7NKi") },
  paypal: { created_at: accountAge, verified: () => t("slSQuB") },
  ebay: { created_at: accountAge, top_rated_seller: () => t("TEEYwa"), positive_feedback_percentage: plural("rl9Vgy", "value"),
    unique_positive_feedback_count: plural("QP5W1R"), unique_negative_feedback_count: plural("6ZFYdK") },
  tiktok: { verified: () => t("uv7ety"), follower_count: plural("qIPDRy"), following_count: plural("zRta4X"), likes_count: plural("ar0WW+") },
};

const wording: Record<"state" | "demand", Partial<Record<number, MessageKey>>> = {
  state: { [comparison.equal]: "H97H4S", [comparison.notEqual]: "D9B/q2", [comparison.less]: "3ru8/N", [comparison.greater]: "wCVDHn" },
  demand: { [comparison.equal]: "0BlpbA", [comparison.notEqual]: "otcpTN", [comparison.less]: "Ef35xs", [comparison.greater]: "8W9OXU" },
};

export function requirementText(rule: Requirement, tone: keyof typeof wording = "state"): ReactNode {
  const { connection_type: type, connection_metadata_field: field, operator, value, description } = rule;
  if (type === "application_identity" || operator == null) return null;
  const step = operator === comparison.less ? -1 : operator === comparison.greater ? 1 : 0;
  if (description != null) return step ? tx("2p7dA3", { description, count: Math.max(0, Number(value) + step) }) : description;
  const quantity = quantities[type]?.[field ?? ""];
  const bank = type === "paypal" && field === "verified" && operator === comparison.equal;
  const key = bank ? tone === "demand" ? "dcSDhW" : "N95b+f" : wording[tone][operator];
  if (!quantity || !key) return null;
  return tx(key, { platformQuantityHook: () => quantity(Math.max(0, Math.round(Number(value)) + step)) });
}

export interface RoleSource { type: string; name: string; bot?: Application["bot"] }

export async function fetchLinkedRoles(guildId: string) {
  const configurations = await api<Configuration[]>("GET", `/guilds/${guildId}/roles/connections-configurations`);
  return new Map(configurations.map(({ role_id, rules, applications }) => {
    const sources = new Map<string, RoleSource>();
    for (const rule of rules.flat()) {
      const { connection_type: type, application_id: id } = rule;
      sources.set(`${type}:${id ?? ""}`, { type, name: requirementName(rule, applications), bot: id ? applications?.[id]?.bot : null });
    }
    return [role_id, [...sources.values()]];
  }));
}

export function requirementCards(groups: Eligibility) {
  const cards = new Map<string, { key: string; rules: Eligibility[number]; passed: boolean }>();
  for (const rule of groups.flat()) {
    const key = `${rule.connection_type}:${rule.application_id ?? ""}`;
    const card = cards.get(key) ?? { key, rules: [], passed: true };
    card.rules.push(rule);
    card.passed &&= rule.result;
    cards.set(key, card);
  }
  return [...cards.values()].sort((a, b) => Number(a.passed) - Number(b.passed));
}

function validRule(rule: Eligibility[number][number]) {
  if (typeof rule?.result !== "boolean" || !isAccountText(rule.connection_type)) return false;
  if (rule.description != null && typeof rule.description !== "string" ||
      rule.connection_metadata_field != null && typeof rule.connection_metadata_field !== "string") return false;
  if (rule.application_id == null) return rule.connection_type !== "application" && rule.connection_type !== "application_identity" && rule.application == null;
  return snowflake(rule.application_id) && (rule.application == null ||
    rule.application.id === rule.application_id && isAccountText(rule.application.name));
}

export async function checkEligibility(guildId: string, roleId: string) {
  const groups = await api<Eligibility>("GET", `/guilds/${guildId}/roles/${roleId}/connections/eligibility`);
  if (!Array.isArray(groups) || !groups.length || !groups.every((group) => Array.isArray(group) && group.length && group.every(validRule))) {
    throw new Error("Discord returned incomplete role requirements.");
  }
  return groups;
}

export function meetsRequirements(groups: Eligibility) {
  return groups.some((group) => group.length > 0 && group.every((rule) => rule.result === true));
}

export interface RoleApplication {
  id: string;
  first: Requirement;
  passed: boolean;
  verificationURL?: URL;
}

export function roleApplications(groups: Eligibility) {
  const apps = new Map<string, RoleApplication>();
  for (const group of groups) for (const rule of group) {
    const id = rule.application_id;
    if (rule.connection_type !== "application" || !snowflake(id)) continue;
    let app = apps.get(id);
    if (!app) {
      app = { id, first: rule, passed: true };
      apps.set(id, app);
    }
    app.passed &&= rule.result === true;
    const raw = rule.application?.role_connections_verification_url;
    if (!app.verificationURL && rule.application?.id === id && typeof raw === "string" && /^https:\/\//i.test(raw)) {
      const url = safeURL(raw);
      if (url && !url.username && !url.password) app.verificationURL = url;
    }
  }
  return apps;
}

export interface RoleSession {
  currentUserId: string | null;
  authSession: { hash: string } | null;
  generation: number;
}

export function roleSession(): RoleSession {
  const { currentUserId, authSession } = useUserStore.getState();
  return { currentUserId, authSession, generation: useLurkingStore.getState().generation };
}

export function assertRoleAccess(session: RoleSession, guildId: string, roleId: string, held: boolean) {
  const { currentUserId, authSession } = useUserStore.getState();
  const gateway = useLurkingStore.getState();
  if (!currentUserId || !authSession || session.currentUserId !== currentUserId || session.authSession !== authSession ||
    !gateway.connected || session.generation !== gateway.generation) {
    throw new Error("Your Discord session changed.");
  }
  const member = getMember(guildId, currentUserId);
  if (!member || !getGuild(guildId) || isLurkingGuild(guildId) || isUnavailable(guildId) ||
    getRole(guildId, roleId)?.tags?.guild_connections !== null || member.roles.includes(roleId) !== held) {
    throw new Error("This role is no longer available.");
  }
  return currentUserId;
}

export async function fetchRoleAppConnection(session: RoleSession, guildId: string, roleId: string, app: RoleApplication) {
  if (!app.passed) return;
  const account = assertRoleAccess(session, guildId, roleId, false);
  const rows = await api<unknown>("GET", "/users/@me/applications/role-connections");
  assertRoleAccess(session, guildId, roleId, false);
  if (!Array.isArray(rows)) throw new Error("Invalid role connections.");
  for (const row of rows) {
    const connection = roleAppConnection(row);
    if (connection?.application.id !== app.id || connection.revoked ||
      connection.application_id != null && connection.application_id !== app.id ||
      connection.user_id != null && connection.user_id !== account) continue;
    return connection;
  }
}

export async function changeLinkedRole(session: RoleSession, guildId: string, roleId: string, action: "assign" | "unassign") {
  assertRoleAccess(session, guildId, roleId, action === "unassign");
  await api<void>("POST", `/guilds/${guildId}/roles/${roleId}/connections/${action}`);
}
