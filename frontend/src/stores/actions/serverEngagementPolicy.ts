import { ChannelType, type Guild } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";

export const inactivityTimeouts = [60, 300, 900, 1800, 3600];
export const voiceMessagesExperiment = murmurhash3("2026-02_past_vc_activity_messages");
export const summaries = "SUMMARIES_ENABLED_BY_USER";
export const feedOn = "ACTIVITY_FEED_ENABLED_BY_USER";
export const feedOff = "ACTIVITY_FEED_DISABLED_BY_USER";
export const messageSwitches = [
  [1, "+f0bXQ"], [8, "72k7jf"], [2, "2L8NCN"], [4, "NvnW+V"],
  [16, "54n19R"], [32, "IhF5d+"], [512, "IMtHBW"],
] as const;
export const hubSwitches = [
  [1024, "btBTIw", "n3aRYQ"], [2048, "9tlK5J"], [4096, "5xxUI2", "FMGoDB"],
] as const;

export function messageMask(guild: Guild, voice: boolean, hub: boolean) {
  const { features, system_channel_flags = 0 } = guild;
  const products = !features.includes("CREATOR_MONETIZABLE_DISABLED") &&
    (features.includes("CREATOR_MONETIZABLE") || features.includes("CREATOR_MONETIZABLE_PROVISIONAL"));
  return 15 | (products ? 48 : system_channel_flags & 48) | (voice ? 512 : system_channel_flags & 512) | (hub ? 7168 : 0);
}

export function canSetSummaries(guild: Guild) {
  return guild.features.includes("SUMMARIES_ENABLED_GA");
}

export interface EngagementValues {
  system_channel_id: string | null;
  system_channel_flags: number;
  default_message_notifications: number;
  afk_channel_id: string | null;
  afk_timeout: number;
  summaries: boolean;
  activity: boolean;
}

export function memberActivityEnabled(guild: Guild, count = guild.member_count) {
  return guild.features.includes(feedOn) || !guild.features.includes(feedOff) && count != null && count < 10_000;
}

export function engagementValues(guild: Guild): EngagementValues {
  const { features } = guild;
  return {
    system_channel_id: guild.system_channel_id ?? null,
    system_channel_flags: guild.system_channel_flags ?? 0,
    default_message_notifications: guild.default_message_notifications ?? 0,
    afk_channel_id: guild.afk_channel_id ?? null,
    afk_timeout: guild.afk_timeout ?? 300,
    summaries: features.includes(summaries),
    activity: memberActivityEnabled(guild),
  };
}

export type GuildChanges = Partial<EngagementValues>;
export interface EngagementDraft { base: EngagementValues; changes: GuildChanges }

export function editEngagement(guild: Guild, draft: EngagementDraft | undefined, edit: GuildChanges): EngagementDraft | undefined {
  const current = engagementValues(guild);
  const changes = { ...draft?.changes, ...edit };
  const base = { ...current };
  function update<K extends keyof EngagementValues>(key: K) {
    if (draft?.changes[key] !== undefined) base[key] = draft.base[key];
    if (changes[key] === base[key]) delete changes[key];
  }
  for (const key of Object.keys(changes) as (keyof EngagementValues)[]) update(key);
  if (edit.system_channel_id === null) delete changes.system_channel_flags;
  if (edit.afk_channel_id === null) delete changes.afk_timeout;
  if (draft?.changes.system_channel_flags !== undefined) base.system_channel_id = draft.base.system_channel_id;
  if (draft?.changes.afk_timeout !== undefined) base.afk_channel_id = draft.base.afk_channel_id;
  if (Object.keys(changes).length) return { base, changes };
}

export interface WidgetSettings { enabled: boolean; channel_id: string | null }
export function sameWidget(a: WidgetSettings, b: WidgetSettings) {
  return a.enabled === b.enabled && a.channel_id === b.channel_id;
}

const inviteTypes = new Set<number>([
  ChannelType.GUILD_TEXT, ChannelType.GUILD_ANNOUNCEMENT, ChannelType.GUILD_DIRECTORY,
  ChannelType.GUILD_FORUM, ChannelType.GUILD_MEDIA, ChannelType.GUILD_APP,
  ChannelType.GUILD_VOICE, ChannelType.GUILD_STAGE_VOICE,
]);
export function widgetChannelType(type: number) { return inviteTypes.has(type); }

export function validEngagementFields(guild: Guild, fields: Record<string, unknown>, mask: number,
  allowed: (id: string, type: number) => boolean) {
  const { system_channel_flags: flags, default_message_notifications: notifications, afk_timeout: timeout } = fields;
  const system = fields.system_channel_id === undefined ? guild.system_channel_id : fields.system_channel_id;
  const afk = fields.afk_channel_id === undefined ? guild.afk_channel_id : fields.afk_channel_id;
  if (notifications !== undefined && notifications !== 0 && notifications !== 1) return false;
  if (timeout !== undefined && (!afk || typeof timeout !== "number" || !inactivityTimeouts.includes(timeout))) return false;
  if (flags !== undefined && (!system || typeof flags !== "number" || !Number.isInteger(flags) || flags < 0 || flags > 0xffffffff ||
    ((flags ^ (guild.system_channel_flags ?? 0)) & ~mask) !== 0)) return false;
  if ((fields.system_channel_id !== undefined || flags !== undefined) && system !== null &&
    (typeof system !== "string" || !allowed(system, ChannelType.GUILD_TEXT))) return false;
  if ((fields.afk_channel_id !== undefined || timeout !== undefined) && afk !== null &&
    (typeof afk !== "string" || !allowed(afk, ChannelType.GUILD_VOICE))) return false;
  return true;
}
