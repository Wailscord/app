import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { Permissions as P } from "@/utils/permissions";
import { idFromTimestamp } from "@/utils/snowflake";
import type { Invite } from "./actions/guilds";
import { emit } from "./dispatcher";
import { currentOccurrenceId, makeRule, type Occurrence } from "./eventRecurrence";
import { inviteEvent, useInviteEvent, type EventInviteTarget } from "./eventInvites";
import { getGuildEvent, getGuildEvents, type ScheduledEvent } from "./events";
import { getGuild, isJoinedGuild } from "./guild";
import { resumeGatewaySession } from "./lurking";
import { getMember } from "./member";
import { getUser } from "./user";
import { EventInvitation } from "@/views/chat/accessories/EventInvitation";

vi.mock("@/platform/native", () => ({
  DiscordService: { request: vi.fn() }, NativeEvents: { onConnection: () => vi.fn() },
  AppService: { setLocation: vi.fn(), notify: vi.fn(), setBadge: vi.fn() }, proxied: (url: string) => url,
}));

const start = "2035-07-12T12:00:00.000Z";
const end = "2035-07-12T13:00:00.000Z";
const joinedAt = "2026-01-01T00:00:00.000Z";
const user = { id: "1", username: "self", discriminator: "0", avatar: null, global_name: null };
const creator = { ...user, id: "4", username: "Public creator" };
const event: ScheduledEvent = {
  id: "300", guild_id: "100", channel_id: "101", entity_type: 2, status: 1,
  name: "Public workshop", description: "Invite description", scheduled_start_time: start,
  scheduled_end_time: null, creator_id: creator.id, creator, privacy_level: 2, user_count: 7,
};
const canonical: ScheduledEvent = { ...event, name: "Members-only updated workshop", interested: true, user_count: 12 };
const guild = {
  id: "100", name: "Server", owner_id: "9", joined_at: joinedAt,
  roles: [{ id: "100", permissions: String(P.VIEW_CHANNEL | P.CONNECT) }],
  members: [{ user_id: user.id, roles: [], joined_at: joinedAt, flags: 0, pending: false }],
  channels: [
    { id: "101", name: "Workshop voice", type: ChannelType.GUILD_VOICE },
    { id: "102", name: "Other voice", type: ChannelType.GUILD_VOICE },
    { id: "103", name: "Welcome", type: ChannelType.GUILD_TEXT },
  ],
  guild_scheduled_events: [canonical],
};
const ready = { user, session_id: "session", auth_session_id_hash: "auth", guilds: [guild] };
const invite: Invite = {
  code: "event-code", guild: { id: guild.id, name: "Server", icon: null },
  channel: { id: "103", type: ChannelType.GUILD_TEXT, guild_id: guild.id },
  guild_scheduled_event: event,
};
const target: EventInviteTarget = { guildId: "100", eventId: "300", channelId: "101", entityType: 2 };

function readEvent(source: Invite = invite) {
  let result: { target?: EventInviteTarget; event?: ScheduledEvent; date?: Occurrence; member: boolean } = { member: false };
  function Probe() {
    result = useInviteEvent(source);
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  return result;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime("2035-07-01T12:00:00.000Z");
  emit("READY", ready);
});
afterEach(() => { emit("LOGOUT", null); vi.useRealTimers(); });

test("pins the actual event venue rather than the invitation's welcome channel", () => {
  expect(inviteEvent(invite)?.target).toEqual(target);
  expect(inviteEvent({ ...invite, type: 0, flags: 2, roles: [] }, target)?.target).toBe(target);
  expect(inviteEvent({ ...invite, channel: undefined })?.target).toEqual(target);
  expect(inviteEvent({ ...invite, channel: { id: "103", type: ChannelType.GUILD_SPACE } })?.target).toEqual(target);
  const stage = { ...event, entity_type: 1 };
  expect(inviteEvent({ ...invite, guild_scheduled_event: stage })?.target).toEqual({ ...target, entityType: 1 });
  const external = { ...event, entity_type: 3, channel_id: null, scheduled_end_time: end, entity_metadata: { location: "Library" } };
  expect(inviteEvent({ ...invite, guild_scheduled_event: external })?.target).toEqual({ ...target, entityType: 3, channelId: null });
  for (const patch of [{ guildId: "200" }, { eventId: "301" }, { channelId: "102" }, { entityType: 1 }]) {
    expect(inviteEvent(invite, { ...target, ...patch }), JSON.stringify(patch)).toBeUndefined();
  }
  expect(inviteEvent(undefined)).toBeUndefined();
});

