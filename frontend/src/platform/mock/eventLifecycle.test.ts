import { afterEach, assert, expect, test, vi } from "vitest";
import type { ScheduledEvent } from "@/stores/events";
import type { StageInstance } from "@/stores/stage";
import { Permissions } from "@/utils/permissions";
import { idFromTimestamp } from "@/utils/snowflake";

const now = Date.UTC(2031, 6, 14, 12, 53, 40, 350);
const minute = 60_000;
const week = 7 * 24 * 60 * minute;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function open(query = "events=live&voice=stage-empty") {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"], now });
  vi.stubGlobal("location", new URL(`http://localhost/?mock&${query}`));
  const { request } = await import("./index");
  const { G: { homelab, lounge } } = await import("./fixtures/guilds");
  const { ME, U } = await import("./fixtures/users");
  const { mockState } = await import("./state");
  const { buildSnapshot } = await import("./snapshot");
  const { on } = await import("./emitter");
  const changes: unknown[] = [];
  on("discord:dispatch", (event) => changes.push(event));
  const list = (guild: string) => request("GET", `/guilds/${guild}/scheduled-events`, null, null).body as ScheduledEvent[];
  const events = list(homelab.id);
  const voice = events.find((event) => event.name === "Rack tours");
  const swap = events.find((event) => event.name === "Hardware swap");
  const call = list(lounge.id).find((event) => event.name === "Community call");
  assert.isDefined(voice);
  assert.isDefined(swap);
  assert.isDefined(call);
  const path = (event: ScheduledEvent) => `/guilds/${event.guild_id}/scheduled-events/${event.id}`;
  const status = (event: ScheduledEvent, status: number) => request("PATCH", path(event), null, { status });
  const stagePath = `/stage-instances/${lounge.ch.stage}`;
  const startStage = (id = call.id) => request("POST", "/stage-instances", null, {
    channel_id: lounge.ch.stage, topic: call.name, privacy_level: 2, guild_scheduled_event_id: id, send_start_notification: true,
  });
  return { request, list, status, path, voice, swap, call, stagePath, startStage, changes, lounge, homelab, ME, U, s: mockState(), buildSnapshot };
}

test("Rack tours takes the room at the 15-minute boundary and releases it on completion", async () => {
  const { request, list, status, path, voice, homelab, changes } = await open();
  const start = Date.parse(voice.scheduled_start_time);
  expect(start).toBeGreaterThan(now);
  expect(start).toBeLessThanOrEqual(now + 15 * minute);
  const other = request("POST", `/guilds/${homelab.id}/scheduled-events`, null, {
    name: "Other tour", channel_id: voice.channel_id, entity_type: 2, scheduled_start_time: voice.scheduled_start_time,
  }).body as ScheduledEvent;
  changes.length = 0;
  vi.setSystemTime(start - 15 * minute - 1);
  expect(status(voice, 2).status).toBe(400);
  expect(status(voice, 3).status).toBe(400);
  vi.setSystemTime(start - 15 * minute);
  expect(status(voice, 2)).toMatchObject({ status: 200, body: { ...voice, status: 2 } });
  expect(status(voice, 2).status).toBe(400);
  expect(request("DELETE", path(voice), null, null).status).toBe(403);
  expect(status(other, 2).status).toBe(400);
  expect(list(homelab.id)).toContainEqual({ ...voice, status: 2 });
  vi.setSystemTime(start + minute);
  expect(status(voice, 3)).toMatchObject({ status: 200, body: { ...voice, status: 3 } });
  expect(changes).toMatchObject([
    { t: "GUILD_SCHEDULED_EVENT_UPDATE", d: { id: voice.id, status: 2 } },
    { t: "GUILD_SCHEDULED_EVENT_UPDATE", d: { id: voice.id, status: 3 } },
  ]);
  expect(request("GET", path(voice), null, null).status).toBe(404);
  expect(list(homelab.id).some((item) => item.id === voice.id)).toBe(false);
  expect(request("GET", "/users/@me/scheduled-events", null, null).body).toEqual([]);
  expect(status(other, 2).status).toBe(200);
});

test("activation rejects a mismatched voice room, an unauthorized manager and a canceled event", async () => {
  const { request, status, path, voice, s, homelab, lounge, U, ME, changes } = await open();
  const channel = s.channels.get(homelab.ch.vc_lounge);
  assert.isDefined(channel);
  channel.guild_id = lounge.id;
  expect(status(voice, 2).status).toBe(400);
  channel.guild_id = homelab.id;
  homelab.properties.owner_id = U.kai.id;
  expect(status(voice, 2).status).toBe(403);
  channel.permission_overwrites = [{ type: 1, id: ME.id, allow: String(Permissions.MANAGE_EVENTS), deny: String(Permissions.CONNECT) }];
  expect(status(voice, 2).status).toBe(403);
  expect(changes).toEqual([]);
  expect(request("DELETE", path(voice), null, null).status).toBe(204);
  expect(status(voice, 2).status).toBe(404);
});

