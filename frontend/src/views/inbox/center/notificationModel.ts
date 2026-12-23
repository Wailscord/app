import type { Message } from "@/discord/types";
import {
  getChannel, hasUnread, isPrivateChannel, mentionsUser, useMessageStore, useReadStateStore,
} from "@/stores";
import { MESSAGES_PER_PAGE } from "@/stores/actions/messages";
import { hasPresent } from "@/stores/messageList";
import { watchPageEdits } from "@/stores/pageEdits";
import { compareIds, idFromTimestamp, snowflake, timestampFromId } from "@/utils/snowflake";
import { loadMentionFilters, mentionCursor } from "../mentions";
import { filteredMention, notificationChannel, notificationUnread, notifiesAll } from "./notificationAccess";
import type { NotificationItem } from "./notificationFeed";

const WEEK = 7 * 86_400_000;

export interface NotificationHistory {
  id: string;
  latest: string;
  unread: boolean;
  loaded: boolean;
  cache?: Message[];
}

export class NotificationModel {
  readonly query;
  before?: string;
  moreMentions = true;
  pending: NotificationHistory[] = [];
  private channels = new Map<string, NotificationHistory>();
  private readonly messages = new Map<string, Message>();
  private readonly recent = new Set<string>();
  private readonly behindBoundary: Message[] = [];
  private readonly edits = watchPageEdits("mentions");
  private changed = true;
  private expiry?: ReturnType<typeof setTimeout>;

  constructor(readonly userId: string, private invalidate: () => void) {
    this.query = loadMentionFilters(userId);
  }

  stop() {
    this.edits.stop();
    clearTimeout(this.expiry);
  }

  private add(message: Message, recent: boolean) {
    if (message.author?.id === this.userId || !notificationChannel(message)) return;
    if (recent) this.recent.add(message.id);
    if (!this.messages.has(message.id)) {
      this.messages.set(message.id, message);
      this.changed = true;
    }
  }

  receive(message: Message) {
    const channel = getChannel(message.channel_id);
    if (!channel || message.author == null) return;
    const history = this.channels.get(channel.id);
    if (history) history.latest = message.id;
    const mention = mentionsUser(message, this.userId, !this.query.everyone, !this.query.roles);
    if (history || mention || notifiesAll(channel)) this.add(message, mention);
    this.follow();
    this.invalidate();
  }

  appendMentions(raw: Message[], page: Message[]) {
    for (const message of page) {
      if (!this.before || compareIds(message.id, this.before) < 0) this.add(message, true);
    }
    this.follow();
    this.before = mentionCursor(raw, this.before);
    this.moreMentions = !!this.before && compareIds(this.before, idFromTimestamp(Date.now() - WEEK)) > 0;
  }

  appendChannel(history: NotificationHistory, page: Message[]) {
    if (this.channels.get(history.id) !== history || history.loaded) return;
    for (const message of page) this.add(message, false);
    this.follow();
    history.loaded = true;
  }

  private syncChannels(minId: string) {
    const next = new Map<string, NotificationHistory>();
    let directCount = 0;
    const cache = useMessageStore.getState().channels;
    for (const [id, state] of useReadStateStore.getState().states) {
      const latest = state.lastMessageId;
      if (!snowflake(latest) || compareIds(latest, minId) < 0) continue;
      const channel = getChannel(id);
      if (!channel || !notifiesAll(channel)) continue;
      if (isPrivateChannel(channel)) directCount += state.mentionCount;
      const prior = this.channels.get(id);
      const history: NotificationHistory = prior && compareIds(latest, prior.latest) <= 0
        ? prior : { id, latest, unread: false, loaded: false };
      history.latest = latest;
      history.unread = hasUnread(id);
      const chat = cache.get(id);
      if (chat && !chat.liveOnly && hasPresent(chat) && chat.messages !== history.cache) {
        history.cache = chat.messages;
        for (const message of chat.messages) {
          if (message.channel_id === id && compareIds(message.id, minId) >= 0) this.add(message, false);
        }
        if (!chat.cached && compareIds(chat.messages.at(-1)?.id, latest) >= 0 &&
            (chat.messages.length >= MESSAGES_PER_PAGE || !chat.hasMoreBefore)) history.loaded = true;
      }
      next.set(id, history);
    }
    this.channels = next;
    return directCount;
  }