test("rejects mixed grants, foreign guild scope and malformed invitation destinations", () => {
  const invalid: Record<string, unknown>[] = [
    { type: 1 }, { type: null }, { target_type: 0 }, { target_type: null }, { target_type: 1 },
    { target_application: { id: "9" } }, { target_user: { id: "4" } },
    { flags: 1 }, { flags: 8 }, { flags: 9 }, { flags: -1 }, { flags: 1.5 },
    { roles: [{ id: "9" }] }, { roles: {} }, { guild: undefined }, { guild: { id: "0" } },
    { guild_id: "200" }, { guild_id: null }, { profile: { id: "200" } }, { channel: null },
    { channel: { id: "103", type: 0, guild_id: "200" } }, { channel: { id: "103", type: 0, guild_id: null } },
    { channel: { id: "103", type: 1 } }, { channel: { id: "103", type: 3 } }, { channel: { id: "bad", type: 0 } },
    { channel: { id: "103", type: "0" } }, { channel: { id: "103", type: 0, recipients: [] } },
    { channel: { id: "103", type: 0, recipient_ids: [] } }, { channel: { id: "103", type: 0, parent_id: "bad" } },
    { state: "REVOKED" }, { expires_at: "2035-06-01T00:00:00Z" }, { expires_at: "invalid" },
  ];
  for (const patch of invalid) expect(inviteEvent({ ...invite, ...patch } as Invite), JSON.stringify(patch)).toBeUndefined();
});

test("rejects incomplete or malformed event display metadata before it reaches recurrence or rendering", () => {
  const invalid: Record<string, unknown>[] = [
    { id: "0" }, { guild_id: "200" }, { guild_id: undefined }, { channel_id: null }, { channel_id: "bad" },
    { name: null }, { name: " " }, { description: {} }, { status: 0 }, { status: 5 }, { status: "1" },
    { entity_type: 0 }, { entity_type: 4 }, { scheduled_start_time: "tomorrow" },
    { scheduled_start_time: "2035-02-31T12:00:00Z" }, { scheduled_start_time: "2035-07-12T24:00:00Z" },
    { scheduled_end_time: undefined }, { scheduled_end_time: "invalid" }, { scheduled_end_time: start },
    { privacy_level: 1 }, { image: {} }, { user_count: -1 }, { creator_id: "bad" }, { creator: [] },
    { creator: { ...creator, id: "5" } }, { creator: { ...creator, username: {} } },
    { entity_metadata: "Library" }, { recurrence_rule: [] }, { recurrence_rule: { start } },
    { recurrence_rule: { start, interval: 1, frequency: 2, by_weekday: {} } },
    { recurrence_rule: { start, interval: 0, frequency: 2 } },
    { recurrence_rule: { start, interval: 1, frequency: 2, by_n_weekday: [null] } },
    { recurrence_rule: { start, interval: 1, frequency: 2, by_n_weekday: [{ day: 2, n: 0 }] } },
    { recurrence_rule: { start, interval: 1, frequency: 2, by_month_day: [0] } },
    { recurrence_rule: { start, interval: 1, frequency: 2, end: "2034-01-01T12:00:00Z" } },
    { guild_scheduled_event_exceptions: {} }, { guild_scheduled_event_exceptions: [null] },
  ];
  for (const patch of invalid) {
    const source = { ...invite, guild_scheduled_event: { ...event, ...patch } } as Invite;
    expect(inviteEvent(source), JSON.stringify(patch)).toBeUndefined();
    expect(readEvent(source).event, JSON.stringify(patch)).toBeUndefined();
  }
  expect(inviteEvent({ ...invite, guild_scheduled_event: { id: event.id } })).toBeUndefined();
  const external = { ...event, entity_type: 3, channel_id: null, scheduled_end_time: end };
  for (const patch of [{}, { entity_metadata: { location: " " } }, { entity_metadata: { location: 7 } },
    { entity_metadata: { location: "Library" }, channel_id: "101" },
    { entity_metadata: { location: "Library" }, scheduled_end_time: null }]) {
    expect(inviteEvent({ ...invite, guild_scheduled_event: { ...external, ...patch } } as Invite)).toBeUndefined();
  }
});

