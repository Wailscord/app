import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { mockTransport, request } from "@/platform/mock";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { mockState } from "@/platform/mock/state";
import type { GatewayDispatch } from "@/platform/types";
import { dispatch, emit } from "@/stores";
import { canStartEvent, endEvent, startEvent } from "@/stores/actions/eventLifecycle";
import { loadEventMembers } from "@/stores/actions/eventMembers";
import { cancelEvent, canEditEvent, canViewEvent, changeOccurrence, eventLocations, loadEventCounts, loadEvents, saveEvent, setEventInterest, type EventDraft } from "@/stores/actions/events";
import { currentOccurrenceId, makeRule, occurrenceFor, repeatFor, upcomingDates } from "@/stores/eventRecurrence";
import { Active, eventAttendance, eventLink, External, getGuildEvent, getGuildEvents, Scheduled, Stage, Voice, type ScheduledEvent } from "@/stores/events";
import { getStage } from "@/stores/stage";
import { localTime } from "@/utils/dates";
import { Permissions, STAGE_MODERATOR } from "@/utils/permissions";
import { idFromTimestamp } from "@/utils/snowflake";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({
  DiscordService: service,
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
}));

const guildId = "11";
const voice = { id: "22", type: 2, guild_id: guildId };
const start = Date.UTC(2035, 6, 12, 12);
const draft: EventDraft = {
  name: "Planning session", description: "", location: "Library", channelId: null,
  start: localTime(start), end: localTime(start + 3600000),
};
const event: ScheduledEvent = {
  id: "44", name: "Workshop", status: Scheduled, creator_id: "33", guild_id: guildId, channel_id: voice.id,
  entity_type: Voice, user_count: 7, scheduled_start_time: new Date(start).toISOString(), scheduled_end_time: null,
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(start - 86400000);
  service.request.mockReset().mockImplementation(request);
  const permissions = Permissions.VIEW_CHANNEL | Permissions.CONNECT | Permissions.CREATE_EVENTS;
  emit("READY", { user: ME, guilds: [{ id: guildId, owner_id: "33", channels: [voice],
    roles: [{ id: guildId, permissions: String(permissions) }], guild_scheduled_events: [event] }] });
});
afterEach(() => { emit("LOGOUT", {}); vi.useRealTimers(); });

