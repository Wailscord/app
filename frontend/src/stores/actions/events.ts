import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { localInstant } from "@/utils/dates";
import { Permissions } from "@/utils/permissions";
import { getChannel, getGuildChannels, isVoiceChannel } from "../channel";
import { canViewGuildContent, channelBarrier, useAccess } from "../channelAccess";
import { emit, on } from "../dispatcher";
import { makeRule, occurrenceFor, repeatFor, type EventException, type Occurrence, type Repeat } from "../eventRecurrence";
import { Active, canHostEvent, canManageEvent, eventAttendance, External, getGuildEvent, getGuildEvents, Scheduled, Stage, useGuildEvents, Voice, type EventRSVP, type ScheduledEvent } from "../events";
import { getGuild } from "../guild";
import { canInChannel, computePermissions } from "../permission";
import { getCurrentUserId } from "../user";
import { canInviteTo, createInvite } from "./invites";
import { api } from "./messages";

export function canViewEvent(event: ScheduledEvent) {
  if (event.entity_type === External) return event.channel_id == null && canViewGuildContent(event.guild_id);
  const channel = getChannel(event.channel_id);
  if (!channel || channelBarrier(channel, event.guild_id)) return false;
  return (event.entity_type === Stage && channel.type === ChannelType.GUILD_STAGE_VOICE) ||
    (event.entity_type === Voice && channel.type === ChannelType.GUILD_VOICE);
}

export function getAlertEvent(guildId: string, id: string) {
  const event = getGuildEvent(guildId, id);
  if (event?.status !== Active || !canViewEvent(event)) return;
  if (event.channel_id != null && !canInChannel(Permissions.CONNECT, event.channel_id)) return;
  return event;
}

export function useVisibleEvent(guildId: string, id: string) {
  const event = useGuildEvents(guildId).find((item) => item.id === id);
  return useAccess(() => event && canViewEvent(event) ? event : undefined);
}

export function canControlEvent(event: ScheduledEvent) {
  const context = event.entity_type === External ? getGuild(event.guild_id) : getChannel(event.channel_id);
  const me = getCurrentUserId();
  return context != null && me != null && canViewEvent(event) && canManageEvent(computePermissions(context), event, me);
}

export function canEditEvent(event: ScheduledEvent) {
  return event.status === Scheduled && canControlEvent(event);
}

export function canReviseEvent(event: ScheduledEvent) {
  return (event.status === Scheduled || event.status === Active) && canControlEvent(event);
}

export function eventLocations(guildId: string, current?: ScheduledEvent): (Channel | null)[] {
  const guild = getGuild(guildId);
  const me = getCurrentUserId();
  if (!guild || !me || !canViewGuildContent(guildId) || (current && (current.guild_id !== guildId || !canReviseEvent(current)))) return [];
  const locations: (Channel | null)[] = [];
  if (current?.entity_type === External || canHostEvent(computePermissions(guild), External, me, current)) locations.push(null);
  for (const channel of getGuildChannels(guildId)) {
    if (!isVoiceChannel(channel) || channelBarrier(channel, guildId)) continue;
    const type = channel.type === ChannelType.GUILD_STAGE_VOICE ? Stage : Voice;
    if (channel.id === current?.channel_id || canHostEvent(computePermissions(channel), type, me, current)) locations.push(channel);
  }
  return locations;
}

const loads = new Map<string, Promise<void>>();
on(["READY", "LOGOUT"], () => loads.clear());
on<{ id: string }>("GUILD_DELETE", ({ id }) => loads.delete(id));

