import { ChannelType, type Channel } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { snowflake } from "@/utils/snowflake";

export const Trigger = { Keyword: 1, Spam: 3, Preset: 4, Mention: 5, Profile: 6, App: 8 } as const;
export const Action = { Block: 1, Alert: 2, Timeout: 3, Quarantine: 4 } as const;
export const exemptionLimit = { exempt_roles: 20, exempt_channels: 50 };

export interface AutoModAction {
  type: number;
  metadata?: { custom_message?: string | null; channel_id?: string; duration_seconds?: number; [key: string]: unknown };
  [key: string]: unknown;
}

export interface TriggerMetadata {
  keyword_filter?: string[];
  regex_patterns?: string[];
  allow_list?: string[];
  presets?: number[];
  mention_total_limit?: number;
  mention_raid_protection_enabled?: boolean;
  application_id?: string | null;
  [key: string]: unknown;
}

export interface RuleInput {
  name: string;
  enabled: boolean;
  event_type: number;
  trigger_type: number;
  trigger_metadata: TriggerMetadata;
  actions: AutoModAction[];
  exempt_roles: string[];
  exempt_channels: string[];
}

export interface AutoModRule extends RuleInput {
  id: string;
  guild_id: string;
  creator_id: string;
  [key: string]: unknown;
}

export interface Filter {
  type: typeof Trigger[keyof typeof Trigger];
  name: MessageKey;
  hint: MessageKey;
  actions: number[];
  limit: number;
}

const messageActions = [Action.Block, Action.Alert];
const withTimeout = [...messageActions, Action.Timeout];
export const filters: Filter[] = [
  { type: Trigger.Profile, name: "q1L2v8", hint: "A35LyL", actions: [Action.Quarantine, Action.Alert], limit: 1 },
  { type: Trigger.Mention, name: "pX7i6n", hint: "flhXO4", actions: withTimeout, limit: 1 },
  { type: Trigger.Spam, name: "puF/Os", hint: "jBZSQl", actions: messageActions, limit: 1 },
  { type: Trigger.Preset, name: "LnGhZv", hint: "Drc8ft", actions: messageActions, limit: 1 },
  { type: Trigger.Keyword, name: "ffR2cM", hint: "TzvaeK", actions: withTimeout, limit: 6 },
  { type: Trigger.App, name: "VxE3o6", hint: "kHNeDa", actions: [], limit: 5 },
];

export function ruleFilters(community: boolean, apps: boolean) {
  return filters.filter(({ type }) => (type !== Trigger.Profile || community) && (type !== Trigger.App || apps));
}

const metadata = (type: number, community: boolean): TriggerMetadata => {
  switch (type) {
    case Trigger.Profile: case Trigger.Keyword: return { keyword_filter: [], regex_patterns: [], allow_list: [] };
    case Trigger.Preset: return { allow_list: [], presets: [] };
    case Trigger.Mention: return { mention_total_limit: 20, mention_raid_protection_enabled: community };
    case Trigger.App: return { application_id: null };
    default: return {};
  }
};

export function newRule(filter: Filter, count: number, community: boolean): RuleInput {
  return {
    name: t(filter.name) + (count ? ` ${count + 1}` : ""),
    enabled: true,
    event_type: filter.type === Trigger.Profile ? 2 : 1,
    trigger_type: filter.type,
    trigger_metadata: metadata(filter.type, community),
    actions: filter.actions.slice(0, 1).map((type) => ({ type, metadata: {} })),
    exempt_roles: [],
    exempt_channels: [],
  };
}