test("Hardware swap uses the moved start, skips canceled dates and retains the series duration and RSVP", async () => {
  const { request, status, path, swap, list, changes } = await open();
  const start = Date.parse(swap.scheduled_start_time);
  const exceptions = `${path(swap)}/exceptions`;
  const cancel = (ms: number) => request("POST", exceptions, null, {
    original_scheduled_start_time: new Date(ms).toISOString(), is_canceled: true,
  });
  expect(cancel(start).status).toBe(200);
  expect(status(swap, 2).status).toBe(400);
  expect(request("PATCH", `${exceptions}/${idFromTimestamp(start)}`, null, {
    is_canceled: false, scheduled_start_time: new Date(now + 16 * minute).toISOString(),
  }).status).toBe(200);
  expect(status(swap, 2).status).toBe(400);
  expect(cancel(start + week).status).toBe(200);
  expect(request("PUT", `${path(swap)}/users/@me`, null, { response: 1 }).status).toBe(204);
  vi.setSystemTime(now + minute);
  expect(status(swap, 2)).toMatchObject({ status: 200, body: { status: 2, scheduled_start_time: swap.scheduled_start_time } });
  const next = {
    id: swap.id, status: 1, scheduled_start_time: new Date(start + 2 * week).toISOString(),
    scheduled_end_time: new Date(start + 2 * week + 120 * minute).toISOString(), recurrence_rule: swap.recurrence_rule,
  };
  expect(status(swap, 3)).toMatchObject({ status: 200, body: next });
  expect(changes.at(-1)).toMatchObject({ t: "GUILD_SCHEDULED_EVENT_UPDATE", d: next });
  expect(list(swap.guild_id)).toContainEqual(expect.objectContaining(next));
  expect(request("GET", "/users/@me/scheduled-events", null, null).body).toContainEqual(expect.objectContaining({ guild_scheduled_event_id: swap.id, response: 1 }));
  expect(status(swap, 2).status).toBe(400);
});

test("completing the final occurrence removes an exhausted series", async () => {
  const { request, path, swap, status } = await open();
  expect(request("PATCH", path(swap), null, { recurrence_rule: { ...swap.recurrence_rule, count: 1 } }).status).toBe(200);
  expect(status(swap, 2).status).toBe(200);
  expect(status(swap, 3)).toMatchObject({ status: 200, body: { id: swap.id, status: 3 } });
  expect(request("GET", path(swap), null, null).status).toBe(404);
});

test("only the linked Town Hall instance can start and finish Community call", async () => {
  const { request, path, list, status, call, voice, stagePath, startStage, lounge, changes, s, ME, buildSnapshot } = await open();
  expect(status(call, 2).status).toBe(400);
  expect(startStage(voice.id).status).toBe(404);
  const channel = s.channels.get(lounge.ch.stage);
  assert.isDefined(channel);
  const grant = channel.permission_overwrites?.find((overwrite) => overwrite.id === ME.id);
  assert.isDefined(grant);
  grant.deny = String(Permissions.CREATE_EVENTS);
  expect(startStage().status).toBe(403);
  expect(changes).toEqual([]);
  grant.deny = "0";
  const stage = startStage().body as StageInstance;
  expect(stage).toMatchObject({ channel_id: lounge.ch.stage, guild_scheduled_event_id: call.id });
  const live = { ...call, entity_id: stage.id, status: 2 };
  expect(buildSnapshot(s).guilds).toContainEqual(expect.objectContaining({ id: lounge.id, guild_scheduled_events: [live], stage_instances: [stage] }));
  expect(changes).toContainEqual(expect.objectContaining({ t: "GUILD_SCHEDULED_EVENT_UPDATE", d: live }));
  expect(status(call, 3).status).toBe(400);
  expect(startStage().status).toBe(400);
  expect(request("PATCH", stagePath, null, { guild_scheduled_event_id: null }).status).toBe(400);
  expect(request("PATCH", stagePath, null, { topic: "Discussion" }).body).toMatchObject({ guild_scheduled_event_id: call.id });
  grant.deny = String(Permissions.CREATE_EVENTS);
  expect(request("DELETE", stagePath, null, null).status).toBe(403);
  expect(request("GET", stagePath, null, null).body).toMatchObject({ id: stage.id });
  expect(request("GET", path(call), null, null).body).toEqual(live);
  grant.deny = "0";
  expect(request("DELETE", stagePath, null, null).status).toBe(204);
  expect(changes).toContainEqual(expect.objectContaining({ t: "GUILD_SCHEDULED_EVENT_UPDATE", d: { ...live, status: 3 } }));
  expect(changes.at(-1)).toMatchObject({ t: "STAGE_INSTANCE_DELETE", d: { id: stage.id } });
  expect(list(lounge.id)).toEqual([]);
  expect(request("GET", stagePath, null, null).status).toBe(404);
});

test("an unrelated Stage blocks Community call without canceling it when deleted", async () => {
  const { request, startStage, stagePath, call, list, lounge } = await open("events=live");
  expect(startStage().status).toBe(400);
  expect(request("DELETE", stagePath, null, null).status).toBe(204);
  expect(list(lounge.id)).toEqual([call]);
  expect(startStage().status).toBe(200);
});

test.each(["Stage", "voice", "external"])("retry fails only the first valid activation across all routes, starting with %s", async (kind) => {
  const { request, path, startStage, stagePath, call, voice, swap, changes, status } = await open("events=retry&voice=stage-empty");
  const event = kind === "Stage" ? call : kind === "voice" ? voice : swap;
  const start = () => event === call ? startStage() : status(event, 2);
  expect(status(voice, 3).status).toBe(400);
  expect(start().status).toBe(503);
  expect(changes).toEqual([]);
  expect(request("GET", stagePath, null, null).status).toBe(404);
  expect(request("GET", path(event), null, null).body).toEqual(event);
  expect(start().status).toBe(200);
  expect(request("GET", path(event), null, null).body).toMatchObject({ status: 2 });
  expect((event === call ? status(voice, 2) : startStage()).status).toBe(200);
});
