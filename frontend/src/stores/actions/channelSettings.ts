import { ChannelType, type Channel, type Guild, type ThreadMetadata } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions, restrictedLevel } from "@/utils/permissions";
import { summaries } from "./serverEngagementPolicy";
import type { ChannelAppSelection } from "./appChannels";
import type { VoiceAppSelection } from "./voiceApps";
import { HIDE_MEDIA_DOWNLOAD_OPTIONS, isAgeRestrictedChannel, isForumLike, isSpoilerChannel, isThread, isVoiceChannel, SPOILER_CHANNEL } from "../channel";
import { forumDefaults, GAME_INVITES, REQUIRE_TAG, requiresTag } from "../forum";

export const MANAGE_CHANNEL = Permissions.VIEW_CHANNEL | Permissions.MANAGE_CHANNELS;
export const voiceThreadExperiment = murmurhash3("2022-07_voice_in_threads");
export const THREAD_ARCHIVE_OPTIONS = [
  { minutes: 60, label: "cs8A1c" },
  { minutes: 1440, label: "zFKbrF" },
  { minutes: 4320, label: "TmPIZX" },
  { minutes: 10080, label: "/7i2el" },
] as const;

export function managePermission(channel: Channel) {
  return isThread(channel) ? Permissions.VIEW_CHANNEL | Permissions.MANAGE_THREADS : MANAGE_CHANNEL;
}

export type NewChannelType = typeof ChannelType[
  "GUILD_TEXT" | "GUILD_VOICE" | "GUILD_CATEGORY" | "GUILD_FORUM" | "GUILD_MEDIA" |
  "GUILD_ANNOUNCEMENT" | "GUILD_STORE" | "GUILD_STAGE_VOICE" | "GUILD_APP"
];

export function privateAccess(type: NewChannelType): bigint {
  return type === ChannelType.GUILD_VOICE || type === ChannelType.GUILD_CATEGORY
    ? Permissions.VIEW_CHANNEL | Permissions.CONNECT
    : Permissions.VIEW_CHANNEL;
}

export type ChannelDraft = Partial<Pick<Channel,
  "bitrate" | "user_limit" | "video_quality_mode" | "rtc_region" |
  "rate_limit_per_user" | "default_thread_rate_limit_per_user" | "default_auto_archive_duration" | "nsfw" |
  "default_forum_layout" | "default_sort_order" | "default_tag_setting" | "default_reaction_emoji"
>> & Partial<Pick<ThreadMetadata, "auto_archive_duration" | "invitable">> & {
  name?: string;
  topic?: string;
  template?: string;
  news?: boolean;
  showSummaries?: boolean;
  showMedia?: boolean;
  spoiler?: boolean;
  requireTag?: boolean;
  tagOrder?: string[];
  application?: ChannelAppSelection;
  voiceApp?: VoiceAppSelection;
};

function orderedTags(channel: Channel, order?: string[]) {
  const available = channel.available_tags ?? [];
  if (!order || order.every((id, i) => available[i]?.id === id)) return available;
  const remaining = new Map(available.map((tag) => [tag.id, tag]));
  const tags = [];
  for (const id of order) {
    const tag = remaining.get(id);
    if (!tag) continue;
    tags.push(tag);
    remaining.delete(id);
  }
  tags.push(...remaining.values());
  return tags;
}

const bitrateCaps = [96_000, 128_000, 256_000, 384_000];
type VoiceGuild = Pick<Guild, "id" | "features" | "premium_tier">;
type SettingsGuild = VoiceGuild & Partial<Pick<Guild, "rules_channel_id" | "public_updates_channel_id" | "nsfw_level" | "owner_configured_content_level">>;