test("creator rights are scoped to the event channel and do not confer manager rights", async () => {
  expect(canEditEvent(event)).toBe(false);
  await expect(cancelEvent(guildId, event.id)).rejects.toThrow();
  await expect(saveEvent(guildId, draft, event.id)).rejects.toThrow();
  const own = { ...event, creator_id: ME.id };
  expect(canEditEvent(own)).toBe(true);
  emit("CHANNEL_UPDATE", { ...voice, permission_overwrites: [{ id: guildId, type: 0, allow: "0", deny: String(Permissions.CREATE_EVENTS) }] });
  expect(canEditEvent(own)).toBe(false);
  expect(eventLocations(guildId)).toEqual([null]);
  emit("CHANNEL_UPDATE", { ...voice, permission_overwrites: [{ id: guildId, type: 0, allow: String(Permissions.MANAGE_EVENTS), deny: String(Permissions.CREATE_EVENTS) }] });
  expect(canEditEvent(event)).toBe(true);
  expect(canEditEvent({ ...event, status: 2 })).toBe(false);
  expect(eventLocations(guildId, event)).toEqual([expect.objectContaining({ id: voice.id })]);
  await expect(saveEvent(guildId, draft, event.id)).rejects.toThrow();
  emit("CHANNEL_UPDATE", { ...voice, permission_overwrites: [{ id: guildId, type: 0, allow: String(Permissions.MANAGE_EVENTS), deny: String(Permissions.VIEW_CHANNEL) }] });
  expect(canViewEvent(event)).toBe(false);
  await expect(cancelEvent(guildId, event.id)).rejects.toThrow();
  await expect(setEventInterest(guildId, event.id, true)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("starting a voice event requires the current schedule and permission to connect", async () => {
  const own = { ...event, creator_id: ME.id };
  emit("GUILD_SCHEDULED_EVENT_UPDATE", own);
  vi.setSystemTime(start - 900001);
  expect(canStartEvent(own)).toBe(false);
  vi.setSystemTime(start - 900000);
  expect(canStartEvent(own)).toBe(true);
  emit("CHANNEL_UPDATE", { ...voice, permission_overwrites: [{ id: ME.id, type: 1, allow: "0", deny: String(Permissions.CONNECT) }] });
  await expect(startEvent(own)).rejects.toThrow();
  emit("CHANNEL_UPDATE", { ...voice, permission_overwrites: [] });
  emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...own, scheduled_start_time: new Date(start - 60000).toISOString() });
  await expect(startEvent(own)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("a changed event cannot start from an old confirmation or auto-join after a pending start", async () => {
  const own = { ...event, creator_id: ME.id, privacy_level: 2 };
  emit("GUILD_SCHEDULED_EVENT_UPDATE", own);
  vi.setSystemTime(start);
  await expect(startEvent({ ...own, privacy_level: 1 })).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  service.request.mockResolvedValueOnce({ status: 200, body: { ...own, status: Active } });
  const pending = startEvent(own);
  emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...own, name: "Another meeting" });
  expect(await pending).toBeUndefined();
  expect(getGuildEvent(guildId, own.id)).toMatchObject({ name: "Another meeting", status: Active });
});

test("a failed start can be retried, but an older response cannot revive a canceled event", async () => {
  const own = { ...event, creator_id: ME.id };
  emit("GUILD_SCHEDULED_EVENT_UPDATE", own);
  vi.setSystemTime(start);
  service.request.mockResolvedValueOnce({ status: 503, body: { message: "Unavailable" } })
    .mockResolvedValueOnce({ status: 200, body: { ...own, status: 2 } });
  await expect(startEvent(own)).rejects.toThrow("Unavailable");
  expect(getGuildEvent(guildId, own.id)?.status).toBe(Scheduled);
  const pending = startEvent(own);
  emit("GUILD_SCHEDULED_EVENT_DELETE", own);
  expect(await pending).toBeUndefined();
  expect(getGuildEvent(guildId, own.id)).toBeUndefined();
});

test("completing a recurring event advances the date without clearing interest or ending the next occurrence", async () => {
  const series = { ...event, creator_id: ME.id, channel_id: null, entity_type: External, interested: true,
    recurrence_rule: makeRule("weekly", event.scheduled_start_time) };
  emit("GUILD_SCHEDULED_EVENT_UPDATE", series);
  vi.setSystemTime(start);
  const active = { ...series, status: 2 };
  const next = new Date(start + 7 * 86400000).toISOString();
  const { interested, ...wire } = series;
  service.request.mockResolvedValueOnce({ status: 200, body: active })
    .mockResolvedValueOnce({ status: 200, body: { ...wire, scheduled_start_time: next } });
  expect(await startEvent(series)).toMatchObject(active);
  await endEvent(active);
  expect(getGuildEvent(guildId, series.id)).toMatchObject({ interested, scheduled_start_time: next, status: Scheduled });
  emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...active, scheduled_start_time: next });
  await expect(endEvent(active)).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(2);
});