export function loadEvents(guildId: string): Promise<void> {
  const loading = loads.get(guildId);
  if (loading) return loading;
  if (!canViewGuildContent(guildId)) return Promise.reject(new Error(t("RW4lJz")));
  const before = getGuildEvents(guildId);
  const pending = Promise.all([
    api<ScheduledEvent[]>("GET", `/guilds/${guildId}/scheduled-events`, undefined, { with_user_count: ["true"] }),
    api<EventRSVP[]>("GET", "/users/@me/scheduled-events", undefined, { guild_ids: [guildId] }),
  ]).then(([events, responses]) => {
    if (loads.get(guildId) !== pending || !canViewGuildContent(guildId)) return;
    emit("GUILD_EVENTS_LOADED", { guildId, before, events, responses });
  }).finally(() => {
    if (loads.get(guildId) === pending) loads.delete(guildId);
  });
  loads.set(guildId, pending);
  return pending;
}

export async function loadEventResponses(guildId: string) {
  const account = getCurrentUserId();
  const responses = await api<EventRSVP[]>("GET", "/users/@me/scheduled-events", undefined, { guild_ids: [guildId] });
  if (account === getCurrentUserId() && canViewGuildContent(guildId)) emit("GUILD_EVENT_RESPONSES_LOADED", { guildId, responses });
}

export interface EventDraft {
  name: string;
  description: string;
  channelId: string | null;
  location: string;
  start: string;
  end: string;
  repeat?: Repeat;
  image?: string | null;
}

type Times = Pick<EventDraft, "start" | "end">;

function eventTimes(draft: Times, endRequired: boolean, originalStart?: string, originalEnd?: string | null, started = false) {
  const start = localInstant(draft.start, originalStart);
  const end = localInstant(draft.end, originalEnd);
  if (!start) throw new Error(t("M73YyN"));
  if (!started && Date.parse(start) <= Date.now()) throw new Error(t("AXR5Ss"));
  if ((endRequired || draft.end) && !end) throw new Error(t("H16p/w"));
  if (end && Date.parse(end) <= Date.parse(start)) throw new Error(t("LpjF4K"));
  return { start, end };
}

function eventRule(current: ScheduledEvent | undefined, repeat: Repeat | undefined, start: string) {
  const rule = current?.recurrence_rule;
  const previous = repeatFor(rule);
  if (rule && current?.scheduled_start_time === start && (repeat == null || repeat === previous)) return rule;
  return makeRule(repeat ?? previous, start);
}

export async function saveEvent(guildId: string, draft: EventDraft, id?: string): Promise<ScheduledEvent> {
  const current = id == null ? undefined : getGuildEvent(guildId, id);
  if (id != null && !current) throw new Error(t("Pj7Xrv"));
  const target = eventLocations(guildId, current).find((channel) => (channel?.id ?? null) === draft.channelId);
  if (target === undefined) throw new Error(t("RW4lJz"));
  const name = draft.name.trim();
  const location = draft.location.trim();
  if (!name || name.length > 100) throw new Error(t("GoV0uR"));
  if (!target && (!location || location.length > 100)) throw new Error(t("C4KzmQ"));
  const started = current?.status === Active;
  if (started && (draft.channelId !== current.channel_id || localInstant(draft.start, current.scheduled_start_time) !== current.scheduled_start_time)) {
    throw new Error(t("yutP5U"));
  }
  const { start, end } = eventTimes(draft, !target, current?.scheduled_start_time, current?.scheduled_end_time, started);
  const body = {
    name, description: draft.description.trim() || null, image: draft.image, privacy_level: 2,
    scheduled_start_time: start, scheduled_end_time: end,
    recurrence_rule: eventRule(current, draft.repeat, start),
    entity_type: !target ? External : target.type === ChannelType.GUILD_STAGE_VOICE ? Stage : Voice,
    channel_id: draft.channelId, entity_metadata: target ? null : { location },
  };
  const base = `/guilds/${guildId}/scheduled-events`;
  const account = getCurrentUserId();
  const event = current ? await api<ScheduledEvent>("PATCH", `${base}/${current.id}`, body) : await api<ScheduledEvent>("POST", base, body);
  if (account !== getCurrentUserId() || !canViewGuildContent(guildId)) throw new Error(t("RW4lJz"));
  if (!event?.id || event.guild_id !== guildId || (current && event.id !== current.id)) throw new Error(t("+gWbn7"));
  const latest = getGuildEvent(guildId, event.id);
  if (!current && !latest) emit("GUILD_SCHEDULED_EVENT_CREATE", event);
  if (current && latest?.status === current.status && latest.name === current.name && latest.description === current.description &&
    latest.channel_id === current.channel_id && latest.entity_metadata?.location === current.entity_metadata?.location &&
    latest.scheduled_start_time === current.scheduled_start_time && latest.scheduled_end_time === current.scheduled_end_time &&
    latest.recurrence_rule === current.recurrence_rule) {
    const updated = { ...event, user_count: latest.user_count ?? event.user_count };
    if (latest.guild_scheduled_event_exceptions !== current.guild_scheduled_event_exceptions) {
      updated.guild_scheduled_event_exceptions = latest.guild_scheduled_event_exceptions;
    }
    emit("GUILD_SCHEDULED_EVENT_UPDATE", updated);
  }
  return event;
}