  private follow() {
    if (!this.changed) return;
    this.changed = false;
    const rows = [...this.messages.values()];
    if (rows.length > MESSAGES_PER_PAGE * (this.channels.size + 1) * 1.5) {
      rows.sort((a, b) => compareIds(b.id, a.id));
      const counts = new Map<string, number>();
      let kept = 0;
      for (const row of rows) {
        const count = counts.get(row.channel_id) ?? 0;
        counts.set(row.channel_id, count + 1);
        if (count < MESSAGES_PER_PAGE || mentionsUser(row, this.userId, false, false)) rows[kept++] = row;
        else {
          this.messages.delete(row.id);
          this.recent.delete(row.id);
        }
      }
      rows.length = kept;
    }
    this.edits.follow(rows, (page) => {
      if (page === rows) return;
      this.messages.clear();
      for (const message of page) this.messages.set(message.id, message);
      for (const id of this.recent) if (!this.messages.has(id)) this.recent.delete(id);
      this.invalidate();
    });
  }

  snapshot() {
    const minId = idFromTimestamp(Date.now() - WEEK + 1);
    let mentionCount = this.syncChannels(minId);
    const ordered = [...this.channels.values()].sort((a, b) => Number(b.unread) - Number(a.unread) || compareIds(b.latest, a.latest));
    const unreadChannelIds: string[] = [];
    this.pending = [];
    let boundary: string | undefined;
    let oldest: string | undefined;
    let unloadedUnread = false;
    for (const history of ordered) {
      if (history.unread) unreadChannelIds.push(history.id);
      if (!oldest || compareIds(history.latest, oldest) < 0) oldest = history.latest;
      if (history.loaded) continue;
      this.pending.push(history);
      if (history.cache?.length && compareIds(history.cache.at(-1)?.id, history.latest) >= 0) continue;
      if (history.unread) unloadedUnread = true;
      if (compareIds(history.latest, boundary) > 0) boundary = history.latest;
    }

    this.follow();
    this.behindBoundary.length = 0;
    const items: NotificationItem[] = [];
    for (const [id, message] of this.messages) {
      const channel = message.author?.id !== this.userId && compareIds(id, minId) >= 0 && notificationChannel(message);
      if (!channel) {
        this.messages.delete(id);
        this.recent.delete(id);
        this.changed = true;
        continue;
      }
      if (!oldest || compareIds(id, oldest) < 0) oldest = id;
      const recent = this.recent.has(id) && filteredMention(message, channel, this.query, this.userId);
      if (!recent && !this.channels.has(channel.id)) continue;
      const unread = notificationUnread(channel, id);
      if (recent && unread) mentionCount++;
      const mention = recent || mentionsUser(message, this.userId, false, false);
      if (mention || unread || compareIds(id, boundary) >= 0) items.push({ message, kind: mention ? "mention" : "message", unread });
      else this.behindBoundary.push(message);
    }
    items.sort((a, b) => compareIds(a.message.id, b.message.id));
    this.follow();
    clearTimeout(this.expiry);
    if (oldest) this.expiry = setTimeout(this.invalidate, Math.min(WEEK, timestampFromId(oldest) + WEEK - Date.now()));
    return { items, unreadChannelIds, mentionCount, unloadedUnread };
  }

  selectedItems(items: NotificationItem[], channelId: string, messageId: string) {
    const chosen = (message: Message) => message.channel_id === channelId && compareIds(message.id, messageId) >= 0;
    let selected: NotificationItem[] | undefined;
    for (const [index, item] of items.entries()) {
      if (item.unread || !chosen(item.message)) continue;
      selected ??= items.slice();
      selected[index] = { ...item, unread: true };
    }
    for (const message of this.behindBoundary) {
      if (!chosen(message)) continue;
      selected ??= items.slice();
      selected.push({ message, kind: "message", unread: true });
    }
    if (selected && selected.length > items.length) selected.sort((a, b) => compareIds(a.message.id, b.message.id));
    return selected ?? items;
  }
}
