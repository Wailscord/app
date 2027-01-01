import type { Emoji, Message, Reaction } from "@/discord/types";
import type { SendMessageInput } from "@/platform/types";
import { compareIds } from "@/utils/snowflake";
import { hasFlag, isHistoryMessage, MessageFlags } from "@/views/chat/constants";

export type MessageSendState = "SENDING" | "SEND_FAILED";

export interface ClientMessage extends Message {
  state?: MessageSendState;
  pendingSend?: SendMessageInput & { nonce: string };
  failureCode?: number;
  failureMessage?: string;
  deleted?: boolean;
}

export type LoadKind = "initial" | "before" | "after" | "around";

export interface ChannelMessages {
  channelId: string;
  messages: ClientMessage[];
  threadPreview?: Message;
  gameStarter?: ClientMessage | null;
  ephemeral?: readonly ClientMessage[];
  ready: boolean;
  loading: LoadKind | null;
  hasMoreBefore: boolean;
  hasMoreAfter: boolean;
  jumpTargetId: string | null;
  jumpFlash?: boolean;
  jumpSequence: number;
  lastSendId?: string;
  arrivedDuringLoad?: readonly ClientMessage[];
  receivedDuringRefresh?: readonly string[];
  cached: boolean;
  liveOnly: boolean;
  error: boolean;
}

export function emptyChannel(channelId: string): ChannelMessages {
  return {
    channelId,
    messages: [],
    ready: false,
    loading: null,
    hasMoreBefore: true,
    hasMoreAfter: false,
    jumpTargetId: null,
    jumpSequence: 0,
    cached: false,
    liveOnly: false,
    error: false,
  };
}

export const LOADED_LIMIT = 200;
export const KEPT_MESSAGES = 150;

export function hasPresent(cm: ChannelMessages): boolean {
  return cm.ready && !cm.hasMoreAfter;
}

function byId(a: Message, b: Message): number {
  return compareIds(a.id, b.id);
}

function mergeSorted(list: ClientMessage[], incoming: Message[], ephemeral?: readonly ClientMessage[], hasMoreBefore = false): ClientMessage[] {
  const map = new Map<string, ClientMessage>();
  for (const m of list) map.set(m.id, m);
  for (const m of incoming) map.set(m.id, m);
  if (ephemeral?.length) {
    let oldest: ClientMessage | undefined;
    if (hasMoreBefore) {
      for (const m of map.values()) {
        if (isHistoryMessage(m) && (!oldest || byId(m, oldest) < 0)) oldest = m;
      }
    }
    for (const m of ephemeral) {
      if (!map.has(m.id) && (!oldest || byId(m, oldest) > 0)) map.set(m.id, m);
    }
  }
  return [...map.values()].sort(byId);
}

function matchesSend(pending: ClientMessage, message: Message): boolean {
  return pending.state != null && message.nonce != null && pending.author.id === message.author.id &&
    String(pending.nonce) === String(message.nonce);
}

function keepOnRefresh(cm: ChannelMessages, page: Message[]): ClientMessage[] {
  return cm.messages.filter((m) => m.state != null
    ? !page.some((entry) => matchesSend(m, entry))
    : cm.receivedDuringRefresh?.includes(m.id));
}

export function loadStart(cm: ChannelMessages, kind: LoadKind, jumpTargetId: string | null = null, jumpFlash?: boolean): ChannelMessages {
  return {
    ...cm,
    loading: kind,
    error: false,
    arrivedDuringLoad: undefined,
    jumpTargetId: kind === "around" ? jumpTargetId : cm.jumpTargetId,
    jumpFlash: kind === "around" ? jumpFlash : cm.jumpFlash,
  };
}

export interface LoadResult {
  messages: Message[];
  kind: LoadKind;
  limit: number;
  around?: string;
}