function inviteChannel(event: ScheduledEvent) {
  if (event.channel_id) return getChannel(event.channel_id);
  const system = getChannel(getGuild(event.guild_id)?.system_channel_id);
  return [system, ...getGuildChannels(event.guild_id)].find((channel) => channel?.type === ChannelType.GUILD_TEXT && canInviteTo(event.guild_id, channel));
}

export function canShareEvent(event: ScheduledEvent) {
  return canInviteTo(event.guild_id, inviteChannel(event));
}

export async function createEventInvite(event: ScheduledEvent) {
  const channel = inviteChannel(event);
  if (!channel) throw new Error(t("RiiKV0"));
  return (await createInvite(event.guild_id, channel.id, { max_age: 604800, max_uses: 0, temporary: false }, "Guild Events")).code;
}

export async function cancelEvent(guildId: string, id: string) {
  const event = getGuildEvent(guildId, id);
  if (!event || !canEditEvent(event)) throw new Error(t("RW4lJz"));
  const account = getCurrentUserId();
  await api("DELETE", `/guilds/${guildId}/scheduled-events/${id}`);
  if (account === getCurrentUserId() && getGuildEvent(guildId, id)) emit("GUILD_SCHEDULED_EVENT_DELETE", event);
}

type DateChange = "cancel" | "restore" | Times;

function datePatch(date: Occurrence, change: DateChange) {
  if (typeof change === "string") {
    const previous = date.exception;
    if (change === "restore" && !previous?.scheduled_start_time && !previous?.scheduled_end_time) return null;
    return {
      is_canceled: change === "cancel",
      scheduled_start_time: previous?.scheduled_start_time,
      scheduled_end_time: previous?.scheduled_end_time,
    };
  }
  const { start, end } = eventTimes(change, date.end != null, date.start, date.end);
  const moved = Date.parse(start) !== Date.parse(date.originalStart);
  const changedEnd = end != null && (!date.originalEnd || Date.parse(end) !== Date.parse(date.originalEnd));
  if (!moved && !changedEnd) return null;
  const inherit = date.exception ? null : undefined;
  return { is_canceled: false, scheduled_start_time: moved ? start : inherit, scheduled_end_time: changedEnd ? end : inherit };
}

