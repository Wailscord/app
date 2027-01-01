import { ChannelType } from "@/discord/types";
import type { APIResponse } from "@/platform/types";
import { eventStartAt, makeRule, occurrenceFor, upcomingDates, type EventException, type RecurrenceRule } from "@/stores/eventRecurrence";
import { Active, canHostEvent, canManageEvent, canModifyEvent, Completed, External, Scheduled, Stage, Voice, type ScheduledEvent } from "@/stores/events";
import { computeFromInputs } from "@/stores/permission";
import type { StageInstance } from "@/stores/stage";
import { hasPermission, Permissions } from "@/utils/permissions";
import { compareIds, idFromTimestamp, timestampFromId } from "@/utils/snowflake";
import { dispatch } from "../emitter";
import { G, GUILDS, type GuildFixture } from "../fixtures/guilds";
import { linkedEventGuild, linkedEventIds, linkedEventMode } from "../fixtures/linkDemos";
import { ALL_USERS, ME, U } from "../fixtures/users";
import { canViewGuild, channelPermissions } from "../permissions";
import type { MockState } from "../state";
import { DAY, HOUR, MINUTE, NOW, iso, sf } from "../util";
import { fail, isRecord, noContent, notFound, ok, type Req, type Route } from "./core";

const common = { privacy_level: 2, status: Scheduled, entity_metadata: null, image: null, recurrence_rule: null, scheduled_end_time: null };
const mode = new URLSearchParams(globalThis.location?.search).get("events");
let failNextStart = mode === "retry";
const liveStart = mode === "live" || mode === "retry" ? Math.floor(Date.now() / 1000) * 1000 + 5 * MINUTE : undefined;
const swapTime = liveStart ?? NOW + 3 * DAY;
const swapStart = iso(swapTime);
const events: ScheduledEvent[] = [
  {
    ...common, id: sf(NOW - 3 * DAY, 7), guild_id: G.lounge.id, creator_id: liveStart == null ? G.lounge.properties.owner_id : ME.id,
    name: "Community call", description: "Roadmap, demos and Q&A.", scheduled_start_time: iso(liveStart ?? NOW + 2 * DAY),
    channel_id: G.lounge.ch.stage, entity_type: Stage, entity_id: G.lounge.ch.stage, user_count: 34,
  },
  {
    ...common, id: sf(NOW - DAY, 8), guild_id: G.homelab.id, creator_id: U.kai.id,
    name: "Rack tours", description: "Show us your setup. I'll start with the new four-node cluster.",
    channel_id: G.homelab.ch.vc_lounge, entity_type: Voice, scheduled_start_time: iso(liveStart ?? NOW + 4 * HOUR), user_count: 3,
  },
  {
    ...common, id: sf(NOW - DAY, 9), guild_id: G.homelab.id, creator_id: ME.id,
    name: "Hardware swap", description: "Bring your spare drives, switches and cables.",
    channel_id: null, entity_type: External, entity_metadata: { location: "Makerspace, workshop 2" },
    scheduled_start_time: swapStart, scheduled_end_time: iso(swapTime + 2 * HOUR), user_count: 2,
    recurrence_rule: makeRule("weekly", swapStart), guild_scheduled_event_exceptions: [],
  },
];

if (mode === "invite-active" || mode === "invite-ended") {
  events[1].status = mode === "invite-active" ? Active : Completed;
  events[1].scheduled_start_time = iso(NOW - 10 * MINUTE);
}
if (mode === "invite-canceled") {
  const event = events[2];
  event.guild_scheduled_event_exceptions = [{
    guild_id: event.guild_id, event_id: event.id, event_exception_id: idFromTimestamp(Date.parse(event.scheduled_start_time)), is_canceled: true,
  }];
}

export function mockInvitedEvent(guildId: string, eventId: string) {
  return events.find((event) => event.guild_id === guildId && event.id === eventId);
}

type Responses = Map<string | undefined, 0 | 1>;
const responses = new Map<string, Responses>([[events[1].id, new Map<string | undefined, 0 | 1>([[undefined, 1]])]]);
let sequence = 400;

