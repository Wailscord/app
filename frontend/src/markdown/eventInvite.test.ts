import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { getPath, navigate } from "@/router";
import { InviteApprovalRequired, joinInvite, type Invite } from "@/stores/actions/guilds";
import { emit } from "@/stores/dispatcher";
import { currentOccurrenceId, makeRule, occurrenceFor } from "@/stores/eventRecurrence";
import { Active, Completed, type ScheduledEvent } from "@/stores/events";
import { Permissions as P } from "@/utils/permissions";
import { joinEventVenue, joinInvitedEvent, prepareEventInvite, type EventInviteSelection } from "./eventInvite";

const service = vi.hoisted(() => ({ request: vi.fn(), resolve: vi.fn(), accept: vi.fn(), join: vi.fn() }));
vi.mock("@/platform/native", () => ({
  DiscordService: { request: service.request, resolveInvite: service.resolve, acceptInvite: service.accept },
  AppService: { setLocation: vi.fn(async () => {}), notify: vi.fn(), setBadge: vi.fn() },
  NativeEvents: { onConnection: () => vi.fn() }, proxied: (url: string) => url,
}));
vi.mock("@/views/audio/GuildVoiceJoin", () => ({ joinVoiceShortcut: service.join }));

const user = { id: "1", username: "self", discriminator: "0", avatar: null, global_name: null };
const guild = {
  id: "100", name: "Server", icon: null, owner_id: "9", joined_at: "2026-01-01T00:00:00Z",
  roles: [{ id: "100", permissions: String(P.VIEW_CHANNEL | P.CONNECT) }],
  members: [{ user_id: user.id, roles: [], flags: 0, pending: false }],
  channels: [
    { id: "101", name: "Workshop voice", type: ChannelType.GUILD_VOICE },
    { id: "102", name: "Other voice", type: ChannelType.GUILD_VOICE },
    { id: "103", name: "Welcome", type: ChannelType.GUILD_TEXT },
  ],
};
const event: ScheduledEvent = {
  id: "300", guild_id: guild.id, channel_id: "101", entity_type: 2, status: 1,
  name: "Workshop", scheduled_start_time: "2035-07-12T12:00:00.000Z", scheduled_end_time: null,
};
function invitation(value: ScheduledEvent = event): Invite {
  return { code: "workshop", type: 0, guild, channel: guild.channels[2], guild_scheduled_event: value };
}
function selection(value: ScheduledEvent = event): EventInviteSelection {
  const id = currentOccurrenceId(value);
  return {
    invite: invitation(value), event: value, account: user.id, signal: new AbortController().signal,
    target: { guildId: guild.id, eventId: value.id, channelId: value.channel_id, entityType: value.entity_type },
    date: id ? occurrenceFor(value, id) : undefined,
  };
}
function ready(joined = true, session = "session") {
  emit("READY", { user, session_id: session, auth_session_id_hash: "auth", guilds: joined ? [guild] : [] });
}
function responses(value: ScheduledEvent = event) {
  service.resolve.mockResolvedValue({ status: 200, body: invitation(value) });
  service.accept.mockResolvedValue({ status: 200, body: invitation(value) });
  service.request.mockImplementation((_method: string, path: string) => Promise.resolve({
    status: 200, body: path === "/guilds/100/scheduled-events" ? [value] : [],
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  ready();
  navigate("/channels/@me");
  responses();
});
afterEach(() => { emit("LOGOUT", null); vi.useRealTimers(); });

test("a fresh event invite cannot load member events or enter a venue before onboarding", async () => {
  emit("GUILD_UPDATE", { id: guild.id, features: ["COMMUNITY", "GUILD_ONBOARDING"] });
  emit("GUILD_ONBOARDING_START", { guildId: guild.id });
  expect(await prepareEventInvite(selection(), true)).toBeUndefined();
  expect(getPath()).toBe("/channels/100/onboarding");
  expect(service.request).not.toHaveBeenCalled();
  expect(service.join).not.toHaveBeenCalled();
});

test("refreshes the selected event through its query and loads canonical state without joining or RSVP", async () => {
  const prepared = await prepareEventInvite(selection());
  expect(prepared?.canonical).toBe(true);
  expect(prepared?.current()).toBe(true);
  expect(service.resolve).toHaveBeenCalledWith("workshop", "workshop", "300");
  expect(service.request.mock.calls.map(([method]) => method)).toEqual(["GET", "GET"]);
  expect(service.accept).not.toHaveBeenCalled();
  expect(service.join).not.toHaveBeenCalled();
  expect(getPath()).toBe("/channels/@me");
});

test.each(["event", "guild", "venue"])("a changed %s cannot use the original approval", async (field) => {
  const changed = { ...event, ...(field === "event" ? { id: "301" } : field === "guild" ? { guild_id: "200" } : { channel_id: "102" }) };
  responses(changed);
  await expect(prepareEventInvite(selection())).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  expect(service.accept).not.toHaveBeenCalled();
  expect(service.join).not.toHaveBeenCalled();
});

test("public invite data cannot load private event state before the actual membership grant", async () => {
  ready(false);
  await expect(prepareEventInvite(selection())).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  const pending = prepareEventInvite(selection(), true);
  expect(service.request).not.toHaveBeenCalled();
  emit("GUILD_CREATE", guild);
  expect((await pending)?.canonical).toBe(true);
  expect(service.join).not.toHaveBeenCalled();
});

test("accepted invitations wait for the real venue before loading member event state", async () => {
  ready(false);
  const pending = prepareEventInvite(selection(), true);
  emit("GUILD_CREATE", { ...guild, channels: [] });
  await Promise.resolve();
  expect(service.request).not.toHaveBeenCalled();
  emit("CHANNEL_CREATE", { ...guild.channels[0], guild_id: guild.id });
  expect((await pending)?.canonical).toBe(true);
});

test("only an explicit active-event join uses its actual venue, and deferred joins reject venue edits", async () => {
  const live = { ...event, status: Active };
  responses(live);
  const prepared = await prepareEventInvite(selection(live));
  assert(prepared);
  expect(service.join).not.toHaveBeenCalled();
  joinInvitedEvent(prepared, true);
  expect(getPath()).toBe("/channels/100/101");
  const deferred = service.join.mock.calls[0][0];
  expect(deferred()?.channel.id).toBe("101");
  emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...live, channel_id: "102" });
  expect(deferred()).toBeUndefined();
  expect(prepared.current()).toBe(false);
});

