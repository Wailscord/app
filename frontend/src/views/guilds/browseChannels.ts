import { ChannelType, type Channel } from "@/discord/types";
import {
  can, ChannelFlags, getChannel, getChannelOverrides, getCurrentUserId, getGuildChannels, getMember, GuildFlags,
  isChannelOrParentOptedIn, isOptInEnabled, isUnavailable, supportsChannelOptIn, type ChannelCategoryGroup,
} from "@/stores";
import { canUseMemberPages } from "@/stores/guildPages";
import { updateGuildSettings } from "@/stores/actions/misc";
import { Permissions } from "@/utils/permissions";

export function browsableChannel(guildId: string, id: string) {
  const channel = getChannel(id);
  return channel?.guild_id === guildId && !isUnavailable(guildId) && can(Permissions.VIEW_CHANNEL, channel) ? channel : undefined;
}

export function browseGroups(guildId: string, tree: ChannelCategoryGroup[], query: string) {
  const term = query.trim().replace(/^#/, "").toLowerCase();
  const results: ChannelCategoryGroup[] = [];
  const loose: ChannelCategoryGroup = { category: null, channels: [] };
  for (const group of tree) {
    const category = group.category && browsableChannel(guildId, group.category.id);
    const matchGroup = !term || category?.name?.toLowerCase().includes(term);
    const channels: Channel[] = category ? [] : loose.channels;
    for (const item of group.channels) {
      const channel = browsableChannel(guildId, item.id);
      if (!channel) continue;
      if (matchGroup || channel.name?.toLowerCase().includes(term) || channel.topic?.toLowerCase().includes(term)) channels.push(channel);
    }
    if (category && channels.length) results.push({ category, channels });
  }
  if (loose.channels.length) results.unshift(loose);
  return results;
}

const COMPLETED_ONBOARDING = 2;

export function needsInitialList(guildId: string) {
  if (isOptInEnabled(guildId)) return false;
  const member = getMember(guildId, getCurrentUserId());
  return !((member?.flags ?? 0) & COMPLETED_ONBOARDING) &&
    !Object.values(getChannelOverrides(guildId)).some((o) => ((o.flags ?? 0) & ChannelFlags.OPT_IN_ENABLED) !== 0);
}

async function initializeList(guildId: string, changed?: Channel) {
  const initial: string[] = [];
  for (const channel of getGuildChannels(guildId)) {
    if (channel.type !== ChannelType.GUILD_CATEGORY && channel.id !== changed?.id && can(Permissions.VIEW_CHANNEL, channel)) initial.push(channel.id);
  }
  if (changed?.type === ChannelType.GUILD_CATEGORY) initial.push(changed.id);
  if (!initial.length && !changed) return;
  await updateGuildSettings(guildId, (current) => {
    const flags = current.flags | GuildFlags.OPT_IN_CHANNELS_ON;
    const channel_overrides: Record<string, { flags: number }> = {};
    for (const id of initial) {
      channel_overrides[id] = { flags: (current.channel_overrides[id]?.flags ?? 0) | ChannelFlags.OPT_IN_ENABLED };
    }
    return { flags, channel_overrides };
  });
}

export async function setShowAllChannels(guildId: string, showAll: boolean) {
  if (!supportsChannelOptIn(guildId) || isUnavailable(guildId) || showAll === !isOptInEnabled(guildId)) return;
  if (!showAll && needsInitialList(guildId)) return initializeList(guildId);
  await updateGuildSettings(guildId, (current) => ({
    flags: showAll ? current.flags & ~GuildFlags.OPT_IN_CHANNELS_ON : current.flags | GuildFlags.OPT_IN_CHANNELS_ON,
  }));
}

export async function setChannelListed(guildId: string, id: string, listed: boolean) {
  const channel = browsableChannel(guildId, id);
  if (!channel || !canUseMemberPages(guildId) || !supportsChannelOptIn(guildId)) return;
  if (needsInitialList(guildId)) {
    if (listed === (channel.type === ChannelType.GUILD_CATEGORY)) return initializeList(guildId, channel);
    return;
  }
  const parent = getChannel(channel.parent_id);
  if (parent && isChannelOrParentOptedIn(parent)) return;
  const previous = getChannelOverrides(guildId)[id]?.flags ?? 0;
  const nextFlags = (flags: number) => listed
    ? flags | ChannelFlags.OPT_IN_ENABLED
    : flags & ~(ChannelFlags.OPT_IN_ENABLED | ChannelFlags.FAVORITED);
  if (nextFlags(previous) === previous) return;
  await updateGuildSettings(guildId, (current) => ({
    ...(!(current.flags & GuildFlags.OPT_IN_CHANNELS_ON) && { flags: current.flags | GuildFlags.OPT_IN_CHANNELS_ON }),
    channel_overrides: { [id]: { flags: nextFlags(current.channel_overrides[id]?.flags ?? 0) } },
  }));
}