function permissions(g: GuildFixture, channelId: string | null) {
  const channel = g.channels.find((c) => c.id === channelId);
  if (channelId != null && !channel) return 0n;
  const member = g.members.find((m) => m.user_id === ME.id);
  return computeFromInputs({
    guild: g.properties, member, roles: new Map(g.roles.map((role) => [role.id, role])),
    overwrites: channel?.permission_overwrites ?? [], userId: ME.id, currentUserId: ME.id,
    currentUserMfa: ME.mfa_enabled === true, currentUserIsGuest: ((member?.flags ?? 0) & 16) !== 0,
  });
}

export function mockGuildEvents(guild: GuildFixture): ScheduledEvent[] {
  if (!canViewGuild(guild)) return [];
  return events.filter((event) => event.guild_id === guild.id &&
    (event.entity_type === External || hasPermission(permissions(guild, event.channel_id), Permissions.VIEW_CHANNEL)));
}

function response(event: ScheduledEvent, dateId: string | undefined, value: number) {
  return {
    guild_id: event.guild_id, guild_scheduled_event_id: event.id, user_id: ME.id, response: value,
    guild_scheduled_event_exception_id: dateId ?? null,
  };
}

function ownResponses({ query }: Req) {
  const result = [];
  for (const guild of GUILDS) {
    if (query.guild_ids && !query.guild_ids.includes(guild.id)) continue;
    for (const event of mockGuildEvents(guild)) {
      const mine = responses.get(event.id);
      if (mine) for (const [dateId, value] of mine) result.push(response(event, dateId, value));
    }
  }
  return ok(result);
}

function validRule(rule: unknown): rule is RecurrenceRule {
  return isRecord(rule) && typeof rule.start === "string" && Number.isFinite(Date.parse(rule.start)) &&
    typeof rule.frequency === "number" && [0, 1, 2, 3].includes(rule.frequency) &&
    typeof rule.interval === "number" && Number.isInteger(rule.interval) && rule.interval > 0;
}

const denied = () => fail(403, 50013, "Missing Permissions");
const invalid = () => fail(400, 50035, "Invalid event details");
const unknownEvent = () => fail(404, 10070, "Unknown Guild Scheduled Event");

function removeEvent(event: ScheduledEvent) {
  events.splice(events.indexOf(event), 1);
  responses.delete(event.id);
}

function finish(event: ScheduledEvent): ScheduledEvent {
  if (event.recurrence_rule) {
    const limit = (event.guild_scheduled_event_exceptions?.length ?? 0) + 1;
    const { dates } = upcomingDates(event, limit, Date.parse(event.scheduled_start_time) + 1);
    const next = dates.find((date) => !date.canceled);
    if (next) return {
      ...event, status: Scheduled, scheduled_start_time: next.originalStart, scheduled_end_time: next.originalEnd,
      ...(event.entity_type === Stage && { entity_id: null }),
    };
  }
  return { ...event, status: Completed };
}

function changeStatus(event: ScheduledEvent, status: unknown, access: bigint, stageId?: string) {
  if (!canManageEvent(access, event, ME.id)) return denied();
  let next: ScheduledEvent;
  if (status === Active && event.status === Scheduled) {
    const start = eventStartAt(event);
    if (start == null || start > Date.now() + 15 * MINUTE) return invalid();
    if (event.channel_id && events.some((item) => item.channel_id === event.channel_id && item.status === Active)) return invalid();
    if (failNextStart) {
      failNextStart = false;
      return fail(503, 0, "Could not start the event. Try again.");
    }
    next = { ...event, status, ...(stageId && { entity_id: stageId }) };
  } else if (status === Completed && event.status === Active) {
    next = finish(event);
  } else return invalid();
  if (next.status === Completed) removeEvent(event);
  else events[events.indexOf(event)] = next;
  return ok(next);
}

export function changeStageEvent(stage: StageInstance, status: typeof Active | typeof Completed, access: bigint) {
  const event = events.find((item) => item.guild_id === stage.guild_id && item.id === stage.guild_scheduled_event_id);
  if (!event) return unknownEvent();
  if (event.entity_type !== Stage || event.channel_id !== stage.channel_id ||
    (status === Completed && event.entity_id !== stage.id)) return invalid();
  return changeStatus(event, status, access, stage.id);
}

