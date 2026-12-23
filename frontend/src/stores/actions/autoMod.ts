import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { Permissions } from "@/utils/permissions";
import { murmurhash3 } from "@/utils/murmurhash";
import { snowflake } from "@/utils/snowflake";
import { getChannel } from "../channel";
import { getGuild, getRole, isUnavailable } from "../guild";
import { can } from "../permission";
import { getCurrentUserId } from "../user";
import { getGuildExperimentBucket } from "../experiments";
import { Action, Trigger, alertChannel, isRule, ruleError, sortWords, type AutoModRule, type RuleInput } from "./autoModRules";
import { showConjureApps } from "./guildIntegrations";
import { DiscordAPIError, api } from "./messages";

function requireAccess(guildId: string, rule?: AutoModRule) {
  const guild = getGuild(guildId);
  if (!guild || !getCurrentUserId() || isUnavailable(guildId) || !can(Permissions.MANAGE_GUILD, guild) ||
    (rule && (rule.guild_id !== guildId || !snowflake(rule.id)))) throw new Error(t("RW4lJz"));
  return guild;
}

const appRules = murmurhash3("2026-09-automod-application-rules");

export function appRulesEnabled(guildId: string) {
  return getGuildExperimentBucket(guildId, appRules) === 1 || showConjureApps(guildId);
}

const path = (guildId: string) => `/guilds/${guildId}/auto-moderation/rules`;

export async function fetchAutoModRules(guildId: string): Promise<AutoModRule[]> {
  requireAccess(guildId);
  const rules = await api<unknown>("GET", path(guildId));
  requireAccess(guildId);
  if (!Array.isArray(rules) || !rules.every((rule) => isRule(rule, guildId))) throw new Error(t("4sILBU"));
  return rules;
}

export function canAlert(guildId: string, channel: Channel | undefined) {
  return channel?.guild_id === guildId && alertChannel(channel) && can(Permissions.VIEW_CHANNEL, channel);
}

function checkChanges(guildId: string, draft: RuleInput, original?: AutoModRule) {
  const error = ruleError(draft, original);
  if (error) throw new Error(error);
  if (draft.actions !== original?.actions) {
    if ((draft.actions.some((a) => a.type === Action.Timeout) || original?.actions.some((a) => a.type === Action.Timeout)) &&
      !can(Permissions.MODERATE_MEMBERS, getGuild(guildId))) throw new Error(t("wx6Vb9"));
    for (const action of draft.actions) {
      if (action.type === Action.Alert && !canAlert(guildId, getChannel(action.metadata?.channel_id))) throw new Error(t("XpUuoU"));
    }
  }
  for (const id of draft.exempt_roles) {
    if (!original?.exempt_roles.includes(id) && (id === guildId || !getRole(guildId, id))) throw new Error(t("RW4lJz"));
  }
  for (const id of draft.exempt_channels) {
    if (original?.exempt_channels.includes(id)) continue;
    const channel = getChannel(id);
    if (channel?.guild_id !== guildId || !can(Permissions.VIEW_CHANNEL, channel)) throw new Error(t("XpUuoU"));
  }
}

async function writeRule(guildId: string, body: Partial<RuleInput>, original?: AutoModRule) {
  const result = original ? await api<unknown>("PATCH", `${path(guildId)}/${original.id}`, body) : await api<unknown>("POST", path(guildId), body);
  requireAccess(guildId);
  if (!isRule(result, guildId) || (original && result.id !== original.id) || result.trigger_type !== (original ?? body).trigger_type) {
    throw new Error(t("4sILBU"));
  }
  return result;
}

function sorted(draft: RuleInput, original?: AutoModRule): RuleInput {
  const { trigger_type: type, trigger_metadata: meta } = draft;
  if (meta === original?.trigger_metadata || (type !== Trigger.Keyword && type !== Trigger.Preset)) return draft;
  const { keyword_filter: words, allow_list: allowed } = meta;
  return { ...draft, trigger_metadata: { ...meta, ...(words && { keyword_filter: sortWords(words) }), ...(allowed && { allow_list: sortWords(allowed) }) } };
}

export async function saveAutoModRule(guildId: string, input: RuleInput, original?: AutoModRule) {
  requireAccess(guildId, original);
  const draft = sorted(input, original);
  checkChanges(guildId, draft, original);
  const body: Partial<RuleInput> = {};
  if (!original) {
    body.event_type = draft.event_type;
    body.trigger_type = draft.trigger_type;
  }
  if (draft.name !== original?.name) body.name = draft.name.trim();
  if (draft.enabled !== original?.enabled) body.enabled = draft.enabled;
  if (draft.actions !== original?.actions) body.actions = draft.actions;
  if (draft.trigger_metadata !== original?.trigger_metadata) body.trigger_metadata = draft.trigger_metadata;
  if (draft.exempt_roles !== original?.exempt_roles) body.exempt_roles = draft.exempt_roles;
  if (draft.exempt_channels !== original?.exempt_channels) body.exempt_channels = draft.exempt_channels;
  if (original && !Object.keys(body).length) return original;
  return writeRule(guildId, body, original);
}

export async function deleteAutoModRule(guildId: string, rule: AutoModRule) {
  const guild = requireAccess(guildId, rule);
  if (rule.trigger_type === Trigger.Mention && guild.features.includes("COMMUNITY")) throw new Error(t("XMdBLw"));
  await api<void>("DELETE", `${path(guildId)}/${rule.id}`);
  requireAccess(guildId);
}

export interface RegexError {
  pattern?: string;
  message: string;
  offset?: number;
  length?: number;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function regexErrors(errors: unknown): RegexError[] {
  const patterns = record(errors) && record(errors.trigger_metadata) ? errors.trigger_metadata.regex_patterns : undefined;
  if (!record(patterns)) return [];
  return Object.entries(patterns).map(([pattern, value]) => {
    const list = pattern === "_errors" ? value : record(value) ? value._errors : undefined;
    const first: unknown = Array.isArray(list) ? list[0] : undefined;
    const message = record(first) && typeof first.message === "string" ? first.message : t("hDPEu1");
    if (pattern === "_errors" || !record(value)) return { message };
    const { description, erroring_character_offset: offset, erroring_character_length: length } = value;
    return { pattern, message: typeof description === "string" ? description : message,
      offset: typeof offset === "number" ? offset : undefined, length: typeof length === "number" ? length : undefined };
  });
}

export async function checkRegexPatterns(guildId: string, draft: RuleInput, patterns: string[]): Promise<RegexError[]> {
  if (!patterns.length) return [];
  requireAccess(guildId);
  try {
    await api<unknown>("POST", `${path(guildId)}/validate`, { ...draft, guild_id: guildId,
      trigger_metadata: { ...draft.trigger_metadata, regex_patterns: patterns } });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    return regexErrors(error.body.errors);
  }
  return [];
}

export function autoModFailure(error: unknown) {
  if (!(error instanceof DiscordAPIError)) return error instanceof Error ? error.message : t("fEptJP");
  if (error.code === 50035 && regexErrors(error.body.errors).length) return t("hDPEu1");
  return fieldError(error.body.errors) ?? error.message;
}

function fieldError(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return;
  if ("message" in value && typeof value.message === "string") return value.message;
  for (const entry of Object.values(value)) {
    const message = fieldError(entry);
    if (message) return message;
  }
}