function voiceSettings(channel: Channel, guild: VoiceGuild | undefined, voiceThreads: boolean, draft: ChannelDraft, patch: Partial<Channel>) {
  if (!guild || channel.guild_id !== guild.id) return;
  const thread = channel.type === ChannelType.PUBLIC_THREAD || channel.type === ChannelType.PRIVATE_THREAD;
  if (!isVoiceChannel(channel) && !(thread && voiceThreads)) return;
  const stage = channel.type === ChannelType.GUILD_STAGE_VOICE;
  const tier = guild.features.includes("VIP_REGIONS") ? 3 : guild.premium_tier ?? 0;
  const maxBitrate = stage ? 64_000 : bitrateCaps[tier] ?? bitrateCaps[0];
  const maxUsers = stage ? 10_000 : 99;
  const bitrate = draft.bitrate ?? channel.bitrate ?? 64_000;
  const limit = draft.user_limit ?? channel.user_limit ?? 0;
  const quality = draft.video_quality_mode ?? channel.video_quality_mode ?? 1;
  const region = !stage && draft.rtc_region !== undefined ? draft.rtc_region : channel.rtc_region ?? null;

  if (bitrate !== (channel.bitrate ?? 64_000)) patch.bitrate = bitrate;
  if (limit !== (channel.user_limit ?? 0)) patch.user_limit = limit;
  if (quality !== (channel.video_quality_mode ?? 1)) patch.video_quality_mode = quality;
  if (region !== (channel.rtc_region ?? null)) patch.rtc_region = region;
  const valid = (patch.bitrate === undefined || bitrate >= 8000 && bitrate <= maxBitrate && bitrate % 1000 === 0)
    && (patch.user_limit === undefined || Number.isInteger(limit) && limit >= 0 && limit <= maxUsers)
    && (patch.video_quality_mode === undefined || quality === 1 || quality === 2)
    && (patch.rtc_region == null || /^[\w-]{1,64}$/.test(patch.rtc_region));
  return { guildId: guild.id, stage, maxBitrate, maxUsers, bitrate: Math.min(bitrate, maxBitrate),
    limit: Math.min(limit, maxUsers), quality, region, valid };
}