const farEvents: ScheduledEvent[] = [
  { ...common, id: linkedEventIds[0], guild_id: linkedEventGuild, creator_id: U.nova.id, name: "Lantern festival", description: "Meet at the bridge. **Bring a light.**",
    channel_id: null, entity_type: External, entity_metadata: { location: "Old harbor" }, scheduled_start_time: iso(NOW + 2 * DAY), scheduled_end_time: iso(NOW + 2 * DAY + HOUR), user_count: 58 },
  { ...common, id: linkedEventIds[1], guild_id: linkedEventGuild, creator_id: U.nova.id, name: "Spring market", description: "", status: Completed,
    channel_id: null, entity_type: External, entity_metadata: { location: "Town square" }, scheduled_start_time: iso(NOW - 2 * DAY), scheduled_end_time: iso(NOW - DAY), user_count: 140 },
];

function handle({ method, params: [guildId, id], body }: Req, s: MockState) {
  if (linkedEventMode && guildId === linkedEventGuild) {
    const event = method === "GET" && farEvents.find((entry) => entry.id === id);
    return event ? ok(event) : unknownEvent();
  }
  const guild = GUILDS.find((g) => g.id === guildId);
  if (!guild || !canViewGuild(guild)) return notFound("Guild");
  if (method === "GET" && !id) return ok(mockGuildEvents(guild));
  const current = id ? mockGuildEvents(guild).find((event) => event.id === id) : undefined;
  if (id && !current) return unknownEvent();
  if (method === "GET") return ok(current);
  if (method === "PATCH" && current && body.status !== undefined) {
    if (Object.keys(body).length !== 1) return invalid();
    let access: bigint;
    if (current.entity_type === External && current.channel_id === null) {
      access = permissions(guild, null);
    } else if (current.entity_type === Voice && current.channel_id) {
      const room = s.channels.get(current.channel_id);
      if (!room || room.id !== current.channel_id || room.guild_id !== guild.id || room.type !== ChannelType.GUILD_VOICE) return invalid();
      access = channelPermissions(s)(room);
      if ((room.nsfw && !ME.nsfw_allowed) || !hasPermission(access, Permissions.VIEW_CHANNEL) ||
        (body.status === Active && !hasPermission(access, Permissions.CONNECT))) return denied();
    } else return invalid();
    const result = changeStatus(current, body.status, access);
    if (result.status === 200) dispatch("GUILD_SCHEDULED_EVENT_UPDATE", result.body);
    return result;
  }
  if (method === "POST" && body.status !== undefined && body.status !== Scheduled) return invalid();
  if (current && !canModifyEvent(permissions(guild, current.channel_id), current, ME.id)) return denied();
  if (current && method === "DELETE") {
    removeEvent(current);
    dispatch("GUILD_SCHEDULED_EVENT_DELETE", current);
    return noContent();
  }
  const { name, description, channel_id, entity_type, entity_metadata, scheduled_start_time, scheduled_end_time } = { ...current, ...body };
  const rule = body.recurrence_rule === undefined ? current?.recurrence_rule : body.recurrence_rule;
  if (rule != null && !validRule(rule)) return invalid();
  if (typeof name !== "string" || !name.trim() || name.length > 100 ||
    (description != null && (typeof description !== "string" || description.length > 1000)) ||
    typeof scheduled_start_time !== "string" || !(Date.parse(scheduled_start_time) > Date.now()) ||
    (scheduled_end_time != null && (typeof scheduled_end_time !== "string" || !(Date.parse(scheduled_end_time) > Date.parse(scheduled_start_time))))) return invalid();
  let metadata = null;
  if (entity_type === External) {
    if (channel_id !== null || !scheduled_end_time || !isRecord(entity_metadata) || typeof entity_metadata.location !== "string" ||
      !entity_metadata.location.trim() || entity_metadata.location.length > 100) return invalid();
    metadata = { location: entity_metadata.location };
  } else {
    if ((entity_type !== Voice && entity_type !== Stage) || entity_metadata != null ||
      !guild.channels.some((c) => c.id === channel_id && c.type === (entity_type === Stage ? ChannelType.GUILD_STAGE_VOICE : ChannelType.GUILD_VOICE))) return invalid();
  }
  if (channel_id !== null && typeof channel_id !== "string") return invalid();
  if ((!current || channel_id !== current.channel_id) && !canHostEvent(permissions(guild, channel_id), entity_type, ME.id, current)) return denied();
  const event: ScheduledEvent = {
    ...common, ...(current ?? { id: sf(Date.now(), ++sequence), guild_id: guildId, creator_id: ME.id, user_count: 0 }),
    name, description: description ?? null, channel_id, entity_type, entity_metadata: metadata,
    scheduled_start_time, scheduled_end_time: scheduled_end_time ?? null, recurrence_rule: rule ?? null,
  };
  if (current?.recurrence_rule && body.recurrence_rule !== undefined) {
    event.guild_scheduled_event_exceptions = (current.guild_scheduled_event_exceptions ?? [])
      .filter((item) => occurrenceFor(event, item.event_exception_id));
    const mine = responses.get(event.id);
    if (mine) for (const dateId of mine.keys()) {
      if (dateId && !occurrenceFor(event, dateId)) mine.delete(dateId);
    }
  }
  if (current) events[events.indexOf(current)] = event;
  else events.push(event);
  dispatch(current ? "GUILD_SCHEDULED_EVENT_UPDATE" : "GUILD_SCHEDULED_EVENT_CREATE", event);
  return ok(event);
}

