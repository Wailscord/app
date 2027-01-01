import { ChannelType, type Emoji, type Message } from "@/discord/types";
import { hasFlag, isHistoryMessage, MessageFlags, MessageType } from "@/views/chat/constants";
import { afterBatch, batch, defineStore, touch, type Versioned } from "./core";
import { canReadHistory, channelBarrier } from "./channelAccess";
import { emit, on } from "./dispatcher";
import { getChannel, isActiveThread } from "./channel";
import * as list from "./messageList";
import type { ChannelMessages, ClientMessage, LoadResult } from "./messageList";
import type { ReadyPayload } from "./normalize";
import { getCurrentUserId } from "./user";

export type { ChannelMessages, ClientMessage, LoadKind, MessageSendState } from "./messageList";

interface MessageState extends Versioned {
  channels: Map<string, ChannelMessages>;
  generation: number;
}

export const useMessageStore = defineStore<MessageState>(() => ({ v: 0, channels: new Map(), generation: 0 }));

const state = () => useMessageStore.getState();

export function getChannelMessages(channelId: string): ChannelMessages {
  return state().channels.get(channelId) ?? list.emptyChannel(channelId);
}

export function getMessages(channelId: string): ClientMessage[] {
  return getChannelMessages(channelId).messages;
}

function messageById(cm: ChannelMessages | undefined, id: string) {
  return cm?.messages.find((m) => m.id === id) ?? (cm?.gameStarter?.id === id ? cm.gameStarter : undefined);
}

export function getMessage(channelId: string, messageId: string): ClientMessage | undefined {
  return messageById(state().channels.get(channelId), messageId);
}

function updateChannelMessages(channelId: string, fn: (cm: ChannelMessages) => ChannelMessages): void {
  const prev = getChannelMessages(channelId);
  const next = fn(prev);
  if (next === prev) return;
  state().channels.set(channelId, next);
  touch(useMessageStore);
}

export const useChannelMessages = (channelId: string | null | undefined) =>
  useMessageStore((s) => (channelId == null ? undefined : s.channels.get(channelId)));

export const useMessage = (channelId: string, messageId: string) =>
  useMessageStore((s) => messageById(s.channels.get(channelId), messageId));

function liveStream(channelId: string): ChannelMessages {
  return { ...list.emptyChannel(channelId), ready: true, liveOnly: true, hasMoreBefore: false };
}

function reconcileHistory(): void {
  const { channels } = state();
  let changed = false;
  for (const [id, cm] of channels) {
    const channel = getChannel(id);
    if (!channel || channelBarrier(channel, channel.guild_id ?? null)) {
      const unsent = channel ? [] : cm.messages.filter((m) => m.pendingSend);
      if (unsent.length && unsent.length === cm.messages.length) continue;
      if (unsent.length) channels.set(id, { ...list.emptyChannel(id), messages: unsent, ready: true, cached: true });
      else channels.delete(id);
    } else if (canReadHistory(channel)) {
      if (!cm.liveOnly) continue;
      channels.set(id, { ...cm, cached: true, liveOnly: false });
    } else {
      if (cm.liveOnly) continue;
      channels.set(id, liveStream(id));
    }
    changed = true;
  }
  if (changed) touch(useMessageStore);
}

on([
  "READY", "READY_SUPPLEMENTAL", "USER_UPDATE", "GUILD_CREATE", "GUILD_UPDATE", "GUILD_DELETE",
  "GUILD_ROLE_CREATE", "GUILD_ROLE_UPDATE", "GUILD_ROLE_DELETE", "GUILD_MEMBER_REMOVE", "CURRENT_MEMBER_CHANGE",
  "CHANNEL_CREATE", "CHANNEL_UPDATE", "CHANNEL_DELETE", "THREAD_CREATE", "THREAD_UPDATE", "THREAD_DELETE",
  "THREAD_MEMBER_UPDATE", "THREAD_MEMBERS_UPDATE", "THREAD_LIST_SYNC",
], () => afterBatch(reconcileHistory));

on<{ channelId: string }>("OPEN_LIVE_STREAM", ({ channelId }) => {
  if (!state().channels.get(channelId)?.liveOnly) {
    state().channels.set(channelId, liveStream(channelId));
    touch(useMessageStore);
  }
});