test("member cards wait for authorized RSVP responses before enabling the toggle across sessions", () => {
  const action = () => renderToStaticMarkup(createElement(EventInvitation, { invite, account: user.id }))
    .match(/<button[^>]*class="[^"]*eventInviteAction[^]*?<\/button>/)?.[0] ?? "";
  expect(action()).toContain("disabled");
  emit("GUILD_EVENTS_LOADED", {
    guildId: guild.id, before: getGuildEvents(guild.id), events: [canonical],
    responses: [{ guild_id: guild.id, guild_scheduled_event_id: event.id, user_id: user.id, response: 1 }],
  });
  expect(action()).not.toContain("disabled");
  expect(action()).toContain("button active");
  emit("GUILD_ROLE_UPDATE", { guild_id: guild.id, role: { id: guild.id, permissions: String(P.CONNECT) } });
  expect(action()).toContain("disabled");
  emit("READY", { ...ready, session_id: "new-session" });
  expect(action()).toContain("disabled");
});

test("terminal member cards can show an authorized creator without exposing cached profiles to outsiders", () => {
  const source = { ...invite, guild_scheduled_event: { ...event, status: 3, creator: undefined } };
  const full = () => renderToStaticMarkup(createElement(EventInvitation, { invite: source, account: user.id }));
  emit("READY", { ...ready, users: [creator], guilds: [{ ...guild, guild_scheduled_events: [] }] });
  expect(full()).toContain("Created by Public creator");
  emit("READY", { ...ready, users: [creator], guilds: [] });
  expect(full()).not.toContain("Public creator");
});

test("public invite data never seeds membership, events, creators or account RSVP", () => {
  emit("READY", { ...ready, guilds: [] });
  const supplied = { ...event, interested: true, overrides: new Map([["400", true]]), countOffsets: new Map([["400", 50]]),
    member: { user_id: user.id }, creator: { ...creator, nick: "Unrelated private nickname", email: "private@example.org" } };
  const source = { ...invite, guild_scheduled_event: supplied };
  const result = readEvent(source);
  expect(result).toMatchObject({ target, member: false, event: { name: event.name, user_count: 7, creator: { username: creator.username } } });
  expect(result.event?.interested).toBeUndefined();
  expect(result.event?.overrides).toBeUndefined();
  expect(result.event?.countOffsets).toBeUndefined();
  expect(result.event?.member).toBeUndefined();
  expect(result.event?.creator?.nick).toBeUndefined();
  expect(result.event?.creator?.email).toBeUndefined();
  expect(getGuild(guild.id)).toBeUndefined();
  expect(getGuildEvents(guild.id)).toEqual([]);
  expect(getMember(guild.id, user.id)).toBeUndefined();
  expect(getUser(creator.id)).toBeUndefined();
});

test("members read current authorized event updates instead of stale invite metadata", () => {
  expect(readEvent()).toMatchObject({ target, member: true, event: { name: canonical.name, interested: true, user_count: 12 } });
  expect(readEvent().event).toBe(getGuildEvent(guild.id, event.id));
  emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...canonical, status: 2, name: "Live workshop" });
  expect(readEvent()).toMatchObject({ member: true, event: { status: 2, name: "Live workshop" } });
  emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...canonical, channel_id: "102" });
  expect(readEvent()).toMatchObject({ target, member: true });
  expect(readEvent().event).toBeUndefined();
  expect(readEvent({ ...invite, guild_scheduled_event: { ...event, channel_id: "102" } }).event?.channel_id).toBe("102");
});

test("permission revocation and membership revocation fall back to only the public snapshot", () => {
  emit("CHANNEL_UPDATE", { id: "101", permission_overwrites: [{ id: user.id, type: 1, deny: String(P.VIEW_CHANNEL), allow: "0" }] });
  expect(readEvent()).toMatchObject({ member: true, event: { name: event.name } });
  expect(readEvent().event?.interested).toBeUndefined();
  emit("CHANNEL_UPDATE", { id: "101", permission_overwrites: [] });
  expect(readEvent().event?.name).toBe(canonical.name);
  emit("GUILD_MEMBER_REMOVE", { guild_id: guild.id, user: { id: user.id } });
  expect(isJoinedGuild(guild.id)).toBe(true);
  expect(readEvent()).toMatchObject({ member: false, event: { name: event.name } });
  expect(readEvent().event?.interested).toBeUndefined();
});

