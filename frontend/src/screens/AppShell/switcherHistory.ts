import { ChannelType, type Channel } from "@/discord/types";
import type { Route } from "@/router";
import { getChannel, getCurrentUserId, getRelationship, isBlockedOrIgnored, isListedConversation, isThread } from "@/stores";
import { channelBarrier } from "@/stores/channelAccess";
import { defineStore, readJSON, writeJSON } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import type { ReadyPayload } from "@/stores/normalize";
import { getRolePreview } from "@/stores/rolePreview";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";

const limit = 8;
const key = (account: string) => `QuickSwitcherStore:${account}`;
export const useSwitcherHistory = defineStore(() => ({ v: 0, channels: [] as string[] }));

on<ReadyPayload>("READY", ({ user }) => {
  const saved = readJSON<unknown>(key(user.id), null);
  const channels: string[] = [];
  if (Array.isArray(saved)) {
    for (const id of saved) {
      if (typeof id === "string" && /^\d{1,20}$/.test(id) && !channels.includes(id)) channels.push(id);
      if (channels.length === limit) break;
    }
  }
  useSwitcherHistory.setState({ channels });
});

on("LOGOUT", () => {
  const account = getCurrentUserId();
  if (account) globalThis.localStorage?.removeItem(key(account));
});

function canRemember(channel: Channel, guildId: string | null) {
  if (channelBarrier(channel, guildId)) return false;
  if (guildId) return true;
  if (!isListedConversation(channel)) return false;
  if (channel.type !== ChannelType.DM) return true;
  const [id] = dmRecipientIds(channel);
  return id && !isBlockedOrIgnored(id) && !getRelationship(id)?.is_spam_request;
}

export function recordSwitcherVisit(route: Route) {
  const account = getCurrentUserId();
  if (!account || route.name !== "channel" || getRolePreview(route.guildId) || hidePersonalInformation(useStreamerMode.getState())) return;
  const base = getChannel(route.channelId);
  if (!base || !canRemember(base, route.guildId)) return;
  const thread = getChannel(route.threadId);
  const side = thread && isThread(thread) && thread.parent_id === base.id && canRemember(thread, route.guildId) ? thread.id : null;
  const previous = useSwitcherHistory.getState().channels;
  if (side ? previous[0] === side && previous[1] === base.id : previous[0] === base.id) return;
  const channels = previous.filter((id) => id !== base.id && id !== side);
  channels.unshift(base.id);
  if (side) channels.unshift(side);
  if (channels.length > limit) channels.length = limit;
  useSwitcherHistory.setState({ channels });
  writeJSON(key(account), channels);
}