on<ReadyPayload>("READY", (raw) => {
  const s = state();
  const unsent = [...s.channels.values()].flatMap((cm) => cm.messages.filter((m) => m.pendingSend && m.author.id === raw.user.id));
  s.generation++;
  s.channels.clear();
  for (const [channelId, msgs] of Object.entries(raw.cached_messages ?? {})) {
    const cm = list.loadSuccess(list.emptyChannel(channelId), { messages: msgs, kind: "initial", limit: 50 });
    s.channels.set(channelId, { ...cm, cached: true });
  }
  for (const message of unsent) s.channels.set(message.channel_id, list.receive(getChannelMessages(message.channel_id), message));
  touch(useMessageStore);
});

on<{ channelId: string; kind: list.LoadKind; around?: string; flash?: boolean }>("LOAD_MESSAGES", (d) =>
  updateChannelMessages(d.channelId, (cm) => list.loadStart(cm, d.kind, d.around ?? null, d.flash)),
);

on<LoadResult & { channelId: string }>("LOAD_MESSAGES_SUCCESS", (d) => {
  updateChannelMessages(d.channelId, (cm) => list.loadSuccess(cm, d));
  const first = getMessage(d.channelId, d.channelId);
  if (first) emit("FORUM_STARTER_MESSAGE", first);
});

on<{ channelId: string }>("LOAD_MESSAGES_FAILURE", (d) => updateChannelMessages(d.channelId, list.loadFailure));

on<{ channelId: string; start: number; end: number }>("TRIM_MESSAGES", ({ channelId, start, end }) =>
  updateChannelMessages(channelId, (cm) => list.trim(cm, start, end)),
);

on<{ channelId: string; starter: ClientMessage | null }>("LOAD_GAME_STARTER", ({ channelId, starter }) => {
  updateChannelMessages(channelId, (cm) => ({ ...cm, gameStarter: starter }));
  if (starter) emit("FORUM_STARTER_MESSAGE", starter);
});

function threadSnippet(message: ClientMessage) {
  const thread = getChannel(message.channel_id);
  return thread && message.author != null && thread.last_message_id === message.id && isActiveThread(thread) &&
    (message.guild_id == null || message.guild_id === thread.guild_id) &&
    isHistoryMessage(message) && message.type !== MessageType.THREAD_STARTER_MESSAGE && canReadHistory(thread);
}

export function getThreadPreview(threadId: string): Message | undefined {
  const last = getChannel(threadId)?.last_message_id;
  if (!last) return;
  const cm = state().channels.get(threadId);
  const message = cm?.messages.findLast((m) => m.id === last) ?? cm?.threadPreview;
  if (message?.id === last && message.channel_id === threadId && threadSnippet(message)) return message;
}

on<{ guild_id: string; threads: { id: string }[]; most_recent_messages?: Message[] }>("THREAD_LIST_SYNC", (d) => {
  if (!d.most_recent_messages?.length) return;
  const listed = new Set(d.threads.map((thread) => thread.id));
  for (const m of d.most_recent_messages) {
    if (!listed.has(m.channel_id) || getChannel(m.channel_id)?.guild_id !== d.guild_id || !threadSnippet(m)) continue;
    if (!getMessage(m.channel_id, m.id)) updateChannelMessages(m.channel_id, (cm) => ({ ...cm, threadPreview: m }));
  }
});

const openHistories = new Map<string, number>();

export function holdHistory(channelId: string): () => void {
  openHistories.set(channelId, (openHistories.get(channelId) ?? 0) + 1);
  return () => {
    const left = (openHistories.get(channelId) ?? 1) - 1;
    if (left > 0) openHistories.set(channelId, left);
    else openHistories.delete(channelId);
  };
}

export function receiveMessage(m: ClientMessage): void {
  if (m.author == null) return;
  if (hasFlag(m.flags, MessageFlags.EPHEMERAL)) {
    const channel = getChannel(m.channel_id);
    if (!channel || channelBarrier(channel, channel.guild_id ?? null)) return;
  }
  updateChannelMessages(m.channel_id, (cm) => {
    const next = list.receive(cm, m, openHistories.has(m.channel_id));
    if (next.messages === cm.messages && threadSnippet(m)) return { ...next, threadPreview: m };
    return next;
  });
}

on<ClientMessage>(["MESSAGE_CREATE", "MESSAGE_CREATE_OPTIMISTIC"], receiveMessage);

on<{ channelId: string; nonce: string; code?: number; message?: string }>("MESSAGE_SEND_FAILED", (d) =>
  updateChannelMessages(d.channelId, (cm) => list.sendFailed(cm, d.nonce, d.code, d.message)),
);