test("lurkers, guests and a guild profile without a real self member never disclose cached event details", () => {
  for (const changed of [
    { ...guild, joined_at: null },
    { ...guild, members: [{ ...guild.members[0], flags: 16 }] },
    { ...guild, members: [] },
  ]) {
    emit("READY", { ...ready, guilds: [changed] });
    expect(readEvent()).toMatchObject({ member: false, event: { name: event.name } });
    expect(readEvent().event?.interested).toBeUndefined();
  }
  emit("READY", { ...ready, guilds: [{ ...guild, owner_id: user.id, members: [] }] });
  expect(readEvent()).toMatchObject({ member: true, event: { name: canonical.name } });
});

test("completed and canceled source payloads retain the native ended card", () => {
  emit("READY", { ...ready, guilds: [] });
  for (const status of [3, 4]) {
    expect(readEvent({ ...invite, guild_scheduled_event: { ...event, status } })).toMatchObject({ member: false, event: { status } });
  }
});

test("terminal gateway updates use only matching status without resurrecting stale scheduled metadata", () => {
  for (const status of [3, 4]) {
    emit("READY", ready);
    emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...canonical, name: "Private terminal title", description: "Private terminal description", status });
    expect(getGuildEvent(guild.id, event.id)).toBeUndefined();
    const result = readEvent();
    expect(result).toMatchObject({ member: true, event: { status, name: event.name, description: event.description } });
    expect(result.event?.interested).toBeUndefined();
    emit("GUILD_MEMBER_REMOVE", { guild_id: guild.id, user: { id: user.id } });
    expect(readEvent()).toMatchObject({ member: false, event: { status, name: event.name } });
  }
  emit("READY", ready);
  emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...canonical, channel_id: "102", status: 4 });
  expect(readEvent().event?.status).toBe(1);
});

test("actual deletion masks lingering public metadata for members and nonmembers until the next READY", () => {
  emit("GUILD_SCHEDULED_EVENT_DELETE", { ...canonical, guild_id: "200" });
  expect(readEvent().event?.name).toBe(canonical.name);
  emit("GUILD_SCHEDULED_EVENT_DELETE", canonical);
  expect(readEvent()).toMatchObject({ target, member: true });
  expect(readEvent().event).toBeUndefined();
  emit("GUILD_MEMBER_REMOVE", { guild_id: guild.id, user: { id: user.id } });
  expect(readEvent()).toMatchObject({ target, member: false });
  expect(readEvent().event).toBeUndefined();
  emit("READY", { ...ready, guilds: [] });
  expect(readEvent()).toMatchObject({ member: false, event: { name: event.name } });
});

test("recurrence follows current event dates and gateway exception edits without inventing dates", () => {
  const series = { ...canonical, scheduled_end_time: end, recurrence_rule: makeRule("weekly", start) };
  const source = { ...invite, guild_scheduled_event: { ...event, scheduled_end_time: end, recurrence_rule: series.recurrence_rule } };
  emit("GUILD_SCHEDULED_EVENT_UPDATE", series);
  const id = currentOccurrenceId(series);
  expect(readEvent(source).date).toMatchObject({ id, start, end, canceled: false });
  const movedStart = "2035-07-12T14:00:00.000Z";
  const movedEnd = "2035-07-12T15:00:00.000Z";
  const exception = { guild_id: guild.id, event_id: event.id, event_exception_id: id, is_canceled: false,
    scheduled_start_time: movedStart, scheduled_end_time: movedEnd };
  emit("GUILD_SCHEDULED_EVENT_EXCEPTION_CREATE", exception);
  expect(readEvent(source).date).toMatchObject({ id, start: movedStart, end: movedEnd, canceled: false });
  emit("GUILD_SCHEDULED_EVENT_EXCEPTION_UPDATE", { ...exception, is_canceled: true });
  expect(readEvent(source)).toMatchObject({ event: { name: canonical.name }, date: { id, canceled: true } });
  emit("GUILD_SCHEDULED_EVENT_EXCEPTION_DELETE", exception);
  expect(readEvent(source).date).toMatchObject({ id, start, end, canceled: false });
  const next = "2035-07-19T12:00:00.000Z";
  emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...series, scheduled_start_time: next, scheduled_end_time: "2035-07-19T13:00:00.000Z" });
  expect(readEvent(source).date).toMatchObject({ id: idFromTimestamp(Date.parse(next)), start: next });
  emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...series, scheduled_start_time: "2035-07-13T12:00:00.000Z", scheduled_end_time: "2035-07-13T13:00:00.000Z" });
  expect(readEvent(source).event).toBeUndefined();
});