export function channelSettingsForm(channel: Channel, draft: ChannelDraft, parent?: Channel, guild?: SettingsGuild, voiceThreads = false, staff = false) {
  const thread = isThread(channel);
  const metadata = channel.thread_metadata;
  const category = channel.type === ChannelType.GUILD_CATEGORY;
  const forum = isForumLike(channel);
  const post = thread && parent != null && isForumLike(parent);
  const announcement = channel.type === ChannelType.GUILD_ANNOUNCEMENT;
  const hasTopic = forum || announcement || channel.type === ChannelType.GUILD_TEXT || channel.type === ChannelType.GUILD_APP;
  const hasAgeRestriction = hasTopic || isVoiceChannel(channel);
  const hasSlowmode = (hasAgeRestriction && !(draft.news ?? announcement)) || thread;
  const hasArchive = (thread ? metadata != null : hasTopic) &&
    (((thread ? parent?.flags : channel.flags) ?? 0) & GAME_INVITES) === 0;
  const hasInvitable = channel.type === ChannelType.PRIVATE_THREAD && metadata != null;
  const savedArchive = (thread ? metadata?.auto_archive_duration : channel.default_auto_archive_duration) ?? 4320;
  const archive = (thread ? draft.auto_archive_duration : draft.default_auto_archive_duration) ?? savedArchive;
  const invitable = draft.invitable ?? metadata?.invitable ?? false;
  const topicLimit = forum ? 4096 : 1024;
  const name = draft.name ?? channel.name ?? "";
  const topic = draft.topic ?? channel.topic ?? "";
  const slowmode = draft.rate_limit_per_user ?? channel.rate_limit_per_user ?? 0;
  const replies = draft.default_thread_rate_limit_per_user ?? channel.default_thread_rate_limit_per_user ?? 0;
  const savedNsfw = hasAgeRestriction ? isAgeRestrictedChannel(channel) : channel.nsfw ?? false;
  const nsfw = draft.nsfw ?? (hasAgeRestriction && draft.spoiler === true ? false : savedNsfw);
  const spoiler = hasAgeRestriction && draft.nsfw === true ? false : draft.spoiler ?? isSpoilerChannel(channel);
  const visibility = nsfw ? "nsfw" : spoiler ? "spoiler" : "none";
  const patch: Partial<Channel & Pick<ThreadMetadata, "auto_archive_duration" | "invitable">> = {};
  const postSettings = forumSettings(channel, draft, patch);
  const { layout, sortOrder, tagSetting } = postSettings;
  const trimmed = name.trim();
  if (draft.name != null && trimmed !== channel.name) patch.name = trimmed;
  if (hasTopic && topic !== (channel.topic ?? "")) patch.topic = topic;
  if (hasSlowmode && slowmode !== (channel.rate_limit_per_user ?? 0)) patch.rate_limit_per_user = slowmode;
  if (forum && replies !== (channel.default_thread_rate_limit_per_user ?? 0)) patch.default_thread_rate_limit_per_user = replies;
  if (hasAgeRestriction && nsfw !== savedNsfw) patch.nsfw = nsfw;
  if ((hasAgeRestriction || isThread(channel)) && spoiler !== isSpoilerChannel(channel)) {
    const flags = patch.flags ?? channel.flags ?? 0;
    patch.flags = spoiler ? flags | SPOILER_CHANNEL : flags & ~SPOILER_CHANNEL;
  }
  if (hasArchive && archive !== savedArchive) {
    if (thread) patch.auto_archive_duration = archive;
    else patch.default_auto_archive_duration = archive;
  }
  if (hasInvitable && invitable !== (metadata?.invitable ?? false)) patch.invitable = invitable;
  const app = draft.application;
  if (app && channel.type === ChannelType.GUILD_APP && app.app.id !== channel.application_id) patch.application_id = app.app.id;
  const extra = additionalSettings(channel, draft, guild, patch, staff);
  const voice = voiceSettings(channel, guild, voiceThreads, draft, patch);
  const { voiceApp } = draft;
  const validVoiceApp = !voiceApp || (channel.type === ChannelType.GUILD_VOICE && voiceApp.channelId === channel.id &&
    voiceApp.guildId === voice?.guildId && voiceApp.previous === (channel.application_id ?? null));
  const dirty = Object.keys(patch).length !== 0 || !!voiceApp && (voiceApp.app?.id ?? null) !== voiceApp.previous;
  const validApp = !app || (channel.type === ChannelType.GUILD_APP && app.target.editing && app.target.channelId === channel.id &&
    app.target.guildId === channel.guild_id && app.previous === (channel.application_id ?? null) && !app.app.reason);
  const valid = extra.valid && validApp && validVoiceApp && (!voice || voice.valid) && trimmed !== "" && trimmed.length <= 100 && (!hasTopic || topic.length <= topicLimit)
    && (!hasSlowmode || validDelay(slowmode)) && (!forum || validDelay(replies))
    && (layout === 1 || layout === 2) && (sortOrder === 0 || sortOrder === 1)
    && (tagSetting === "match_some" || tagSetting === "match_all")
    && (!hasArchive || THREAD_ARCHIVE_OPTIONS.some(({ minutes }) => minutes === archive));
  return {
    ...extra, category, forum, hasTopic, topicLimit, hasSlowmode, hasAgeRestriction, name, topic, slowmode, replies, nsfw, spoiler, visibility, patch, dirty, valid,
    ...postSettings,
    thread, post, hasArchive, hasInvitable, archive, invitable, voice,
  };
}

function validDelay(seconds: number): boolean {
  return Number.isInteger(seconds) && seconds >= 0 && seconds <= 21600;
}

