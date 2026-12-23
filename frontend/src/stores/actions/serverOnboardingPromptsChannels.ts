import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { monetizationEnabled } from "@/utils/monetizationEnabled";
import { hasPermission, parsePermissions, Permissions as P } from "@/utils/permissions";
import { getChannelTree, isPrivateChannel, isThread, isVoiceChannel, type ChannelCategoryGroup } from "../channel";
import { getEveryoneRole, getRoles } from "../guild";
import { getMember } from "../member";
import { can } from "../permission";
import { getCurrentUserId } from "../user";
import type { PromptDraft, ServerPrompt } from "./serverOnboardingPrompts";

export function channelAccessMask(channel: Channel) {
  return isVoiceChannel(channel) ? P.VIEW_CHANNEL | P.CONNECT : P.VIEW_CHANNEL;
}

function everyonePermissions(guildId: string, channel: Channel) {
  const base = parsePermissions(getEveryoneRole(guildId)?.permissions);
  const overwrite = channel.permission_overwrites?.find((o) => o.id === guildId && o.type === 0);
  return (base & ~parsePermissions(overwrite?.deny)) | parsePermissions(overwrite?.allow);
}

export function roleRestricted(channel: Channel) {
  if (!channel.guild_id || channel.type === ChannelType.GUILD_CATEGORY) return false;
  const everyone = channel.permission_overwrites?.find((o) => o.id === channel.guild_id && o.type === 0);
  return hasPermission(parsePermissions(everyone?.deny), P.VIEW_CHANNEL) ||
    isVoiceChannel(channel) && !hasPermission(everyonePermissions(channel.guild_id, channel), P.CONNECT);
}

export function gatedBySubscription(guild: Guild) {
  if (!guild.features.includes("ROLE_SUBSCRIPTIONS_ENABLED") || !monetizationEnabled(guild)) return;
  const assigned = getMember(guild.id, getCurrentUserId())?.roles;
  const roles = new Set<string>();
  let grantsView = false;
  for (const role of getRoles(guild.id).values()) {
    if (role.tags?.subscription_listing_id == null || role.tags.available_for_purchase === undefined && !assigned?.includes(role.id)) continue;
    roles.add(role.id);
    grantsView ||= hasPermission(parsePermissions(role.permissions), P.VIEW_CHANNEL);
  }
  if (!roles.size) return;
  const guildView = hasPermission(parsePermissions(getEveryoneRole(guild.id)?.permissions), P.VIEW_CHANNEL);
  return (channel: Channel) => {
    const mask = channelAccessMask(channel);
    let denied = false;
    for (const overwrite of channel.permission_overwrites ?? []) {
      if (overwrite.type !== 0) continue;
      if (parsePermissions(overwrite.deny) & mask) {
        if (overwrite.id === guild.id) denied = true;
      } else if (roles.has(overwrite.id) && hasPermission(parsePermissions(overwrite.allow), mask)) return true;
    }
    return !guildView && !denied && grantsView;
  };
}

export interface PromptChannels {
  groups: ChannelCategoryGroup[];
  visible: Map<string, Channel>;
  defaults: Set<string>;
  answers: Set<string>;
  chattable: Set<string>;
  selectable: Channel[];
  publicChannels: Channel[];
  locked: Channel[];
}

export function onboardingChannels(guild: Guild): PromptChannels {
  const gated = gatedBySubscription(guild);
  const defaults = new Set<string>(), answers = new Set<string>(), chattable = new Set<string>();
  const selectable: Channel[] = [], publicChannels: Channel[] = [], locked: Channel[] = [];
  const visible = new Map<string, Channel>();
  function include(channel: Channel) {
    if (channel.guild_id !== guild.id || isPrivateChannel(channel) || isThread(channel)) return false;
    const subscription = gated?.(channel);
    if (!subscription && !can(P.VIEW_CHANNEL, channel)) return false;
    visible.set(channel.id, channel);
    const permissions = everyonePermissions(guild.id, channel);
    if (subscription || hasPermission(permissions, channelAccessMask(channel))) defaults.add(channel.id);
    if (channel.type === ChannelType.GUILD_CATEGORY) {
      answers.add(channel.id);
      return true;
    }
    const restricted = roleRestricted(channel);
    if (restricted && !subscription) locked.push(channel);
    if (!restricted && channel.type !== ChannelType.GUILD_STAGE_VOICE) answers.add(channel.id);
    if (hasPermission(permissions, channel.type === ChannelType.GUILD_FORUM ? P.SEND_MESSAGES_IN_THREADS : P.SEND_MESSAGES)) chattable.add(channel.id);
    if (!isVoiceChannel(channel)) {
      if (!restricted) publicChannels.push(channel);
      if (defaults.has(channel.id)) selectable.push(channel);
    }
    return true;
  }
  const groups = getChannelTree(guild.id).map(({ category, channels }) => ({
    category: category && include(category) ? category : null, channels: channels.filter(include),
  }));
  return { groups, defaults, answers, selectable, chattable, publicChannels, visible, locked };
}

export function recommendations(guild: Guild, channels: PromptChannels, ids: readonly string[]) {
  let announcements = 0;
  const result: Channel[] = [];
  for (const id of ids) {
    const channel = channels.visible.get(id);
    if (!channel || id === guild.rules_channel_id || result.includes(channel)) continue;
    if (channel.type === ChannelType.GUILD_ANNOUNCEMENT && ++announcements > 2) continue;
    result.push(channel);
    if (result.length === 5) break;
  }
  return result.sort((a, b) => Number(channels.defaults.has(b.id)) - Number(channels.defaults.has(a.id)));
}

export function assigned(ch: Channel, ids: ReadonlySet<string>) {
  return ids.has(ch.id) || ch.parent_id != null && ids.has(ch.parent_id);
}

export function minimumChannels(channels: PromptChannels, defaults: ReadonlySet<string>, prompts: ServerPrompt[], chatOnly = false) {
  const eligible = chatOnly ? channels.selectable.filter((ch) => channels.chattable.has(ch.id)) : channels.selectable;
  const current = new Set<string>();
  for (const ch of eligible) if (assigned(ch, defaults)) current.add(ch.id);
  const base = current.size;
  for (const prompt of prompts) {
    if (!prompt.in_onboarding || !prompt.required) continue;
    let least: string[] | undefined;
    for (const option of prompt.options) {
      const ids = new Set(option.channel_ids);
      const extra: string[] = [];
      for (const ch of eligible) {
        if (assigned(ch, ids) && !current.has(ch.id)) extra.push(ch.id);
        if (least && extra.length >= least.length) break;
      }
      if (!least || extra.length < least.length) least = extra;
      if (least.length === 0) break;
    }
    if (least) for (const id of least) current.add(id);
  }
  return { base, total: current.size, fromQuestions: current.size - base };
}

export function questionCoverage(channels: PromptChannels, draft: PromptDraft) {
  const ids = new Set(draft.default_channel_ids);
  for (const prompt of draft.prompts) for (const answer of prompt.options) {
    for (const id of answer.channel_ids ?? []) ids.add(id);
  }
  const missing = channels.publicChannels.filter((ch) => !assigned(ch, ids));
  const total = channels.publicChannels.length;
  return { missing, total, covered: total - missing.length };
}

export function onboardingCounts(guild: Guild, draft: PromptDraft) {
  const channels = onboardingChannels(guild);
  const { base, fromQuestions } = minimumChannels(channels, new Set(draft.default_channel_ids), draft.prompts);
  const { covered, total } = questionCoverage(channels, draft);
  return { defaults: base, fromQuestions, covered, total };
}