test("a Stage start must link the requested event, and ending it cannot close a replacement Stage", async () => {
  const room = { ...voice, type: 13, permission_overwrites: [{ id: guildId, type: 0, allow: String(STAGE_MODERATOR), deny: "0" }] };
  const own = { ...event, creator_id: ME.id, entity_type: Stage };
  const stage = { id: "50", guild_id: guildId, channel_id: room.id, topic: own.name, privacy_level: 2, guild_scheduled_event_id: own.id };
  emit("CHANNEL_UPDATE", room);
  emit("GUILD_SCHEDULED_EVENT_UPDATE", own);
  vi.setSystemTime(start);
  service.request.mockResolvedValueOnce({ status: 201, body: { ...stage, guild_scheduled_event_id: "99" } })
    .mockResolvedValueOnce({ status: 201, body: stage });
  await expect(startEvent(own)).rejects.toThrow();
  expect(getStage(room.id)).toBeUndefined();
  expect(getGuildEvent(guildId, own.id)?.status).toBe(Scheduled);
  const started = await startEvent(own);
  expect(started).toMatchObject({ status: Active, entity_id: stage.id });
  if (!started) throw new Error("Missing active Stage event");
  expect(getStage(room.id)).toEqual(stage);
  emit("STAGE_INSTANCE_CREATE", { ...stage, id: "51" });
  await expect(endEvent(started)).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(2);
  expect(getStage(room.id)?.id).toBe("51");
});

test("invalid external times, inaccessible channels and stale edit IDs cannot send mutations", async () => {
  for (const patch of [{ end: "" }, { end: draft.start }, { start: "2035-02-31T12:00" }, { start: localTime(Date.now()) },
    { location: " " }, { channelId: "99" }, { name: " " }]) {
    await expect(saveEvent(guildId, { ...draft, ...patch })).rejects.toThrow();
  }
  emit("GUILD_SCHEDULED_EVENT_DELETE", event);
  await expect(saveEvent(guildId, draft, event.id)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("a running event keeps its place and start, but its topic and cover can change", async () => {
  const running = { ...event, creator_id: ME.id, status: Active };
  emit("GUILD_SCHEDULED_EVENT_UPDATE", running);
  const edit = { ...draft, name: "Workshop, part 2", channelId: voice.id, location: "", start: localTime(start), end: "" };
  await expect(saveEvent(guildId, { ...edit, start: localTime(start + 3600000) }, event.id)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  service.request.mockResolvedValueOnce({ status: 200, body: { ...running, name: edit.name } });
  await saveEvent(guildId, { ...edit, image: "data:image/png;base64,AA==" }, event.id);
  expect(service.request.mock.calls[0][3]).toMatchObject({ name: edit.name, image: "data:image/png;base64,AA==" });
});

test("event access follows server restrictions and the kind of room", async () => {
  const external = { ...event, entity_type: External, channel_id: null };
  expect(canViewEvent(external)).toBe(true);
  expect(canViewEvent({ ...event, entity_type: External })).toBe(false);
  expect(canViewEvent({ ...event, entity_type: 1 })).toBe(false);
  emit("CHANNEL_UPDATE", { ...voice, nsfw: true });
  expect(canViewEvent(event)).toBe(false);
  emit("GUILD_UPDATE", { id: guildId, nsfw_level: 1 });
  expect(canViewEvent(external)).toBe(false);
  emit("GUILD_CREATE", { id: guildId, data_mode: "full", geo_restricted: true, properties: { name: "Library" }, channels: [voice] });
  expect(canViewEvent(external)).toBe(false);
  expect(canViewEvent(event)).toBe(false);
  await expect(loadEvents(guildId)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  emit("GUILD_CREATE", { id: guildId, data_mode: "partial", geo_restricted: false });
  expect(canViewEvent(external)).toBe(true);
});

test("late mutations and list results cannot change another account's events", async () => {
  const own = { ...event, creator_id: ME.id };
  emit("GUILD_SCHEDULED_EVENT_UPDATE", own);
  service.request.mockResolvedValueOnce({ status: 200, body: [{ ...own, id: "77" }] })
    .mockResolvedValueOnce({ status: 200, body: [] })
    .mockResolvedValueOnce({ status: 200, body: { ...own, id: "99" } })
    .mockResolvedValueOnce({ status: 204, body: null })
    .mockResolvedValueOnce({ status: 204, body: null });
  const list = loadEvents(guildId);
  const create = saveEvent(guildId, draft);
  const rsvp = setEventInterest(guildId, event.id, true);
  const cancel = cancelEvent(guildId, event.id);
  emit("READY", { user: { id: "55" }, guilds: [{ id: guildId, channels: [voice], guild_scheduled_events: [event] }] });
  await Promise.all([list, create, rsvp, cancel].map((pending) => expect(pending).rejects.toMatchObject({ name: "AbortError" })));
  expect(getGuildEvents(guildId)).toEqual([event]);
});

test("gateway cancellations and additions win over in-flight list data", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: [event] }).mockResolvedValueOnce({ status: 200, body: [] });
  const loading = loadEvents(guildId);
  emit("GUILD_SCHEDULED_EVENT_DELETE", event);
  emit("GUILD_SCHEDULED_EVENT_CREATE", { ...event, id: "45" });
  await loading;
  expect(getGuildEvents(guildId).map((e) => e.id)).toEqual(["45"]);
  emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...event, id: "45", status: 4 });
  expect(getGuildEvents(guildId)).toEqual([]);
});

