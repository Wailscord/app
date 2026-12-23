import { compareIds, idFromTimestamp } from "@/utils/snowflake";
import { canViewEvent } from "./actions/events";
import { api } from "./actions/messages";
import { canViewGuildContent } from "./channelAccess";
import { defineStore, getOrCreate, touch } from "./core";
import { on } from "./dispatcher";
import { getGuildEvent, getGuildEvents, useEventVersion, type ScheduledEvent } from "./events";
import { getGuild } from "./guild";
import { entriesOf, isPartial, type ReadyPayload } from "./normalize";
import { getCurrentUserId } from "./user";
import { getSettings, isCategoryMuted, isChannelMuted, isMuteActive } from "./userGuildSettings";

interface EventCursor {
  confirmed?: string;
  pending?: { id: string }[];
}

export interface UnreadEvents {
  kind: "events";
  id: string;
  guildId: string;
  state: EventCursor;
  after: string;
  through: string;
  first: null;
  mentions: number;
  priority: 5;
}

const useCursors = defineStore(() => ({ v: 0, account: "", byGuild: new Map<string, EventCursor>() }));
const cursors = () => useCursors.getState().byGuild;
const cursorFor = (guildId: string) => getOrCreate(cursors(), guildId, (): EventCursor => ({}));
export const useEventReadVersion = () => useEventVersion() + useCursors((s) => s.v);

on<ReadyPayload>("READY", ({ user, read_state }) => {
  const state = useCursors.getState();
  if (state.account === user.id && isPartial(read_state)) {
    for (const [id, cursor] of state.byGuild) state.byGuild.set(id, { confirmed: cursor.confirmed });
  } else state.byGuild.clear();
  state.account = user.id;
  for (const entry of entriesOf(read_state)) {
    if (entry.read_state_type === 1) state.byGuild.set(entry.id, { confirmed: entry.last_acked_id });
  }
  touch(useCursors);
});

on<{ id: string; unavailable?: boolean }>("GUILD_DELETE", ({ id, unavailable }) => {
  const state = cursors().get(id);
  if (!state) return;
  if (unavailable) cursors().set(id, { confirmed: state.confirmed });
  else cursors().delete(id);
  touch(useCursors);
});

function advance(state: EventCursor, id: string) {
  if (compareIds(id, state.confirmed) <= 0) return;
  state.confirmed = id;
  const pending = state.pending;
  if (pending?.length) pending.splice(0, pending.findLastIndex((item) => compareIds(item.id, id) <= 0) + 1);
  touch(useCursors);
}

on<{ resource_id: string; ack_type: number; entity_id: string }>("GUILD_FEATURE_ACK", (ack) => {
  if (ack.ack_type === 1) advance(cursorFor(ack.resource_id), ack.entity_id);
});

function afterId(guildId: string, state: EventCursor | undefined) {
  const ack = state?.pending?.at(-1)?.id ?? state?.confirmed;
  if (ack && ack !== "0") return ack;
  const joined = Date.parse(getGuild(guildId)?.joined_at ?? "");
  if (Number.isFinite(joined)) return idFromTimestamp(joined);
}

function allowed(guildId: string) {
  const settings = getSettings(guildId);
  return !settings.mute_scheduled_events && !isMuteActive(settings) && canViewGuildContent(guildId);
}

function visible(event: ScheduledEvent) {
  const { guild_id, channel_id } = event;
  return canViewEvent(event) && (channel_id == null || (!isChannelMuted(guild_id, channel_id) && !isCategoryMuted(guild_id, channel_id)));
}

export function unreadEvents(guildId: string): UnreadEvents | undefined {
  const list = getGuildEvents(guildId);
  if (!list.length || !allowed(guildId)) return;
  const after = afterId(guildId, cursors().get(guildId));
  if (!after) return;
  let through = after;
  let mentions = 0;
  for (const event of list) {
    if (compareIds(event.id, after) <= 0 || !visible(event)) continue;
    if (compareIds(event.id, through) > 0) through = event.id;
    mentions++;
  }
  if (!mentions) return;
  return { kind: "events", id: guildId, guildId, state: cursorFor(guildId), after, through, first: null, mentions, priority: 5 };
}

export function visibleEvents({ state, guildId, after, through }: UnreadEvents): ScheduledEvent[] {
  if (state !== cursors().get(guildId) || !allowed(guildId)) return [];
  const current = afterId(guildId, state);
  if (!current || compareIds(current, through) >= 0) return [];
  const start = compareIds(current, after) > 0 ? current : after;
  return getGuildEvents(guildId).filter((event) =>
    compareIds(event.id, start) > 0 && compareIds(event.id, through) <= 0 && visible(event),
  ).sort((a, b) => compareIds(a.id, b.id));
}

function markFrom(entry: UnreadEvents) {
  if (entry.state !== cursors().get(entry.guildId)) return;
  const live = unreadEvents(entry.guildId);
  if (live?.through === entry.through && compareIds(live.after, entry.after) >= 0) return live.after;
}

export const canMarkEvents = (entry: UnreadEvents) => markFrom(entry) != null;

const undo = new WeakMap<UnreadEvents, string>();

export function beginEventAck(entry: UnreadEvents) {
  const after = markFrom(entry);
  if (!after) return;
  const { guildId, state, through } = entry;
  const pending = state.pending ??= [];
  const write = { id: through };
  pending.push(write);
  touch(useCursors);
  return (accepted: boolean) => {
    if (cursors().get(guildId) !== state) return;
    if (accepted) {
      advance(state, through);
      undo.set(entry, after);
    } else {
      const index = pending.indexOf(write);
      if (index < 0) return;
      pending.splice(index, 1);
      touch(useCursors);
    }
  };
}

const postAck = (guildId: string, id: string) => api("POST", `/guilds/${guildId}/ack/1/${id}`, {});

export async function markEvents(entry: UnreadEvents): Promise<void> {
  const settle = beginEventAck(entry);
  if (!settle) return;
  let accepted = false;
  try {
    await postAck(entry.guildId, entry.through);
    accepted = true;
  } finally {
    settle(accepted);
  }
}

export async function restoreEvents(entry: UnreadEvents): Promise<void> {
  const { guildId, state, through } = entry;
  const after = undo.get(entry);
  const canRestore = () => {
    const event = getGuildEvent(guildId, through);
    return state === cursors().get(guildId) && state.confirmed === through && !state.pending?.length &&
      event != null && allowed(guildId) && visible(event);
  };
  if (!after || !canRestore()) return;
  await postAck(guildId, after);
  if (!canRestore()) return;
  undo.delete(entry);
  state.confirmed = after;
  touch(useCursors);
}

on<ScheduledEvent>("GUILD_SCHEDULED_EVENT_CREATE", (event) => {
  if (event.creator_id == null || event.creator_id !== getCurrentUserId()) return;
  const entry = unreadEvents(event.guild_id);
  if (entry?.through === event.id) void markEvents(entry).catch((err) => console.error("[readstate] event ack failed", err));
});