test.each([1, Completed])("venue links join the authorized room independently of event status %s", async (status) => {
  const value = { ...event, status };
  responses(value);
  const prepared = await prepareEventInvite(selection(value));
  assert(prepared);
  expect(() => joinInvitedEvent(prepared)).toThrow();
  expect(service.join).not.toHaveBeenCalled();
  joinEventVenue(prepared);
  expect(service.join.mock.calls[0][0]()?.channel.id).toBe("101");
  expect(getPath()).toBe("/channels/@me");
  emit("GUILD_ROLE_UPDATE", { guild_id: guild.id, role: { id: guild.id, permissions: String(P.VIEW_CHANNEL) } });
  expect(service.join.mock.calls[0][0]()).toBeUndefined();
});

test("a visible active event cannot silently bypass a missing voice permission", async () => {
  const live = { ...event, status: Active };
  responses(live);
  emit("GUILD_ROLE_UPDATE", { guild_id: guild.id, role: { id: guild.id, permissions: String(P.VIEW_CHANNEL) } });
  const prepared = await prepareEventInvite(selection(live));
  assert(prepared);
  expect(() => joinInvitedEvent(prepared, true)).toThrow();
  expect(service.join).not.toHaveBeenCalled();
  expect(getPath()).toBe("/channels/@me");
});

test.each(["cancel", "navigate", "session"])("%s while refreshing discards event action authority", async (reason) => {
  const controller = new AbortController();
  let finish!: (value: unknown) => void;
  service.resolve.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  const pending = prepareEventInvite({ ...selection(), signal: controller.signal });
  if (reason === "cancel") controller.abort();
  if (reason === "navigate") navigate("/channels/@me/500");
  if (reason === "session") ready(true, "other");
  finish({ status: 200, body: invitation() });
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(service.request).not.toHaveBeenCalled();
  expect(service.join).not.toHaveBeenCalled();
});

test("recurrence cancellations invalidate a prepared action, and terminal recurring metadata stays read-only", async () => {
  const recurring = { ...event, recurrence_rule: makeRule("weekly", event.scheduled_start_time) };
  responses(recurring);
  const before = selection(recurring);
  const prepared = await prepareEventInvite(before);
  assert(prepared);
  assert(before.date);
  emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...recurring, guild_scheduled_event_exceptions: [{
    guild_id: guild.id, event_id: event.id, event_exception_id: before.date.id, is_canceled: true,
  }] });
  expect(prepared.current()).toBe(false);
  const terminal = { ...recurring, status: Completed };
  responses(terminal);
  const ended = await prepareEventInvite(selection(terminal));
  assert(ended);
  expect(ended.canonical).toBe(false);
  expect(ended.current()).toBe(true);
  expect(() => joinInvitedEvent(ended)).toThrow();
  expect(service.join).not.toHaveBeenCalled();
});

test("event URLs require explicit target approval and preserve the event in authenticated acceptance", async () => {
  const url = "https://discord.gg/workshop?event=300";
  await expect(joinInvite(url, guild.id)).rejects.toBeInstanceOf(InviteApprovalRequired);
  expect(service.accept).not.toHaveBeenCalled();
  const assertCurrent = vi.fn();
  await joinInvite(url, guild.id, undefined, { invite: invitation(), assertCurrent, fromMessage: true });
  expect(service.resolve).toHaveBeenCalledWith("workshop", url, "300");
  expect(service.accept).toHaveBeenCalledWith("workshop", expect.objectContaining({
    location: "Invite Button Embed", location_guild_id: "100", location_channel_id: "103", invite_guild_scheduled_event_id: "300",
  }), undefined);
  expect(service.join).not.toHaveBeenCalled();
});