export function loadSuccess(cm: ChannelMessages, r: LoadResult): ChannelMessages {
  const page = r.messages;
  let hasMoreBefore = r.kind === "around" || (page.length === r.limit && (r.kind === "before" || r.kind === "initial"));
  let hasMoreAfter = r.kind === "around" || (r.kind === "after" && page.length === r.limit);
  if (r.kind === "around" && r.around != null) {
    const half = Math.floor(r.limit / 2);
    const ids = [...new Set([r.around, ...page.map((m) => m.id)])].sort(compareIds);
    const idx = ids.indexOf(r.around);
    if (idx < half + (r.limit % 2) - 1) hasMoreBefore = false;
    if (page.length - idx < half) hasMoreAfter = false;
  }
  if (r.kind === "before") hasMoreAfter = cm.hasMoreAfter;
  if (r.kind === "after") hasMoreBefore = cm.hasMoreBefore;
  const previous = r.kind === "initial" ? keepOnRefresh(cm, page) : r.kind === "around" ? cm.messages.filter((m) => m.state != null) : cm.messages;
  const arrived = r.kind === "after" && !hasMoreAfter ? cm.arrivedDuringLoad ?? [] : [];
  return {
    ...cm,
    arrivedDuringLoad: undefined,
    receivedDuringRefresh: undefined,
    threadPreview: hasMoreAfter && cm.threadPreview && !page.some((m) => m.id === cm.threadPreview?.id) ? cm.threadPreview : undefined,
    gameStarter: hasMoreBefore && cm.gameStarter !== undefined && !page.some((m) => m.id === cm.channelId) ? cm.gameStarter : undefined,
    messages: mergeSorted([...previous, ...arrived], page, hasMoreAfter ? undefined : cm.ephemeral, hasMoreBefore),
    ready: true,
    loading: null,
    cached: false,
    liveOnly: false,
    hasMoreBefore,
    hasMoreAfter,
    jumpTargetId: r.kind === "around" ? (r.around ?? null) : r.kind === "initial" ? null : cm.jumpTargetId,
    jumpSequence: r.kind === "around" ? cm.jumpSequence + 1 : cm.jumpSequence,
  };
}

export function loadFailure(cm: ChannelMessages): ChannelMessages {
  return { ...cm, arrivedDuringLoad: undefined, loading: null, error: true };
}

export function trim(cm: ChannelMessages, start: number, end: number): ChannelMessages {
  const { messages, liveOnly } = cm;
  const last = liveOnly ? messages.length : end;
  if (start <= 0 && last >= messages.length) return cm;
  return {
    ...cm,
    messages: messages.filter((m, i) => (i >= start && i < last) || m.state != null),
    gameStarter: messages.slice(0, start).find((m) => m.id === cm.channelId) ?? cm.gameStarter,
    threadPreview: last < messages.length && !cm.hasMoreAfter ? messages.findLast(isHistoryMessage) : cm.threadPreview,
    hasMoreBefore: cm.hasMoreBefore || (start > 0 && !liveOnly),
    hasMoreAfter: cm.hasMoreAfter || last < messages.length,
  };
}

export function receive(cm: ChannelMessages, message: ClientMessage, open = false): ChannelMessages {
  if (message.state == null && hasFlag(message.flags, MessageFlags.EPHEMERAL)) {
    const replies = cm.ephemeral ?? [];
    const index = replies.findIndex((m) => m.id === message.id);
    const ephemeral = index < 0 ? [...replies, message] : replies.with(index, message);
    const evicted = ephemeral.length > 50 ? ephemeral.shift() : undefined;
    const messages = hasPresent(cm) ? mergeSorted(cm.messages, [message]) : cm.messages;
    if (evicted && messages !== cm.messages) {
      const i = messages.findIndex((m) => m.id === evicted.id);
      if (i !== -1) messages.splice(i, 1);
    }
    return { ...cm, ephemeral, messages };
  }
  if (message.state != null) {
    const messages = mergeSorted(cm.messages, [message]);
    const follow = message.state === "SENDING" && messages.at(-1) === message && cm.messages.at(-1)?.id !== message.id;
    return { ...cm, ready: true, cached: !cm.ready || cm.cached, messages, lastSendId: follow ? message.id : cm.lastSendId };
  }
  const pending = message.nonce == null ? -1 : cm.messages.findIndex((m) => matchesSend(m, message));
  const refreshing = cm.loading === "initial";
  if (pending < 0 && !hasPresent(cm) && !refreshing) {
    return cm.loading === "after" ? { ...cm, arrivedDuringLoad: [...cm.arrivedDuringLoad ?? [], message] } : cm;
  }
  const previous = pending < 0 ? cm.messages : cm.messages.toSpliced(pending, 1);
  const messages = mergeSorted(previous, [message]);
  let receivedDuringRefresh = cm.receivedDuringRefresh;
  if ((refreshing || cm.hasMoreAfter || cm.loading === "around") && !receivedDuringRefresh?.includes(message.id)) {
    receivedDuringRefresh = [...receivedDuringRefresh ?? [], message.id];
  }
  const next = { ...cm, messages, receivedDuringRefresh };
  return !open && cm.loading == null && messages.length > LOADED_LIMIT + KEPT_MESSAGES ? trim(next, messages.length - KEPT_MESSAGES, messages.length) : next;
}