function withEvent(handler: (req: Req, event: ScheduledEvent, guild: GuildFixture) => APIResponse) {
  return (req: Req) => {
    const [guildId, id, dateId] = req.params;
    const guild = GUILDS.find((g) => g.id === guildId);
    if (!guild) return notFound("Guild");
    const event = mockGuildEvents(guild).find((item) => item.id === id);
    if (!event) return unknownEvent();
    if (dateId && !occurrenceFor(event, dateId)) return notFound("Occurrence");
    return handler(req, event, guild);
  };
}

const exception = withEvent(({ method, params, body }, event, guild) => {
  if (!canModifyEvent(permissions(guild, event.channel_id), event, ME.id)) return denied();
  const invalid = () => fail(400, 50035, "Invalid event exception");
  let dateId = params[2];
  if (method === "POST") {
    const original = body.original_scheduled_start_time;
    if (typeof original !== "string" || !Number.isFinite(Date.parse(original))) return invalid();
    dateId = idFromTimestamp(Math.floor(Date.parse(original) / 1000) * 1000);
    if (!occurrenceFor(event, dateId)) return invalid();
  }
  const list = event.guild_scheduled_event_exceptions ?? [];
  const previous = list.find((item) => item.event_exception_id === dateId);
  if (method === "POST" && previous) return invalid();
  if (method !== "POST" && !previous) return notFound("Event Exception");
  const next = list.filter((item) => item.event_exception_id !== dateId);
  if (method === "DELETE") {
    events[events.indexOf(event)] = { ...event, guild_scheduled_event_exceptions: next };
    dispatch("GUILD_SCHEDULED_EVENT_EXCEPTION_DELETE", previous);
    return noContent();
  }
  const { is_canceled, scheduled_start_time, scheduled_end_time } = { ...previous, ...body };
  if (typeof is_canceled !== "boolean" ||
    (scheduled_start_time != null && (typeof scheduled_start_time !== "string" || !(Date.parse(scheduled_start_time) > Date.now()))) ||
    (scheduled_end_time != null && (typeof scheduled_end_time !== "string" ||
      !(Date.parse(scheduled_end_time) > (scheduled_start_time ? Date.parse(scheduled_start_time) : timestampFromId(dateId)))))) return invalid();
  const item: EventException = {
    guild_id: event.guild_id, event_id: event.id, event_exception_id: dateId, is_canceled,
    scheduled_start_time: scheduled_start_time ?? null, scheduled_end_time: scheduled_end_time ?? null,
  };
  next.push(item);
  events[events.indexOf(event)] = { ...event, guild_scheduled_event_exceptions: next };
  dispatch(previous ? "GUILD_SCHEDULED_EVENT_EXCEPTION_UPDATE" : "GUILD_SCHEDULED_EVENT_EXCEPTION_CREATE", item);
  return ok(item);
});