on<Partial<Message> & { id: string; channel_id: string }>("MESSAGE_UPDATE", (m) =>
  updateChannelMessages(m.channel_id, (cm) => list.update(cm, m)),
);

on<{ id: string; channel_id: string }>("MESSAGE_DELETE", (d) =>
  updateChannelMessages(d.channel_id, (cm) => list.remove(cm, new Set([d.id]))),
);

on<{ ids: string[]; channel_id: string }>("MESSAGE_DELETE_BULK", (d) =>
  updateChannelMessages(d.channel_id, (cm) => list.remove(cm, new Set(d.ids))),
);

type ReactionChange = (message: Message) => Message;
type ReactionListener = (channelId: string, messageId: string, change: ReactionChange) => void;

const reactionListeners = new Set<ReactionListener>();

export function onReactionChange(listener: ReactionListener) {
  reactionListeners.add(listener);
  return () => { reactionListeners.delete(listener); };
}

interface ReactionTarget {
  channel_id: string;
  message_id: string;
}

function changeReactions({ channel_id, message_id }: ReactionTarget, change: ReactionChange) {
  const cm = state().channels.get(channel_id);
  if (cm) {
    const index = cm.messages.findIndex((m) => m.id === message_id);
    if (index >= 0) {
      const current = cm.messages[index];
      const next = change(current);
      if (next !== current) updateChannelMessages(channel_id, () => ({ ...cm, messages: cm.messages.with(index, next) }));
    } else if (cm.gameStarter?.id === message_id) {
      const next = change(cm.gameStarter);
      if (next !== cm.gameStarter) updateChannelMessages(channel_id, () => ({ ...cm, gameStarter: next }));
    }
  }
  for (const listener of reactionListeners) listener(channel_id, message_id, change);
}

function reaction(d: ReactionTarget & list.ReactionEvent, add: boolean) {
  const isDM = getChannel(d.channel_id)?.type === ChannelType.DM;
  const user = getCurrentUserId();
  changeReactions(d, (message) => list.react(message, d, add, user, isDM));
}

on<ReactionTarget & list.ReactionEvent>("MESSAGE_REACTION_ADD", (d) => reaction(d, true));
on<ReactionTarget & list.ReactionEvent>("MESSAGE_REACTION_REMOVE", (d) => reaction(d, false));
on<ReactionTarget>("MESSAGE_REACTION_REMOVE_ALL", (d) => changeReactions(d, (message) => list.removeAllReactions(message)));
on<ReactionTarget & { emoji: Emoji }>("MESSAGE_REACTION_REMOVE_EMOJI", (d) =>
  changeReactions(d, (message) => list.removeAllReactions(message, d.emoji)),
);

interface PollVotePayload {
  channel_id: string;
  message_id: string;
  user_id: string;
  answer_id: number | string;
  guild_id?: string;
}

function pollVote(d: PollVotePayload, add: boolean): void {
  const e = { messageId: d.message_id, answerId: Number(d.answer_id), userId: d.user_id };
  updateChannelMessages(d.channel_id, (cm) => list.pollVote(cm, e, add, getCurrentUserId()));
}

on<PollVotePayload>("MESSAGE_POLL_VOTE_ADD", (d) => pollVote(d, true));
on<PollVotePayload>("MESSAGE_POLL_VOTE_REMOVE", (d) => pollVote(d, false));

export function getOwnPollVotes(channelId: string, messageId: string): number[] {
  return (getMessage(channelId, messageId)?.poll?.results?.answer_counts ?? []).filter((c) => c.me_voted).map((c) => c.id);
}

export function applyOwnPollVotes(channelId: string, messageId: string, answerIds: number[]): () => void {
  const userId = getCurrentUserId();
  if (userId == null) return () => undefined;
  const move = (from: number[], to: number[]) =>
    batch(() => {
      for (const id of from) if (!to.includes(id)) emit("MESSAGE_POLL_VOTE_REMOVE", { channel_id: channelId, message_id: messageId, user_id: userId, answer_id: id });
      for (const id of to) if (!from.includes(id)) emit("MESSAGE_POLL_VOTE_ADD", { channel_id: channelId, message_id: messageId, user_id: userId, answer_id: id });
    });
  const previous = getOwnPollVotes(channelId, messageId);
  move(previous, answerIds);
  return () => move(getOwnPollVotes(channelId, messageId), previous);
}

