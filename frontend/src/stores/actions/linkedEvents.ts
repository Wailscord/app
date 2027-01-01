import { timestampFromId } from "@/utils/snowflake";
import { useAccess } from "../channelAccess";
import { defineStore, touch } from "../core";
import { emit, on } from "../dispatcher";
import { validEvent } from "../eventInvites";
import { Active, getGuildEvent, getGuildEvents, Scheduled, useEventVersion, type ScheduledEvent } from "../events";
import { isJoinedGuild } from "../guild";
import { QueueFullError, requestQueue } from "../requestQueue";
import { canViewEvent, fetchEventCounts, loadEventResponses } from "./events";
import { api, DiscordAPIError } from "./messages";

const MINUTE = 60_000;
const COUNTS_AGE = 30 * MINUTE;
const LIMIT = 1024;
const FIRST_EVENT = Date.UTC(2021, 0, 1);

const useLinkedEvents = defineStore(() => ({ v: 0, events: new Map<string, ScheduledEvent>() }));
const unavailable = new Set<string>();
const pending = new Set<string>();
const retries = new Map<string, { delay: number; timer?: ReturnType<typeof setTimeout> }>();
const viewers = new Map<string, Set<() => void>>();
const counted = new Map<string, number>();
const fetches = requestQueue({ active: 4, starts: 5, window: 5_000, waiting: 64 });
const counts = requestQueue({ active: 4, starts: 20, window: 10_000, waiting: 64 });
let session = 0;

const keyOf = (guildId: string, eventId: string) => `${guildId}/${eventId}`;

function remember(event: ScheduledEvent) {
  const { events } = useLinkedEvents.getState();
  const key = keyOf(event.guild_id, event.id);
  events.delete(key);
  events.set(key, event);
  for (const old of events.keys()) {
    if (events.size <= LIMIT) break;
    events.delete(old);
  }
  touch(useLinkedEvents);
}

function wake(key: string) {
  for (const retry of viewers.get(key) ?? []) retry();
}

function plausible(eventId: string) {
  const time = timestampFromId(eventId);
  return time >= FIRST_EVENT && time <= Date.now() + 15 * MINUTE;
}

const known = (guildId: string, eventId: string) =>
  getGuildEvent(guildId, eventId) ?? useLinkedEvents.getState().events.get(keyOf(guildId, eventId));

async function fetchEvent(guildId: string, eventId: string) {
  const key = keyOf(guildId, eventId);
  if (known(guildId, eventId) || pending.has(key) || unavailable.has(key) || retries.get(key)?.timer || !plausible(eventId)) return;
  const started = session;
  pending.add(key);
  try {
    await fetches.run(async () => {
      if (started !== session || known(guildId, eventId)) return;
      const event = await api<ScheduledEvent>("GET", `/guilds/${guildId}/scheduled-events/${eventId}`);
      if (started !== session) return;
      if (!validEvent(event) || event.id !== eventId || event.guild_id !== guildId) unavailable.add(key);
      else if (isJoinedGuild(guildId) && (event.status === Scheduled || event.status === Active)) emit("GUILD_SCHEDULED_EVENT_UPDATE", event);
      else remember(event);
    });
    if (started === session) retries.delete(key);
  } catch (error) {
    if (started !== session) return;
    if (error instanceof QueueFullError) fetches.onSpace(() => wake(key));
    else if (error instanceof DiscordAPIError && [400, 403, 404].includes(error.status)) unavailable.add(key);
    else backOff(key);
  } finally { if (started === session) pending.delete(key); }
}

function backOff(key: string) {
  const previous = retries.get(key)?.delay ?? 10_000;
  const delay = Math.min(10 * MINUTE, previous + 2 * previous * Math.random());
  const timer = setTimeout(() => {
    retries.set(key, { delay });
    wake(key);
  }, delay);
  retries.set(key, { delay, timer });
}

export function watchLinkedEvent(guildId: string, eventId: string, visible: () => boolean) {
  const key = keyOf(guildId, eventId);
  const load = () => { if (visible()) void fetchEvent(guildId, eventId); };
  const watching = viewers.get(key) ?? new Set();
  viewers.set(key, watching.add(load));
  load();
  return () => {
    watching.delete(load);
    if (!watching.size && viewers.get(key) === watching) viewers.delete(key);
  };
}

export async function loadLinkedCounts(guildId: string, eventId: string, occurrenceId?: string) {
  const key = keyOf(guildId, eventId);
  const keys = occurrenceId ? [key, `${key}/${occurrenceId}`] : [key];
  const stale = (entry: string) => Date.now() - (counted.get(entry) ?? 0) >= COUNTS_AGE;
  if (!known(guildId, eventId) || !keys.some(stale)) return;
  const previous = keys.map((entry) => [entry, counted.get(entry)] as const);
  const started = session;
  const undo = () => { for (const [entry, time] of previous) if (time == null) counted.delete(entry); else counted.set(entry, time); };
  const ids = occurrenceId && stale(`${key}/${occurrenceId}`) ? [occurrenceId] : [];
  for (const entry of keys) counted.set(entry, Date.now());
  try {
    const result = await counts.run(() => fetchEventCounts(guildId, eventId, ids));
    if (started !== session) return;
    const event = useLinkedEvents.getState().events.get(key);
    if (!event) return;
    const offsets = new Map(event.countOffsets);
    for (const [id, count] of Object.entries(result.dates)) offsets.set(id, count - result.total);
    remember({ ...event, user_count: result.total, countOffsets: offsets });
  } catch { if (started === session) undo(); }
}

const responses = new Set<string>();
export function loadLinkedResponses(guildId: string) {
  if (responses.has(guildId) || !isJoinedGuild(guildId) || !getGuildEvents(guildId).length) return;
  const started = session;
  responses.add(guildId);
  void loadEventResponses(guildId).catch(() => { if (started === session) responses.delete(guildId); });
}

export function useLinkedEvent(guildId: string, eventId: string) {
  const linked = useLinkedEvents((state) => state.events.get(keyOf(guildId, eventId)));
  useEventVersion();
  return useAccess(() => {
    if (!isJoinedGuild(guildId)) return linked;
    const event = getGuildEvent(guildId, eventId) ?? linked;
    return event && canViewEvent(event) ? event : undefined;
  });
}

on<ScheduledEvent>("GUILD_SCHEDULED_EVENT_UPDATE", (event) => {
  const previous = useLinkedEvents.getState().events.get(keyOf(event.guild_id, event.id));
  if (previous) remember({ ...previous, ...event });
});
on<ScheduledEvent>("GUILD_SCHEDULED_EVENT_DELETE", ({ guild_id, id }) => {
  if (useLinkedEvents.getState().events.delete(keyOf(guild_id, id))) touch(useLinkedEvents);
});
on<{ id: string }>("GUILD_DELETE", ({ id }) => {
  responses.delete(id);
  counted.forEach((_, key) => { if (key.startsWith(`${id}/`)) counted.delete(key); });
});
on("READY", () => {
  responses.clear();
  counted.clear();
  const keys = [...retries.keys()];
  for (const { timer } of retries.values()) clearTimeout(timer);
  retries.clear();
  keys.forEach(wake);
});
on(["LOGOUT", "AUTH_SESSION_CHANGE"], () => {
  session++;
  for (const { timer } of retries.values()) clearTimeout(timer);
  for (const cache of [responses, counted, retries, unavailable, pending]) cache.clear();
  useLinkedEvents.setState({ v: useLinkedEvents.getState().v + 1, events: new Map() });
});
