import { ChannelType, type Message } from "@/discord/types";
import type { GatewayDispatch } from "@/platform/types";
import { getChannel, getCurrentUserId, isBlockedOrIgnored, isHiddenConversation, mentionsUser, onDispatch, onReactionChange } from "@/stores";
import { historyBarrier } from "@/stores/channelAccess";
import { readJSON, writeJSON } from "@/stores/core";
import { compareIds } from "@/utils/snowflake";
import { isHistoryMessage, isSystemMessage, MessageType } from "@/views/chat/constants";
import type { Patch } from "@/stores/pageEdits";

export interface MentionFilters {
  everyone: boolean;
  roles: boolean;
  allServers: boolean;
}

export function loadMentionFilters(account: string): MentionFilters {
  const stored = readJSON<Partial<MentionFilters> | null>(`wailscord-mention-filters:${account}`, null);
  return { everyone: stored?.everyone !== false, roles: stored?.roles !== false, allServers: stored?.allServers !== false };
}

export function saveMentionFilters(account: string, filters: MentionFilters) {
  writeJSON(`wailscord-mention-filters:${account}`, filters);
}

export interface MentionQuery {
  everyone: boolean;
  roles: boolean;
  guildId?: string;
}

export function mentionChannel(message: Message, query: MentionQuery) {
  const channel = getChannel(message.channel_id);
  if (!channel || channel.type === ChannelType.DM || isHiddenConversation(channel)) return;
  if (query.guildId && channel.guild_id !== query.guildId) return;
  const user = getCurrentUserId();
  if (!user || isBlockedOrIgnored(message.author.id) || !isHistoryMessage(message)) return;
  if (message.type !== MessageType.POLL_RESULT && (message.author.id === user || isSystemMessage(message.type))) return;
  if (historyBarrier(channel, message.guild_id ?? channel.guild_id ?? null) === "denied") return;
  if (mentionsUser(message, user, !query.everyone, !query.roles)) return channel;
}

export const MENTION_LIMIT = 25;

export function mentionCursor(page: Message[], before?: string) {
  if (page.length < MENTION_LIMIT) return;
  let oldest = before;
  for (const { id } of page) if (!oldest || compareIds(id, oldest) < 0) oldest = id;
  return oldest !== before ? oldest : undefined;
}

export class RecentMentions {
  readonly messages = new Map<string, Message>();

  constructor(readonly query: MentionQuery) {}

  append(page: Message[], before?: string) {
    for (const message of page) {
      if (before && compareIds(message.id, before) >= 0) continue;
      if (!this.messages.has(message.id) && mentionChannel(message, this.query)) this.messages.set(message.id, message);
    }
  }

  subscribe(refresh: () => void) {
    const stopDispatch = onDispatch((event) => {
      if (this.dispatch(event)) refresh();
    });
    const stopReactions = onReactionChange((channelId, id, change) => {
      const message = this.messages.get(id);
      if (message?.channel_id !== channelId) return;
      const updated = change(message);
      if (updated === message) return;
      this.messages.set(id, updated);
      refresh();
    });
    return () => { stopDispatch(); stopReactions(); };
  }

  private dispatch({ t, d }: GatewayDispatch) {
    switch (t) {
      case "MESSAGE_CREATE": {
        const message = d as Message;
        if (!message.author || !mentionChannel(message, this.query)) return false;
        this.messages.set(message.id, message);
        return true;
      }
      case "MESSAGE_UPDATE": {
        const patch = d as Patch;
        const prior = this.messages.get(patch.id);
        if (prior?.channel_id !== patch.channel_id) return false;
        const updated = { ...prior, ...patch };
        if (mentionChannel(updated, this.query)) this.messages.set(patch.id, updated);
        else this.messages.delete(patch.id);
        return true;
      }
      case "RECENT_MENTION_DELETE":
      case "MESSAGE_DELETE": return this.messages.delete((d as { id: string }).id);
      case "MESSAGE_DELETE_BULK": {
        let changed = false;
        for (const id of (d as { ids: string[] }).ids) if (this.messages.delete(id)) changed = true;
        return changed;
      }
      default: return false;
    }
  }
}