export async function changeOccurrence(guildId: string, eventId: string, id: string, change: DateChange) {
  const event = getGuildEvent(guildId, eventId);
  const date = event && occurrenceFor(event, id);
  if (!event || !date || !canEditEvent(event) || date.canceled !== (change === "restore")) throw new Error(t("RW4lJz"));
  if (Date.parse(date.start) <= Date.now()) throw new Error(t("Pj7Xrv"));
  const body = datePatch(date, change);
  if (!date.exception && !body) return;
  const path = `/guilds/${guildId}/scheduled-events/${eventId}/exceptions`;
  const method = !date.exception ? "POST" : body ? "PATCH" : "DELETE";
  const result = await api<EventException | null>(method, date.exception ? `${path}/${id}` : path,
    date.exception ? body ?? undefined : { original_scheduled_start_time: date.originalStart, ...body });
  const latest = getGuildEvent(guildId, eventId);
  const current = latest && occurrenceFor(latest, id);
  if (!latest || !canViewEvent(latest) || !current || current.exception !== date.exception) return;
  if (method === "DELETE") {
    emit("GUILD_SCHEDULED_EVENT_EXCEPTION_DELETE", date.exception);
    return;
  }
  if (!result || result.guild_id !== guildId || result.event_id !== eventId || result.event_exception_id !== id) {
    throw new Error(t("+gWbn7"));
  }
  emit(date.exception ? "GUILD_SCHEDULED_EVENT_EXCEPTION_UPDATE" : "GUILD_SCHEDULED_EVENT_EXCEPTION_CREATE", result);
}

interface EventCounts {
  guild_scheduled_event_count: number;
  guild_scheduled_event_exception_counts: Record<string, number>;
}

export async function fetchEventCounts(guildId: string, eventId: string, ids: string[]) {
  const counts = await api<EventCounts>("GET", `/guilds/${guildId}/scheduled-events/${eventId}/users/counts`, undefined, { guild_scheduled_event_exception_ids: ids });
  const total = counts.guild_scheduled_event_count;
  const dates = counts.guild_scheduled_event_exception_counts ?? {};
  if (!Number.isInteger(total) || ids.some((id) => !Number.isInteger(dates[id]))) throw new Error(t("+gWbn7"));
  const event = getGuildEvent(guildId, eventId);
  if (event && canViewEvent(event)) emit("GUILD_SCHEDULED_EVENT_USER_COUNTS_FETCH_SUCCESS", { before: event, total, dates });
  return { total, dates };
}

const fetchingCounts = new WeakMap<ScheduledEvent, Promise<void>>();
export async function loadEventCounts(event: ScheduledEvent, ids: string[]): Promise<void> {
  const busy = fetchingCounts.get(event);
  if (busy) return busy;
  if (event !== getGuildEvent(event.guild_id, event.id) || !canViewEvent(event)) return;
  const missing = ids.filter((id) => !event.countOffsets?.has(id) && occurrenceFor(event, id));
  if (!missing.length) return;
  const request = fetchEventCounts(event.guild_id, event.id, missing).then(() => undefined).finally(() => fetchingCounts.delete(event));
  fetchingCounts.set(event, request);
  return request;
}

export async function setEventInterest(guildId: string, id: string, interested: boolean, occurrenceId?: string) {
  const event = getGuildEvent(guildId, id);
  const user_id = getCurrentUserId();
  if (!user_id || !event || !canViewEvent(event) || event.status !== Scheduled) throw new Error(t("RW4lJz"));
  if (occurrenceId != null) {
    const date = occurrenceFor(event, occurrenceId);
    if (!date || date.canceled || Date.parse(date.start) <= Date.now()) throw new Error(t("Pj7Xrv"));
  }
  const current = eventAttendance(event, occurrenceId);
  if (current.interested === interested) return;
  const remove = occurrenceId ? interested === !!event.interested : !interested;
  const path = `/guilds/${guildId}/scheduled-events/${id}${occurrenceId ? `/${occurrenceId}` : ""}/users/@me`;
  const response = Number(remove ? current.interested : interested);
  if (remove) await api("DELETE", path);
  else await api("PUT", path, { response });
  const latest = getGuildEvent(guildId, id);
  if (!latest || !canViewEvent(latest) || user_id !== getCurrentUserId()) return;
  const now = eventAttendance(latest, occurrenceId);
  if (now.interested !== current.interested || now.override !== current.override) return;
  emit(remove ? "GUILD_SCHEDULED_EVENT_USER_REMOVE" : "GUILD_SCHEDULED_EVENT_USER_ADD", {
    guild_id: guildId, guild_scheduled_event_id: id, guild_scheduled_event_exception_id: occurrenceId, user_id, response,
  });
}
