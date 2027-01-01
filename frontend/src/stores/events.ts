import type { GuildScheduledEvent, User } from "@/discord/types";
import { hasPermission, Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import type { EventException, RecurrenceRule } from "./eventRecurrence";
import { defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { getCurrentUserId } from "./user";

export const Stage = 1, Voice = 2, External = 3;
export const Scheduled = 1, Active = 2, Completed = 3;

export function eventLink(guildId: string, id: string, occurrenceId?: string) {
  return `https://discord.com/events/${guildId}/${id}${occurrenceId ? `/${occurrenceId}` : ""}`;
}

export const eventImage = (event: Pick<ScheduledEvent, "id" | "image">, size = 1024) =>
  event.image ? `https://cdn.discordapp.com/guild-events/${event.id}/${encodeURIComponent(event.image)}.webp?size=${size}` : undefined;

export interface ScheduledEvent extends GuildScheduledEvent {
  entity_id?: string | null;
  privacy_level?: number;
  creator_id?: string | null;
  creator?: User;
  entity_metadata?: { location?: string } | null;
  user_count?: number;
  image?: string | null;
  interested?: boolean;
  recurrence_rule?: RecurrenceRule | null;
  guild_scheduled_event_exceptions?: EventException[];
  overrides?: ReadonlyMap<string, boolean>;
  countOffsets?: ReadonlyMap<string, number>;
}

export interface EventRSVP {
  guild_id: string;
  guild_scheduled_event_id: string;
  guild_scheduled_event_exception_id?: string | null;
  user_id: string;
  response?: number;
}

export function canHostEvent(permissions: bigint, type: number, userId: string, moving?: ScheduledEvent): boolean {
  if (moving && !canModifyEvent(permissions, moving, userId)) return false;
  if (type === External) return hasPermission(permissions, Permissions.CREATE_EVENTS);
  const voice = Permissions.VIEW_CHANNEL | Permissions.CONNECT | Permissions.CREATE_EVENTS;
  return hasPermission(permissions, type === Stage ? voice | Permissions.MUTE_MEMBERS | Permissions.MOVE_MEMBERS | Permissions.MANAGE_CHANNELS : voice);
}

export function canManageEvent(permissions: bigint, event: ScheduledEvent, userId: string): boolean {
  return hasPermission(permissions, Permissions.MANAGE_EVENTS) ||
    ((event.creator_id ?? event.creator?.id) === userId && hasPermission(permissions, Permissions.CREATE_EVENTS));
}

export function canModifyEvent(permissions: bigint, event: ScheduledEvent, userId: string): boolean {
  return event.status === Scheduled && canManageEvent(permissions, event, userId);
}

type EventList = readonly ScheduledEvent[];
const empty: EventList = [];
export const useEventStore = defineStore(() => ({ v: 0, byGuild: new Map<string, EventList>(), responsesLoaded: new Set<string>() }));
export const getGuildEvents = (guildId: string) => useEventStore.getState().byGuild.get(guildId) ?? empty;
export const useGuildEvents = (guildId: string) => useEventStore(() => getGuildEvents(guildId));
export const useEventVersion = () => useEventStore((s) => s.v);
export const useEventResponsesLoaded = (guildId: string | undefined) => useEventStore(() => guildId != null && useEventStore.getState().responsesLoaded.has(guildId));
export const getGuildEvent = (guildId: string, id: string) => getGuildEvents(guildId).find((event) => event.id === id);

function replace(guildId: string, events: ScheduledEvent[]) {
  events.sort((a, b) => b.status - a.status || Date.parse(a.scheduled_start_time) - Date.parse(b.scheduled_start_time));
  useEventStore.getState().byGuild.set(guildId, events);
  touch(useEventStore);
}

const upcoming = (event: ScheduledEvent) => event.status === Scheduled || event.status === Active;

type EventGuild = { id: string; guild_scheduled_events?: ScheduledEvent[] };
function hydrate(guild: EventGuild) {
  if (Array.isArray(guild.guild_scheduled_events)) {
    replace(guild.id, guild.guild_scheduled_events.filter((event) => event.guild_id === guild.id && upcoming(event)));
  }
}

on<{ guilds: EventGuild[] }>("READY", ({ guilds }) => {
  useEventStore.getState().byGuild.clear();
  useEventStore.getState().responsesLoaded.clear();
  for (const guild of guilds) hydrate(guild);
  touch(useEventStore);
});
on<EventGuild>("GUILD_CREATE", hydrate);
on<{ id: string }>("GUILD_DELETE", ({ id }) => {
  const state = useEventStore.getState();
  const events = state.byGuild.delete(id);
  const responses = state.responsesLoaded.delete(id);
  if (events || responses) touch(useEventStore);
});

type Loaded = { guildId: string; before: EventList; events: ScheduledEvent[]; responses: EventRSVP[] };

function applyResponses(guildId: string, next: ReadonlyMap<string, ScheduledEvent>, responses: EventRSVP[]) {
  const overrides = new Map<string, Map<string, boolean>>();
  for (const r of responses) {
    if (r.guild_id !== guildId || (r.user_id != null && r.user_id !== getCurrentUserId())) continue;
    const event = next.get(r.guild_scheduled_event_id);
    if (!event) continue;
    const id = r.guild_scheduled_event_exception_id;
    const interested = r.response == null || r.response === 1;
    if (id == null) event.interested = interested;
    else if (event.recurrence_rule && snowflake(id)) {
      let dates = overrides.get(event.id);
      if (!dates) {
        dates = new Map();
        overrides.set(event.id, dates);
        event.overrides = dates;
      }
      dates.set(id, interested);
    }
  }
}

on<Pick<Loaded, "guildId" | "responses">>("GUILD_EVENT_RESPONSES_LOADED", ({ guildId, responses }) => {
  const next = new Map(getGuildEvents(guildId).map((event) => [event.id, { ...event, interested: false, overrides: undefined }]));
  applyResponses(guildId, next, responses);
  useEventStore.getState().responsesLoaded.add(guildId);
  replace(guildId, [...next.values()]);
});

on<Loaded>("GUILD_EVENTS_LOADED", ({ guildId, before, events, responses }) => {
  const current = getGuildEvents(guildId);
  const next = new Map<string, ScheduledEvent>();
  for (const event of events) {
    if (event.guild_id === guildId && upcoming(event)) next.set(event.id, { ...event, interested: false });
  }
  applyResponses(guildId, next, responses);
  if (current !== before) {
    const old = new Map(before.map((event) => [event.id, event]));
    for (const event of current) {
      if (event !== old.get(event.id)) next.set(event.id, { ...next.get(event.id), ...event });
      old.delete(event.id);
    }
    for (const id of old.keys()) next.delete(id);
  }
  useEventStore.getState().responsesLoaded.add(guildId);
  replace(guildId, [...next.values()]);
});

on<ScheduledEvent>(["GUILD_SCHEDULED_EVENT_CREATE", "GUILD_SCHEDULED_EVENT_UPDATE"], (event) => {
  const list = getGuildEvents(event.guild_id);
  const previous = list.find((item) => item.id === event.id);
  const next = list.filter((item) => item !== previous);
  const updated = { ...previous, ...event };
  if (!updated.recurrence_rule && previous?.recurrence_rule) {
    delete updated.overrides;
    delete updated.countOffsets;
    delete updated.guild_scheduled_event_exceptions;
  }
  if (upcoming(updated)) next.push(updated);
  replace(event.guild_id, next);
});

on<ScheduledEvent>("GUILD_SCHEDULED_EVENT_DELETE", ({ guild_id, id }) => {
  replace(guild_id, getGuildEvents(guild_id).filter((event) => event.id !== id));
});

function changeEvent(guildId: string, id: string, update: (event: ScheduledEvent) => ScheduledEvent) {
  const list = getGuildEvents(guildId);
  const index = list.findIndex((event) => event.id === id);
  if (index < 0) return;
  const updated = update(list[index]);
  if (updated === list[index]) return;
  useEventStore.getState().byGuild.set(guildId, list.with(index, updated));
  touch(useEventStore);
}

function changeException(item: EventException, remove: boolean) {
  changeEvent(item.guild_id, item.event_id, (event) => {
    if (!event.recurrence_rule || !snowflake(item.event_exception_id)) return event;
    const dates = event.guild_scheduled_event_exceptions ?? [];
    const index = dates.findIndex((e) => e.event_exception_id === item.event_exception_id);
    if (remove && index < 0) return event;
    const next = remove ? dates.toSpliced(index, 1) : index < 0 ? [...dates, item] : dates.with(index, item);
    return { ...event, guild_scheduled_event_exceptions: next };
  });
}
on<EventException>(["GUILD_SCHEDULED_EVENT_EXCEPTION_CREATE", "GUILD_SCHEDULED_EVENT_EXCEPTION_UPDATE"], (d) => changeException(d, false));
on<EventException>("GUILD_SCHEDULED_EVENT_EXCEPTION_DELETE", (d) => changeException(d, true));

type Counts = { before: ScheduledEvent; total: number; dates: Record<string, number> };
on<Counts>("GUILD_SCHEDULED_EVENT_USER_COUNTS_FETCH_SUCCESS", ({ before, total, dates }) => {
  changeEvent(before.guild_id, before.id, (event) => {
    if (event !== before) return event;
    const offsets = new Map(event.countOffsets);
    for (const [id, count] of Object.entries(dates)) offsets.set(id, count - total);
    return { ...event, user_count: total, countOffsets: offsets };
  });
});

export function eventAttendance(event: ScheduledEvent, id?: string) {
  const override = id ? event.overrides?.get(id) : undefined;
  const interested = override ?? !!event.interested;
  const offset = id ? event.countOffsets?.get(id) ?? (Number(interested) - Number(!!event.interested)) : 0;
  return { interested, override, count: event.user_count == null ? undefined : Math.max(0, event.user_count + offset) };
}

function dateResponse(event: ScheduledEvent, id: string, d: EventRSVP, add: boolean, own: boolean) {
  if (!event.recurrence_rule || !snowflake(id)) return event;
  const old = event.overrides?.get(id);
  const value = d.response == null || d.response === 1;
  const next = add ? value : undefined;
  if (own && old === next) return event;
  const updated = { ...event };
  if (own) {
    const overrides = new Map(event.overrides);
    if (next == null) overrides.delete(id);
    else overrides.set(id, next);
    updated.overrides = overrides;
  }
  const offset = event.countOffsets?.get(id);
  if (offset != null || !own) {
    const delta = own ? Number(next ?? !!event.interested) - Number(old ?? !!event.interested) : (add === value ? 1 : -1);
    const base = offset ?? (Number(old ?? !!event.interested) - Number(!!event.interested));
    updated.countOffsets = new Map(event.countOffsets).set(id, base + delta);
  }
  return updated;
}

function rsvp(d: EventRSVP, add: boolean) {
  changeEvent(d.guild_id, d.guild_scheduled_event_id, (event) => {
    const own = d.user_id === getCurrentUserId();
    const id = d.guild_scheduled_event_exception_id;
    if (id != null) return dateResponse(event, id, d, add, own);
    const interested = add && (d.response == null || d.response === 1);
    if (own && event.interested === interested) return event;
    const delta = interested ? 1 : -1;
    const updated = { ...event };
    if (own) {
      updated.interested = interested;
      if (event.overrides?.size && event.countOffsets?.size) {
        const offsets = new Map(event.countOffsets);
        for (const key of event.overrides.keys()) {
          const offset = offsets.get(key);
          if (offset != null) offsets.set(key, offset - delta);
        }
        updated.countOffsets = offsets;
      }
    }
    if (event.user_count != null) updated.user_count = Math.max(0, event.user_count + delta);
    return updated;
  });
}
on<EventRSVP>("GUILD_SCHEDULED_EVENT_USER_ADD", (d) => rsvp(d, true));
on<EventRSVP>("GUILD_SCHEDULED_EVENT_USER_REMOVE", (d) => rsvp(d, false));