export function update(cm: ChannelMessages, patch: Partial<Message> & { id: string }): ChannelMessages {
  const i = cm.messages.findIndex((m) => m.id === patch.id);
  const j = cm.ephemeral?.findIndex((m) => m.id === patch.id) ?? -1;
  const previous = i < 0 ? cm.ephemeral?.[j] : cm.messages[i];
  if (!previous) {
    if (cm.gameStarter?.id === patch.id) return { ...cm, gameStarter: { ...cm.gameStarter, ...patch } };
    if (cm.threadPreview?.id !== patch.id) return cm;
    return { ...cm, threadPreview: { ...cm.threadPreview, ...patch } };
  }
  const message = { ...previous, ...patch };
  if (j >= 0 && !hasFlag(message.flags, MessageFlags.EPHEMERAL)) message.flags = (message.flags ?? 0) | MessageFlags.EPHEMERAL;
  return {
    ...cm,
    messages: i < 0 ? cm.messages : cm.messages.with(i, message),
    ephemeral: j < 0 ? cm.ephemeral : cm.ephemeral?.with(j, message),
  };
}

export function remove(cm: ChannelMessages, ids: ReadonlySet<string>): ChannelMessages {
  const messages = cm.messages.filter((m) => !ids.has(m.id));
  const ephemeral = cm.ephemeral?.some((m) => ids.has(m.id)) ? cm.ephemeral.filter((m) => !ids.has(m.id)) : cm.ephemeral;
  const arrived = cm.arrivedDuringLoad?.some((m) => ids.has(m.id)) ? cm.arrivedDuringLoad.filter((m) => !ids.has(m.id)) : cm.arrivedDuringLoad;
  const threadPreview = cm.threadPreview && ids.has(cm.threadPreview.id) ? undefined : cm.threadPreview;
  const gameStarter = cm.hasMoreBefore && ids.has(cm.channelId) ? null : cm.gameStarter;
  if (messages.length === cm.messages.length && ephemeral === cm.ephemeral && arrived === cm.arrivedDuringLoad && threadPreview === cm.threadPreview && gameStarter === cm.gameStarter) return cm;
  return { ...cm, messages: messages.length === cm.messages.length ? cm.messages : messages, ephemeral, arrivedDuringLoad: arrived, threadPreview, gameStarter };
}

export function sendFailed(cm: ChannelMessages, nonce: string, code?: number, message?: string): ChannelMessages {
  const i = cm.messages.findIndex((m) => m.state != null && String(m.nonce) === nonce);
  if (i < 0) return cm;
  const failed: ClientMessage = { ...cm.messages[i], state: "SEND_FAILED", failureCode: code, failureMessage: message };
  return { ...cm, messages: cm.messages.with(i, failed) };
}

export const ReactionType = { NORMAL: 0, BURST: 1, VOTE: 2 } as const;

export interface ReactionEvent {
  emoji: Emoji;
  user_id: string;
  type?: number;
  burst?: boolean;
  burst_colors?: string[];
}

export interface ClientReaction extends Reaction {
  burst_count?: number;
  me_vote?: boolean;
  count_details: Reaction["count_details"] & { vote?: number };
}

export function sameEmoji(a: Emoji, b: Emoji): boolean {
  return a.id != null || b.id != null ? a.id === b.id : a.name === b.name;
}

export function emptyReaction(emoji: Emoji): ClientReaction {
  return { emoji, count: 0, burst_count: 0, me: false, me_burst: false, burst_colors: [], count_details: { normal: 0, burst: 0 } };
}