test("canceled public occurrences display as canceled while foreign or malformed exceptions are rejected", () => {
  emit("READY", { ...ready, guilds: [] });
  const series = { ...event, scheduled_end_time: end, recurrence_rule: makeRule("weekly", start) };
  const id = currentOccurrenceId(series);
  const exception = { guild_id: guild.id, event_id: event.id, event_exception_id: id, is_canceled: true };
  const source = { ...invite, guild_scheduled_event: { ...series, guild_scheduled_event_exceptions: [exception] } } as Invite;
  expect(readEvent(source)).toMatchObject({ member: false, event: { name: event.name }, date: { id, canceled: true } });
  for (const patch of [{ guild_id: "200" }, { event_id: "301" }, { event_exception_id: "bad" },
    { scheduled_start_time: "invalid" }, { scheduled_end_time: "invalid" }, { is_canceled: "yes" }]) {
    const bad = { ...invite, guild_scheduled_event: { ...series, guild_scheduled_event_exceptions: [{ ...exception, ...patch }] } } as Invite;
    expect(readEvent(bad).event, JSON.stringify(patch)).toBeUndefined();
  }
  expect(readEvent({ ...source, guild_scheduled_event: { ...series, guild_scheduled_event_exceptions: [exception, exception] } } as Invite).event).toBeUndefined();
  const invalidDate = { ...series, scheduled_start_time: "2035-07-13T12:00:00.000Z", scheduled_end_time: "2035-07-13T13:00:00.000Z" };
  expect(readEvent({ ...invite, guild_scheduled_event: invalidDate }).event).toBeUndefined();
});

test("recurrence removal and restoration do not retain stale occurrences or terminal hints", () => {
  const series = { ...canonical, recurrence_rule: makeRule("weekly", start) };
  const source = { ...invite, guild_scheduled_event: { ...event, recurrence_rule: series.recurrence_rule } };
  emit("GUILD_SCHEDULED_EVENT_UPDATE", series);
  expect(readEvent(source).date?.id).toBe(currentOccurrenceId(series));
  emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...canonical, recurrence_rule: null });
  expect(readEvent(source).event?.recurrence_rule).toBeNull();
  expect(readEvent(source).date).toBeUndefined();
  emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...series, status: 3 });
  expect(readEvent(source).event?.status).toBe(3);
  emit("GUILD_SCHEDULED_EVENT_UPDATE", series);
  emit("GUILD_MEMBER_REMOVE", { guild_id: guild.id, user: { id: user.id } });
  expect(readEvent(source).event?.status).toBe(1);
});

test("a transport close and account/session changes never expose a previous account's event cache", async () => {
  emit("CONNECTION_CLOSED", null);
  expect(readEvent()).toMatchObject({ member: false, event: { name: event.name } });
  emit("CONNECTION_OPEN", null);
  expect(readEvent().member).toBe(false);
  await resumeGatewaySession(async () => ready.session_id);
  emit("RESUMED", null);
  expect(readEvent()).toMatchObject({ member: true, event: { name: canonical.name } });
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "other-auth" });
  expect(readEvent()).toMatchObject({ member: false, event: { name: event.name } });
  emit("READY", { ...ready, user: { ...user, id: "2" } });
  expect(readEvent()).toMatchObject({ member: false, event: { name: event.name } });
  emit("LOGOUT", null);
  emit("GUILD_CREATE", guild);
  expect(readEvent()).toMatchObject({ member: false, event: { name: event.name } });
});