test("failed interest changes leave counts untouched, and REST success plus an echo counts once", async () => {
  service.request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  await expect(setEventInterest(guildId, event.id, true)).rejects.toThrow("Denied");
  expect(getGuildEvent(guildId, event.id)?.user_count).toBe(7);
  service.request.mockResolvedValueOnce({ status: 204, body: null });
  await setEventInterest(guildId, event.id, true);
  const response = { guild_id: guildId, guild_scheduled_event_id: event.id, user_id: ME.id };
  emit("GUILD_SCHEDULED_EVENT_USER_ADD", response);
  emit("GUILD_SCHEDULED_EVENT_USER_REMOVE", { ...response, guild_scheduled_event_exception_id: "55" });
  expect(getGuildEvent(guildId, event.id)).toMatchObject({ interested: true, user_count: 8 });
  emit("GUILD_SCHEDULED_EVENT_USER_REMOVE", { ...response, user_id: "66" });
  expect(getGuildEvent(guildId, event.id)).toMatchObject({ interested: true, user_count: 7 });
  emit("LOGOUT", {});
  expect(getGuildEvents(guildId)).toEqual([]);
});

test("an RSVP arriving during an edit preserves both the new count and the saved topic", async () => {
  const own = { ...event, creator_id: ME.id };
  emit("GUILD_SCHEDULED_EVENT_UPDATE", own);
  service.request.mockResolvedValueOnce({ status: 200, body: { ...own, name: draft.name } });
  const pending = saveEvent(guildId, { ...draft, channelId: voice.id, end: "" }, event.id);
  emit("GUILD_SCHEDULED_EVENT_USER_ADD", { guild_id: guildId, guild_scheduled_event_id: event.id, user_id: "88" });
  await pending;
  expect(getGuildEvent(guildId, event.id)).toMatchObject({ name: draft.name, user_count: 8 });
});

test("monthly events skip missing fifth weekdays and leap day stays in February", () => {
  const fifth = "2025-01-29T19:00:00.456Z";
  const rule = makeRule("monthly", fifth);
  const monthly = { ...event, scheduled_start_time: fifth, recurrence_rule: rule };
  expect(rule?.by_n_weekday).toEqual([{ day: 2, n: 5 }]);
  const page = upcomingDates(monthly, 2, Date.UTC(2025, 0, 1));
  expect(page.more).toBe(true);
  expect(page.dates.map((item) => item.start)).toEqual(["2025-01-29T19:00:00.000Z", "2025-04-30T19:00:00.000Z"]);
  expect(currentOccurrenceId(monthly)).toBe(page.dates[0].id);
  expect(occurrenceFor(monthly, idFromTimestamp(Date.UTC(2025, 1, 26, 19)))).toBeUndefined();
  const leap = "2024-02-29T12:00:00Z";
  const annual = { ...event, scheduled_start_time: leap, recurrence_rule: makeRule("yearly", leap) };
  const future = upcomingDates(annual, 4, Date.UTC(2024, 2, 1));
  expect(future.more).toBe(false);
  expect(future.dates.map((item) => item.start)).toEqual(["2028-02-29T12:00:00.000Z"]);
});