function forumSettings(channel: Channel, draft: ChannelDraft, patch: Partial<Channel>) {
  const forum = isForumLike(channel);
  const tags = orderedTags(channel, forum ? draft.tagOrder : undefined);
  const canRequireTag = forum && tags.some((tag) => !tag.moderated);
  const requireTag = canRequireTag ? draft.requireTag ?? requiresTag(channel) : requiresTag(channel);
  if (forum && tags.some((tag, i) => tag.id !== channel.available_tags?.[i].id)) patch.available_tags = tags;
  if (requireTag !== requiresTag(channel)) {
    const flags = channel.flags ?? 0;
    patch.flags = requireTag ? flags | REQUIRE_TAG : flags & ~REQUIRE_TAG;
  }
  const savedReaction = channel.default_reaction_emoji ?? null;
  const reaction = forum && draft.default_reaction_emoji !== undefined ? draft.default_reaction_emoji : savedReaction;
  if (reaction?.emoji_id !== savedReaction?.emoji_id || reaction?.emoji_name !== savedReaction?.emoji_name) {
    patch.default_reaction_emoji = reaction;
  }
  const defaults = forumDefaults(channel);
  const layout = defaults.canEditLayout ? draft.default_forum_layout ?? defaults.layout : defaults.layout;
  const sortOrder = defaults.canEditSort ? draft.default_sort_order ?? defaults.sortOrder : defaults.sortOrder;
  const tagSetting = forum ? draft.default_tag_setting ?? defaults.tagSetting : defaults.tagSetting;
  if (layout !== defaults.layout) patch.default_forum_layout = layout;
  if (sortOrder !== defaults.sortOrder) patch.default_sort_order = sortOrder;
  if (tagSetting !== defaults.tagSetting) patch.default_tag_setting = tagSetting;
  return { canEditLayout: defaults.canEditLayout, canEditSort: defaults.canEditSort, layout, sortOrder, tagSetting, tags, canRequireTag, requireTag, reaction };
}

const SUMMARIES_DISABLED = 1 << 11;

function additionalSettings(channel: Channel, draft: ChannelDraft, guild: SettingsGuild | undefined, patch: Partial<Channel>, staff: boolean) {
  const text = channel.type === ChannelType.GUILD_TEXT;
  const announcement = channel.type === ChannelType.GUILD_ANNOUNCEMENT;
  const inGuild = guild != null && guild.id === channel.guild_id;
  const canConvert = (text || announcement) && inGuild && guild.features.includes("NEWS") &&
    channel.id !== guild.rules_channel_id && channel.id !== guild.public_updates_channel_id;
  const news = draft.news ?? announcement;
  if (canConvert && news !== announcement) patch.type = news ? ChannelType.GUILD_ANNOUNCEMENT : ChannelType.GUILD_TEXT;

  const hasTemplate = staff && isForumLike(channel) && !((channel.flags ?? 0) & GAME_INVITES);
  const template = draft.template ?? channel.template ?? "";
  if (hasTemplate && template !== (channel.template ?? "")) patch.template = template;

  const hasSummaries = (text || announcement) && inGuild && !isAgeRestrictedChannel(channel) && !draft.nsfw && !news && guild.rules_channel_id !== channel.id &&
    !restrictedLevel(guild.nsfw_level) && !restrictedLevel(guild.owner_configured_content_level) &&
    guild.features.includes("SUMMARIES_ENABLED_GA") && guild.features.includes(summaries);
  const hasMedia = channel.type === ChannelType.GUILD_MEDIA;
  const saved = channel.flags ?? 0;
  const showMedia = draft.showMedia ?? !(saved & HIDE_MEDIA_DOWNLOAD_OPTIONS);
  const showSummaries = draft.showSummaries ?? !(saved & SUMMARIES_DISABLED);
  let flags = patch.flags ?? saved;
  if (hasMedia) flags = showMedia ? flags & ~HIDE_MEDIA_DOWNLOAD_OPTIONS : flags | HIDE_MEDIA_DOWNLOAD_OPTIONS;
  if (hasSummaries) flags = showSummaries ? flags & ~SUMMARIES_DISABLED : flags | SUMMARIES_DISABLED;
  if (flags !== saved) patch.flags = flags;
  const valid = (draft.news == null || canConvert) && (draft.template == null || hasTemplate && template.length <= 256) &&
    (draft.showMedia == null || hasMedia) && (draft.showSummaries == null || hasSummaries);
  return { canConvert, news, hasTemplate, template, hasSummaries, showSummaries, hasMedia, showMedia, valid };
}

const presets = [0, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 21600];
export function slowmodeOptions(value: number, query: string) {
  const amount = Number.parseInt(query, 10);
  if (Number.isNaN(amount)) return presets.includes(value) ? presets : [value, ...presets];
  if (!amount) return [0];
  const options = [amount, amount * 60, amount * 3600].filter(validDelay);
  return options.includes(value) ? options : [value, ...options];
}
