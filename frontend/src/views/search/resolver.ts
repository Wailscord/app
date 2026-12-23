import { ChannelType, type Channel } from "@/discord/types";
import { can, getActiveThreadsForGuild, getChannel, getCurrentUserId, getGuildChannels, getUser, isThread, useUserStore } from "@/stores";
import { getPrivateSidebar } from "@/stores/sidebar";
import { t } from "@/i18n";
import { channelBarrier } from "@/stores/channelAccess";
import { privateChannelName } from "@/utils/names";
import { Permissions } from "@/utils/permissions";
import { tokenize, type SearchResolver } from "./tokenizer";

export function conversationName(channel: Channel): string {
  if (channel.name) return channel.name;
  const recipients = channel.recipients ?? channel.recipient_ids?.map(getUser).filter((u) => u != null) ?? [];
  return privateChannelName(channel, recipients) || channel.id;
}

export function searchResultParent(channel: Channel) {
  if (!channel.guild_id || !channel.parent_id) return;
  const parent = getChannel(channel.parent_id);
  if (!parent?.name || parent.guild_id !== channel.guild_id) return;
  if (isThread(channel)) return !isThread(parent) && !channelBarrier(parent, channel.guild_id) ? parent : undefined;
  if (parent.type === ChannelType.GUILD_CATEGORY && can(Permissions.VIEW_CHANNEL, parent)) return parent;
}

export function searchableChannels(guildId?: string) {
  if (guildId == null) return getPrivateSidebar().channels;
  const channels = getGuildChannels(guildId).filter((channel) => channelBarrier(channel, guildId) !== "denied");
  for (const ids of getActiveThreadsForGuild(guildId).values()) {
    for (const id of ids) {
      const thread = getChannel(id);
      if (thread && channelBarrier(thread, guildId) !== "denied") channels.push(thread);
    }
  }
  return channels;
}

export function channelAnswer(channel: Channel): string {
  const name = conversationName(channel);
  if (/^\d+$/.test(name)) return channel.id;
  const matches = searchResolver(channel.guild_id).findChannels(name);
  if (matches.length !== 1 || matches[0] !== channel.id) return channel.id;
  return /^[\w-]+$/.test(name) ? name : JSON.stringify(name);
}

export function currentChannelFilter(channel: Channel, allDMs = false): string {
  return channel.guild_id == null && !allDMs ? "" : `${t("WNpFHa")}:${channelAnswer(channel)} `;
}

export function localDMQuery(query: string, resolver = searchResolver()) {
  const tokens = tokenize(query, resolver).filter((token) => token.type !== "FILTER_IN" && token.type !== "ANSWER_IN");
  return { tokens, value: tokens.map((token) => token.full()).join("").trim() };
}

export function searchResolver(guildId?: string): SearchResolver {
  return {
    currentUserId: getCurrentUserId(),
    findUser: (name, discriminator) => {
      for (const user of useUserStore.getState().users.values()) {
        if (user.username.toLowerCase() === name.toLowerCase() && (discriminator == null || user.discriminator === discriminator)) return user.id;
      }
      return null;
    },
    findChannels: (name) => {
      const channels = searchableChannels(guildId);
      return channels.filter((c) => conversationName(c) === name).map((c) => c.id);
    },
  };
}
