import { useState } from "react";
import type { MenuEntry } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import {
  canTrackUnreads, getActiveThreads, getChannel, getCurrentUserId, getMember, getMessage, getUserExperimentBucket,
  hasJoinedThread, hasUnread, isChannelOrParentOptedIn, isForumLike, isListedConversation, isOptInEnabled,
  isPrivateChannel, isThread, isThreadParent, isVoiceChannel, setting, supportsChannelOptIn, useExperimentStore,
  useGuildSettings, useMessageStore, useReadStateStore, useUserSetting,
} from "@/stores";
import { canReadHistory, useAccess } from "@/stores/channelAccess";
import { canUseMemberPages } from "@/stores/guildPages";
import { murmurhash3 } from "@/utils/murmurhash";
import { compareIds, snowflake, timestampFromId } from "@/utils/snowflake";
import { canMarkMessageUnread, markMessageUnread } from "@/views/chat/message/actions";
import { browsableChannel, setChannelListed } from "@/views/guilds/browseChannels";
import { markChannelRead } from "@/stores/actions";
import { report } from "./notifications";

const experiment = murmurhash3("2026-08-mark-channel-unread");
const resourceChannel = 1 << 7;
const day = 86_400_000;

function memberChannel(channel: Channel) {
  const guildId = channel.guild_id;
  return !!guildId && canUseMemberPages(guildId) && !!getMember(guildId, getCurrentUserId());
}

function listChoice(channel: Channel) {
  const guildId = channel.guild_id;
  const category = channel.type === ChannelType.GUILD_CATEGORY;
  if (!guildId || (!category && !isThreadParent(channel) && !isVoiceChannel(channel)) ||
      !isOptInEnabled(guildId) || !supportsChannelOptIn(guildId) || !memberChannel(channel) ||
      !browsableChannel(guildId, channel.id)) return;
  if (channel.parent_id != null) {
    const parent = getChannel(channel.parent_id);
    if (category || parent?.guild_id !== guildId || parent.type !== ChannelType.GUILD_CATEGORY) return;
    if (isChannelOrParentOptedIn(parent)) return browsableChannel(guildId, parent.id) ? "unfollow" : undefined;
  }
  return isChannelOrParentOptedIn(channel) ? "remove" : "add";
}

export const isUnlistedChannel = (channel: Channel) =>
  channel.type !== ChannelType.GUILD_CATEGORY && ((channel.flags ?? 0) & resourceChannel) === 0 && listChoice(channel) === "add";

function canMarkChannel(channel: Channel) {
  if (isPrivateChannel(channel)) return isListedConversation(channel);
  if (!memberChannel(channel) || !canReadHistory(channel) || !canTrackUnreads(channel.id) ||
      ((channel.flags ?? 0) & resourceChannel) !== 0) return false;
  if (isThread(channel)) return channel.type !== ChannelType.MEDIA_THREAD && hasJoinedThread(channel);
  return isThreadParent(channel) || isVoiceChannel(channel);
}

function dismissedAt(guildId: string | null | undefined) {
  const value = guildId && setting("guilds", "guilds", guildId, "guildRecentsDismissedAt");
  return typeof value === "string" ? Date.parse(value) : 0;
}

function latestReadId(channel: Channel) {
  const states = useReadStateStore.getState().states;
  const state = states.get(channel.id);
  if (!state || !snowflake(state.lastMessageId) || state.mentionCount > 0 || hasUnread(channel.id)) return;
  const { lastMessageId, ackMessageId } = state;
  const guildId = channel.guild_id;
  if (guildId && !isThread(channel) && isOptInEnabled(guildId) && supportsChannelOptIn(guildId)) {
    const now = Date.now();
    if (timestampFromId(lastMessageId) < now - 7 * day) return;
    if (!isChannelOrParentOptedIn(channel) && (!ackMessageId ||
        timestampFromId(ackMessageId) <= Math.max(now - 3 * day, dismissedAt(guildId)))) return;
  }
  if (guildId && isForumLike(channel) && ackMessageId) {
    for (const post of getActiveThreads(guildId, channel.id)) {
      if (compareIds(states.get(post.id)?.lastMessageId, ackMessageId) > 0 && hasUnread(post.id)) return;
    }
  }
  return lastMessageId;
}

export const markReadEntry = (channelId: string, unread: boolean): MenuEntry =>
  ({ type: "item", id: "mark-channel-read", label: t("e6RscS"), disabled: !unread, action: () => markChannelRead(channelId) });

export interface ChannelListActions {
  visibility?: MenuEntry;
  unread?: MenuEntry;
}

export function useChannelListActions(current: Channel | undefined): ChannelListActions {
  const [opened] = useState(() => ({ channel: current, account: getCurrentUserId(), generation: useMessageStore.getState().generation }));
  const initial = opened.channel;
  const owns = () => opened.account && opened.account === getCurrentUserId() && opened.generation === useMessageStore.getState().generation;
  const channel = current && initial && owns() && current.id === initial.id && current.type === initial.type &&
    current.guild_id === initial.guild_id && current.parent_id === initial.parent_id && getChannel(current.id) === current ? current : undefined;
  useGuildSettings(channel?.guild_id);
  const choice = useAccess(() => channel && listChoice(channel));
  const enabled = useExperimentStore(() => getUserExperimentBucket(experiment) === 1);
  const allowed = useAccess(() => enabled && channel && canMarkChannel(channel));
  useUserSetting(() => allowed && dismissedAt(channel?.guild_id));
  const latest = useReadStateStore(() => allowed && channel ? latestReadId(channel) : undefined);
  const cached = useMessageStore(() => channel && latest ? getMessage(channel.id, latest) : undefined);
  if (!channel) return {};
  const { id, guild_id, parent_id } = channel;
  let visibility: MenuEntry | undefined;
  const inherited = choice === "unfollow";
  const target = inherited ? parent_id : id;
  if (choice && guild_id && target) {
    visibility = {
      type: "item", id: inherited ? "opt-out-category" : channel.type === ChannelType.GUILD_CATEGORY ? "opt-into-category" : "opt-into-channel",
      label: t(inherited ? "jNphKT" : choice === "remove" ? "3zySTA" : "9mysCh"),
      action: () => {
        if (owns() && getChannel(id) === channel && listChoice(channel) === choice) report(setChannelListed(guild_id, target, choice === "add"));
      },
    };
  }
  if (!latest || (cached && !canMarkMessageUnread(cached))) return { visibility };
  return { visibility, unread: {
    type: "item", id: "mark-channel-unread", label: t("RpE9k7"),
    action: () => {
      if (owns() && getChannel(id) === channel && getUserExperimentBucket(experiment) === 1 &&
          canMarkChannel(channel) && latestReadId(channel) === latest) report(markMessageUnread(channel, latest, "latest"));
    },
  } };
}