export function alertChannel(channel: Channel) {
  return channel.type === ChannelType.GUILD_TEXT || channel.type === ChannelType.GUILD_ANNOUNCEMENT;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isRule(value: unknown, guildId: string): value is AutoModRule {
  if (!record(value) || !snowflake(value.id) || value.guild_id !== guildId || !snowflake(value.creator_id) ||
    typeof value.name !== "string" || typeof value.enabled !== "boolean" || !Number.isInteger(value.event_type) || !Number.isInteger(value.trigger_type) ||
    !Array.isArray(value.exempt_channels) || !value.exempt_channels.every(snowflake) || !Array.isArray(value.exempt_roles) || !value.exempt_roles.every(snowflake) ||
    !Array.isArray(value.actions) || !value.actions.every((a) => record(a) && Number.isInteger(a.type) && (a.metadata == null || record(a.metadata)))) return false;
  for (const { type, metadata } of value.actions) {
    if (type === Action.Block && metadata?.custom_message != null && typeof metadata.custom_message !== "string") return false;
    if (type === Action.Alert && !snowflake(metadata?.channel_id)) return false;
    if (type === Action.Timeout && !Number.isInteger(metadata?.duration_seconds)) return false;
  }
  const meta = value.trigger_metadata;
  if (!record(meta)) return false;
  for (const list of [meta.keyword_filter, meta.regex_patterns, meta.allow_list]) {
    if (list != null && (!Array.isArray(list) || !list.every((item) => typeof item === "string"))) return false;
  }
  if (meta.application_id != null && !snowflake(meta.application_id)) return false;
  return (meta.presets == null || (Array.isArray(meta.presets) && meta.presets.every(Number.isInteger))) &&
    (meta.mention_total_limit == null || Number.isInteger(meta.mention_total_limit)) &&
    (meta.mention_raid_protection_enabled == null || typeof meta.mention_raid_protection_enabled === "boolean");
}

export function splitWords(text: string) {
  return text.split(/[\t\n,]/).map((word) => word.replaceAll(/\s{2,}/g, " ").trim()).filter(Boolean);
}

export const joinWords = (words: string[]) => words.join(", ");

export function sortWords(words: string[]) {
  const plain = (word: string) => word.replaceAll(/[*"']/g, "");
  return [...new Set(words)].sort((a, b) => plain(a).localeCompare(plain(b)));
}

export function wordError(words: string[], limit: number) {
  if (words.length > limit) return t("mee4qd", { limit });
  for (const keyword of words) {
    if (!keyword.trim() || keyword.length > 60) return t("rbRvGe", { keyword, min: 1, max: 60 });
  }
}

function savedWordError(words: string[], limit: number) {
  if (words.length > limit) return wordError(words, limit);
  return wordError(words, limit) && t("4Dxaus");
}

export function regexError(patterns: string[]) {
  if (patterns.length > 10) return t("tDjhF1", { limit: 10 });
  return patterns.some((regex) => !regex.length || regex.length > 260) ? t("hDPEu1") : undefined;
}

export function ruleError(rule: RuleInput, original?: AutoModRule): string | undefined {
  const { name, trigger_type: trigger, trigger_metadata: meta, actions } = rule;
  const filter = filters.find((f) => f.type === trigger);
  if (!filter || rule.event_type !== (trigger === Trigger.Profile ? 2 : 1) || (original && original.trigger_type !== trigger)) return t("mYlo/T");
  if (!name.trim() || name.length > 100) return t("5AO43K");
  if (trigger === Trigger.Keyword || trigger === Trigger.Profile) {
    const { keyword_filter: words = [], regex_patterns: patterns = [] } = meta;
    if (!words.length && !patterns.length) return t("kz2Av3");
    const error = savedWordError(words, 1000) ?? regexError(patterns);
    if (error) return error;
  }
  if (trigger === Trigger.Preset && !meta.presets?.length) return t("CX5Yfc");
  const allowError = savedWordError(meta.allow_list ?? [], trigger === Trigger.Preset ? 1000 : 100);
  if (allowError) return allowError;
  if (trigger === Trigger.Mention) {
    const limit = meta.mention_total_limit;
    if (!limit || !Number.isInteger(limit) || limit < 1 || limit > 50) return t("8Y5zsp", { minimum: 1, maximum: 50 });
  }
  if (trigger === Trigger.App && !meta.application_id) return t("6NbEkN");
  if (!actions.length && trigger !== Trigger.App) return t("t+gj5V");
  const seen = new Set<number>();
  for (const action of actions) {
    if (!filter.actions.includes(action.type)) {
      if (original?.actions.includes(action)) continue;
      return t("mYlo/T");
    }
    if (seen.has(action.type)) return t("mYlo/T");
    seen.add(action.type);
    if (action.type === Action.Alert && !snowflake(action.metadata?.channel_id)) return t("lM1NLh");
    if (action.type === Action.Block && (action.metadata?.custom_message?.length ?? 0) > 300) return t("gDZw7A");
    if (action.type === Action.Timeout) {
      const seconds = action.metadata?.duration_seconds;
      if (!seconds || !Number.isInteger(seconds) || seconds < 1 || seconds > 2419200) return t("k7yo6p");
    }
  }
  for (const key of ["exempt_roles", "exempt_channels"] as const) {
    if (rule[key].length > exemptionLimit[key]) return t("1BlNHb", { max: exemptionLimit[key] });
  }
}