function addTo(r: ClientReaction, self: boolean, type: number, colors: string[] | undefined): ClientReaction | null {
  const d = { ...r.count_details };
  if (type === ReactionType.BURST) {
    if (self && r.me_burst) {
      return !r.burst_colors?.length && colors?.length ? { ...r, burst_colors: colors } : null;
    }
    const burst = d.burst + 1;
    d.burst = burst;
    const burst_colors = r.burst_colors?.length ? r.burst_colors : (colors ?? []);
    return { ...r, burst_count: burst, count_details: d, me_burst: r.me_burst || self, burst_colors };
  }
  if (type === ReactionType.VOTE) {
    if (self && r.me_vote === true) return null;
    d.vote = (d.vote ?? 0) + 1;
    return { ...r, count_details: d, me_vote: r.me_vote === true || self };
  }
  if (self && r.me) return null;
  const count = d.normal + 1;
  d.normal = count;
  return { ...r, count, count_details: d, me: r.me || self };
}

function removeFrom(r: ClientReaction, self: boolean, type: number): ClientReaction | null {
  const d = { ...r.count_details };
  if (type === ReactionType.BURST) {
    if (!d.burst || (self && !r.me_burst)) return r;
    const burst = d.burst - 1;
    d.burst = burst;
    return { ...r, burst_count: burst, count_details: d, me_burst: self ? false : r.me_burst };
  }
  if (type === ReactionType.VOTE) {
    if (!d.vote || (self && r.me_vote !== true)) return r;
    d.vote--;
    return { ...r, count_details: d, me_vote: self ? false : r.me_vote };
  }
  if (!d.normal || (self && !r.me)) return r;
  const count = d.normal - 1;
  d.normal = count;
  return { ...r, count, count_details: d, me: self ? false : r.me };
}

function otherReacted(r: ClientReaction, type: number) {
  const counts = r.count_details;
  if (type === ReactionType.BURST) return counts.burst > Number(r.me_burst);
  if (type === ReactionType.VOTE) return (counts.vote ?? 0) > Number(r.me_vote === true);
  return counts.normal > Number(r.me);
}

export function react(msg: Message, e: ReactionEvent, add: boolean, currentUserId: string | null, isDM = false): Message {
  const type = e.type ?? (e.burst ? ReactionType.BURST : ReactionType.NORMAL);
  if (type === 3) return msg;
  const self = e.user_id === currentUserId;
  const reactions: ClientReaction[] = msg.reactions ?? [];
  const j = reactions.findIndex((r) => sameEmoji(r.emoji, e.emoji));
  if (j < 0 && !add) return msg;
  const existing = j >= 0 ? reactions[j] : emptyReaction(e.emoji);
  if (add && isDM && !self && j >= 0 && otherReacted(existing, type)) return msg;
  const next = add ? addTo(existing, self, type, e.burst_colors) : removeFrom(existing, self, type);
  if (next == null || next === existing) return msg;
  const { normal, burst, vote } = next.count_details;
  if (!normal && !burst && !vote) return { ...msg, reactions: reactions.toSpliced(j, 1) };
  return { ...msg, reactions: j >= 0 ? reactions.with(j, next) : [...reactions, next] };
}

export function removeAllReactions(msg: Message, emoji?: Emoji): Message {
  if (!msg.reactions?.length) return msg;
  if (!emoji) return { ...msg, reactions: [] };
  const index = msg.reactions.findIndex((r) => sameEmoji(r.emoji, emoji));
  return index < 0 ? msg : { ...msg, reactions: msg.reactions.toSpliced(index, 1) };
}

export interface PollVoteEvent {
  messageId: string;
  answerId: number;
  userId: string;
}

export function pollVote(cm: ChannelMessages, e: PollVoteEvent, add: boolean, currentUserId: string | null): ChannelMessages {
  const i = cm.messages.findIndex((m) => m.id === e.messageId);
  const poll = i >= 0 ? cm.messages[i].poll : undefined;
  if (poll == null) return cm;
  const self = e.userId === currentUserId;
  const counts = poll.results?.answer_counts ?? [];
  const j = counts.findIndex((c) => c.id === e.answerId);
  const prev = j >= 0 ? counts[j] : { id: e.answerId, count: 0, me_voted: false };
  if (self && prev.me_voted === add) return cm;
  const next = { ...prev, count: prev.count + (add ? 1 : -1), me_voted: self ? add : prev.me_voted };
  let list: typeof counts;
  if (next.count <= 0) list = j >= 0 ? counts.toSpliced(j, 1) : counts;
  else list = j >= 0 ? counts.with(j, next) : [...counts, next];
  const results = { is_finalized: poll.results?.is_finalized ?? false, answer_counts: list };
  return { ...cm, messages: cm.messages.with(i, { ...cm.messages[i], poll: { ...poll, results } }) };
}