test("weekday and weekend rules follow the local calendar at both ends of the day", () => {
  for (const hour of [0, 23]) {
    const monday = new Date(2025, 0, 6, hour, 30);
    const saturday = new Date(2025, 0, 11, hour, 30);
    for (const [repeat, first, days] of [
      ["weekdays", monday, [1, 2, 3, 4, 5, 1]], ["weekends", saturday, [6, 0, 6, 0, 6, 0]],
    ] as const) {
      const scheduled_start_time = first.toISOString();
      const recurrence_rule = makeRule(repeat, scheduled_start_time);
      expect(repeatFor(recurrence_rule)).toBe(repeat);
      const { dates } = upcomingDates({ ...event, scheduled_start_time, recurrence_rule }, 6, +first);
      expect(dates.map((item) => new Date(item.start).getDay())).toEqual(days);
    }
  }
});

test("off-schedule, canceled and inaccessible dates cannot receive changes", async () => {
  const series = { ...event, creator_id: ME.id, recurrence_rule: makeRule("biweekly", event.scheduled_start_time) };
  emit("GUILD_SCHEDULED_EVENT_UPDATE", series);
  const first = idFromTimestamp(start);
  for (const id of [idFromTimestamp(start + 7 * 86400000), String(BigInt(first) + 1n), "not-a-date"]) {
    await expect(changeOccurrence(guildId, event.id, id, "cancel")).rejects.toThrow();
    await expect(setEventInterest(guildId, event.id, true, id)).rejects.toThrow();
  }
  emit("GUILD_SCHEDULED_EVENT_EXCEPTION_CREATE", { guild_id: guildId, event_id: event.id, event_exception_id: first, is_canceled: true });
  await expect(setEventInterest(guildId, event.id, true, first)).rejects.toThrow();
  await expect(changeOccurrence(guildId, event.id, first, draft)).rejects.toThrow();
  emit("CHANNEL_UPDATE", { ...voice, permission_overwrites: [{ id: ME.id, type: 1, allow: "0", deny: "1024" }] });
  await expect(changeOccurrence(guildId, event.id, first, "restore")).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

function savedSeries(guild: string, id: string) {
  const item = getGuildEvent(guild, id);
  if (!item) throw new Error("Missing scheduled event");
  return item;
}

test("moving, canceling and restoring one date preserves its link and the rest of the series", async () => {
  emit("READY", buildSnapshot(mockState()));
  const guild = G.homelab.id;
  const { id } = await saveEvent(guild, { ...draft, repeat: "weekly" });
  const series = () => savedSeries(guild, id);
  const [first, second] = upcomingDates(series(), 2).dates;
  const moved = { start: localTime(start + 3600000), end: localTime(start + 7200000) };
  try {
    await changeOccurrence(guild, id, first.id, moved);
    await loadEvents(guild);
    const [date, other] = upcomingDates(series(), 2).dates;
    expect(date.start).toBe("2035-07-12T13:00:00.000Z");
    expect(eventLink(guild, id, date.id)).toBe(`https://discord.com/events/${guild}/${id}/${first.id}`);
    expect(other).toEqual(second);
    await changeOccurrence(guild, id, first.id, "cancel");
    expect(occurrenceFor(series(), first.id)?.canceled).toBe(true);
    await changeOccurrence(guild, id, first.id, "restore");
    expect(occurrenceFor(series(), first.id)).toEqual(date);
    await changeOccurrence(guild, id, first.id, draft);
    await changeOccurrence(guild, id, second.id, "cancel");
    await changeOccurrence(guild, id, second.id, "restore");
    await loadEvents(guild);
    expect(upcomingDates(series(), 2).dates).toEqual([first, second]);
    await saveEvent(guild, { ...draft, repeat: "none" }, id);
    expect(occurrenceFor(series(), first.id)).toBeUndefined();
  } finally { await cancelEvent(guild, id); }
});

test("date RSVPs override series membership and survive a reload without double counting echoes", async () => {
  emit("READY", buildSnapshot(mockState()));
  const guild = G.homelab.id;
  const unsubscribe = mockTransport.on("discord:dispatch", (d) => dispatch(d as GatewayDispatch));
  const { id } = await saveEvent(guild, { ...draft, repeat: "weekly" });
  const series = () => savedSeries(guild, id);
  const [first, second] = upcomingDates(series(), 2).dates;
  const attendance = () => [first, second].map((date) => eventAttendance(series(), date.id).count);
  try {
    await setEventInterest(guild, id, true, first.id);
    expect(attendance()).toEqual([1, 0]);
    await setEventInterest(guild, id, false, first.id);
    expect(attendance()).toEqual([0, 0]);
    await setEventInterest(guild, id, true);
    await setEventInterest(guild, id, false, second.id);
    await loadEvents(guild);
    await loadEventCounts(series(), [first.id, second.id]);
    expect(attendance()).toEqual([1, 0]);
    expect((await loadEventMembers(guild, id, undefined, first.id)).members.map((m) => m.user.id)).toEqual([ME.id]);
    expect((await loadEventMembers(guild, id, undefined, second.id)).members).toEqual([]);
    await setEventInterest(guild, id, true, second.id);
    expect(attendance()).toEqual([1, 1]);
    expect(eventAttendance(series(), second.id).override).toBeUndefined();
    await setEventInterest(guild, id, false, first.id);
    await setEventInterest(guild, id, false);
    expect(attendance()).toEqual([0, 0]);
    await setEventInterest(guild, id, true, first.id);
    expect(attendance()).toEqual([1, 0]);
    await setEventInterest(guild, id, true);
    expect(attendance()).toEqual([1, 1]);
    await setEventInterest(guild, id, false, first.id);
    await loadEvents(guild);
    expect(attendance()).toEqual([0, 1]);
  } finally {
    unsubscribe();
    await cancelEvent(guild, id);
  }
});

test("offline transport persists interest and venue switches, including clearing a voice event's end", async () => {
  emit("READY", buildSnapshot(mockState()));
  const guild = G.homelab;
  const unsubscribe = mockTransport.on("discord:dispatch", (d) => dispatch(d as GatewayDispatch));
  try {
    const created = await saveEvent(guild.id, draft);
    expect(created).toMatchObject({ entity_type: External, entity_metadata: { location: draft.location }, scheduled_start_time: new Date(start).toISOString() });
    await setEventInterest(guild.id, created.id, true);
    expect(getGuildEvent(guild.id, created.id)).toMatchObject({ interested: true, user_count: 1 });
    await saveEvent(guild.id, { ...draft, channelId: guild.ch.vc_lounge, end: "" }, created.id);
    await loadEvents(guild.id);
    expect(getGuildEvent(guild.id, created.id)).toMatchObject({ entity_type: Voice, channel_id: guild.ch.vc_lounge,
      entity_metadata: null, scheduled_end_time: null, interested: true, user_count: 1 });
    await setEventInterest(guild.id, created.id, false);
    await saveEvent(guild.id, draft, created.id);
    await loadEvents(guild.id);
    expect(getGuildEvent(guild.id, created.id)).toMatchObject({ channel_id: null, entity_type: External, interested: false, user_count: 0 });
    await cancelEvent(guild.id, created.id);
    await loadEvents(guild.id);
    expect(getGuildEvent(guild.id, created.id)).toBeUndefined();
  } finally { unsubscribe(); }
});
