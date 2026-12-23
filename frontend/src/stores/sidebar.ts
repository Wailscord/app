import type { Channel } from "@/discord/types";
import { compareIds, idFromTimestamp } from "@/utils/snowflake";
import { getActiveThreads, getChannel, getChannelTree, getPrivateChannels, isListedConversation, isMessageRequest, isUnlisted, sidebarOrder, useChannelStore, type ChannelCategoryGroup } from "./channel";
import { isChannelListed, isThreadListed } from "./channelAccess";
import { createMemo } from "./core";
import { getChannelOverrides, isPinned, useGuildSettings, useUserGuildSettingsStore } from "./userGuildSettings";

export interface SidebarGroup extends ChannelCategoryGroup {
  pinned?: boolean;
}

const guildGroups = createMemo<SidebarGroup[]>();
const privateGroups = createMemo<{ channels: Channel[]; requests: Channel[] }>();

export function getSidebarGroups(guildId: string): SidebarGroup[] {
  return guildGroups(guildId, [useChannelStore.getState().v, useUserGuildSettingsStore.getState().v], () => {
    const tree = getChannelTree(guildId);
    const overrides = useUserGuildSettingsStore.getState().settings.get(guildId)?.channel_overrides;
    if (!overrides) return tree;
    const pinned: Channel[] = [];
    let groups: SidebarGroup[] | undefined;
    for (const [groupIndex, group] of tree.entries()) {
      let remaining: Channel[] | undefined;
      for (const [index, channel] of group.channels.entries()) {
        if (isPinned(channel, overrides)) {
          remaining ??= group.channels.slice(0, index);
          pinned.push(channel);
        } else remaining?.push(channel);
      }
      if (!remaining) groups?.push(group);
      else {
        groups ??= tree.slice(0, groupIndex);
        if (group.category || remaining.length) groups.push({ category: group.category, channels: remaining });
      }
    }
    if (!groups) return tree;
    groups.unshift({ pinned: true, category: null, channels: pinned.sort(sidebarOrder) });
    return groups;
  });
}

export function forEachListedChannel(guildId: string, visit: (channel: Channel, category: Channel | null | undefined, parent?: Channel) => void) {
  for (const group of getSidebarGroups(guildId)) {
    for (const channel of group.channels) {
      if (!isChannelListed(channel)) continue;
      const category = group.pinned ? getChannel(channel.parent_id) : group.category;
      visit(channel, category);
      for (const thread of getActiveThreads(guildId, channel.id)) {
        if (isThreadListed(thread)) visit(thread, category, channel);
      }
    }
  }
}

function activityId(channel: Channel) {
  const latest = channel.last_message_id ?? channel.id;
  if (!channel.is_message_request_timestamp) return latest;
  const time = Date.parse(channel.is_message_request_timestamp);
  if (!Number.isFinite(time)) return latest;
  const request = idFromTimestamp(time);
  return compareIds(request, latest) > 0 ? request : latest;
}

export function getPrivateSidebar() {
  return privateGroups("dm", [useChannelStore.getState().privateVersion, useUserGuildSettingsStore.getState().v], () => {
    const channels: Channel[] = [];
    const requests: Channel[] = [];
    const overrides = getChannelOverrides(null);
    for (const channel of getPrivateChannels()) {
      if (isListedConversation(channel)) channels.push(channel);
      else if (isMessageRequest(channel) && !isUnlisted(channel)) requests.push(channel);
    }
    const recent = (a: Channel, b: Channel) => compareIds(activityId(b), activityId(a));
    channels.sort((a, b) => Number(isPinned(b, overrides)) - Number(isPinned(a, overrides)) || recent(a, b));
    requests.sort((a, b) => compareIds(b.last_message_id ?? b.id, a.last_message_id ?? a.id));
    return { channels, requests };
  });
}

export function usePrivateSidebar() {
  useGuildSettings(null);
  return useChannelStore(getPrivateSidebar);
}