const eventCounts = withEvent(({ query }, event) => {
  const mine = responses.get(event.id);
  const base = event.user_count ?? 0;
  const series = mine?.get(undefined) ?? 0;
  const dates: Record<string, number> = {};
  for (const id of query.guild_scheduled_event_exception_ids ?? []) {
    if (!occurrenceFor(event, id)) return notFound("Occurrence");
    dates[id] = base - series + (mine?.get(id) ?? series);
  }
  return ok({ guild_scheduled_event_count: base, guild_scheduled_event_exception_counts: dates });
});

const members = withEvent(({ params: [, id, dateId], query }, event, guild) => {
  const mine = responses.get(id);
  if (dateId) {
    const value = mine?.get(dateId);
    if (value == null || compareIds(ME.id, query.after?.[0]) <= 0) return ok([]);
    return ok([{ ...response(event, dateId, value), user: ME, member: guild.members.find((m) => m.user_id === ME.id) }]);
  }
  const interested = mine?.get(undefined) === 1;
  const byId = new Map(guild.members.map((member) => [member.user_id, member]));
  const users = ALL_USERS.filter((user) => !user.bot && user.id !== ME.id && byId.has(user.id))
    .slice(0, (event.user_count ?? 0) - Number(interested));
  if (interested) users.push(ME);
  const limit = Math.min(100, Math.max(1, Number(query.limit?.[0] ?? 100)));
  return ok(users.sort((a, b) => compareIds(a.id, b.id))
    .filter((user) => compareIds(user.id, query.after?.[0]) > 0)
    .slice(0, limit)
    .map((user) => ({
      guild_scheduled_event_id: id, user,
      ...(query.with_member?.[0] === "true" && { member: byId.get(user.id) }),
    })));
});

const rsvp = withEvent(({ method, params: [, id, dateId], body }, event) => {
  const mine = responses.get(id);
  const previous = mine?.get(dateId);
  const value = method === "PUT" ? body.response : previous;
  if (method === "DELETE" && previous == null) return noContent();
  if (value !== 0 && value !== 1) return fail(400, 50035, "Invalid response");
  if (method === "PUT") {
    if (value === previous) return noContent();
    if (mine) mine.set(dateId, value);
    else responses.set(id, new Map([[dateId, value]]));
  } else {
    mine?.delete(dateId);
    if (!mine?.size) responses.delete(id);
  }
  if (!dateId) {
    const user_count = (event.user_count ?? 0) + (method === "PUT" ? value : 0) - (previous ?? 0);
    events[events.indexOf(event)] = { ...event, user_count };
  }
  dispatch(method === "PUT" ? "GUILD_SCHEDULED_EVENT_USER_ADD" : "GUILD_SCHEDULED_EVENT_USER_REMOVE",
    response(event, dateId, value));
  return noContent();
});

const collection = /^\/guilds\/(\d+)\/scheduled-events$/;
const item = /^\/guilds\/(\d+)\/scheduled-events\/(\d+)$/;
const user = /^\/guilds\/(\d+)\/scheduled-events\/(\d+)(?:\/(\d+))?\/users\/@me$/;
const exceptionItem = /^\/guilds\/(\d+)\/scheduled-events\/(\d+)\/exceptions\/(\d+)$/;
export const eventRoutes: Route[] = [
  { method: "GET", pattern: collection, handler: handle },
  { method: "POST", pattern: collection, handler: handle },
  { method: "GET", pattern: item, handler: handle },
  { method: "PATCH", pattern: item, handler: handle },
  { method: "DELETE", pattern: item, handler: handle },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/scheduled-events\/(\d+)\/exceptions$/, handler: exception },
  { method: "PATCH", pattern: exceptionItem, handler: exception },
  { method: "DELETE", pattern: exceptionItem, handler: exception },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/scheduled-events\/(\d+)\/users\/counts$/, handler: (req) => linkedEventMode && req.params[0] === linkedEventGuild
    ? ok({ guild_scheduled_event_count: 58, guild_scheduled_event_exception_counts: {} }) : eventCounts(req) },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/scheduled-events\/(\d+)(?:\/(\d+))?\/users$/, handler: members },
  { method: "PUT", pattern: user, handler: rsvp },
  { method: "DELETE", pattern: user, handler: rsvp },
  { method: "GET", pattern: /^\/users\/@me\/scheduled-events$/, handler: ownResponses },
];
