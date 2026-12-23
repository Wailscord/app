import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { mockState } from "@/platform/mock/state";
import { emit } from "@/stores";
import { loadEventMembers } from "@/stores/actions/eventMembers";
import { loadEvents, setEventInterest } from "@/stores/actions/events";
import { currentOccurrenceId } from "@/stores/eventRecurrence";
import { getGuildEvents } from "@/stores/events";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({
  DiscordService: service,
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
}));

beforeEach(() => {
  service.request.mockReset().mockImplementation(request);
  emit("READY", buildSnapshot(mockState()));
});
afterEach(() => { emit("LOGOUT", {}); });

test("offline attendees follow RSVP changes and include guild membership", async () => {
  const guildId = G.homelab.id;
  await loadEvents(guildId);
  const event = getGuildEvents(guildId).find((item) => item.interested);
  if (!event) throw new Error("Missing offline RSVP");
  const { members } = await loadEventMembers(guildId, event.id);
  expect(members.length).toBe(event.user_count);
  expect(members.find(({ user }) => user.id === ME.id)?.member?.user_id).toBe(ME.id);
  try {
    await setEventInterest(guildId, event.id, false);
    const updated = await loadEventMembers(guildId, event.id);
    expect(updated.members).toEqual(members.filter(({ user }) => user.id !== ME.id));
  } finally { await setEventInterest(guildId, event.id, true); }
});

test("a repeated full page cannot duplicate attendees or advance the cursor", async () => {
  const [event] = getGuildEvents(G.lounge.id);
  const body = Array.from({ length: 100 }, (_, i) => ({ guild_scheduled_event_id: event.id, user: { id: String(i + 1) } }));
  service.request.mockResolvedValue({ status: 200, body });
  const first = await loadEventMembers(event.guild_id, event.id);
  expect(first.next).toBe("100");
  const second = await loadEventMembers(event.guild_id, event.id, first.next);
  expect(second).toEqual({ members: [], next: undefined });
});

function recurringEvent() {
  const [event] = getGuildEvents(G.lounge.id);
  const series = {
    ...event, recurrence_rule: { start: event.scheduled_start_time, frequency: 3, interval: 1 }, guild_scheduled_event_exceptions: [],
  };
  emit("GUILD_SCHEDULED_EVENT_UPDATE", series);
  const occurrenceId = currentOccurrenceId(series);
  if (!occurrenceId) throw new Error("Missing first occurrence");
  return { ...series, occurrenceId };
}

test("occurrence overrides remove series attendees and add users by profile or ID", async () => {
  const { guild_id, id, occurrenceId } = recurringEvent();
  const row = { guild_scheduled_event_id: id };
  service.request.mockResolvedValueOnce({ status: 200, body: [
    { ...row, user: { id: "1" } }, { ...row, user: { id: "2" } },
  ] }).mockResolvedValueOnce({ status: 200, body: [
    { ...row, user_id: "1", response: 0 },
    { ...row, user_id: "2", response: 1 },
    { ...row, member: { user: { id: "3", username: "three" } }, response: 1 },
    { ...row, user_id: "4", response: 1 },
    { ...row, user_id: ME.id, response: 1 },
  ] });
  const { members, next } = await loadEventMembers(guild_id, id, undefined, occurrenceId);
  expect(members.map(({ user }) => user.id)).toEqual(["2", "3", "4", ME.id]);
  expect(members[1].user).toMatchObject({ username: "three" });
  expect(members[3].user).toMatchObject({ username: ME.username });
  expect(next).toBeUndefined();
});

test("overlapping full pages defer unseen overrides and never skip overflow attendees", async () => {
  const { guild_id, id, occurrenceId } = recurringEvent();
  const path = `/guilds/${guild_id}/scheduled-events/${id}`;
  const base = Array.from({ length: 200 }, (_, i) => 100 + 2 * i);
  const added = [...Array.from({ length: 100 }, (_, i) => i + 1), 101, 103, 104, 105, 107, 501];
  const removed = [102, 198, 300];
  const overrides = [...added, ...removed].sort((a, b) => a - b);
  service.request.mockImplementation(async (_method: string, url: string, query: Record<string, string[]>) => {
    const series = url === `${path}/users`;
    if (!series && url !== `${path}/${occurrenceId}/users`) throw new Error("Unexpected attendees path");
    const after = Number(query.after?.[0] ?? 0);
    const page = (series ? base : overrides).filter((n) => n > after).slice(0, 100);
    return { status: 200, body: page.map((n) => ({
      guild_scheduled_event_id: id,
      ...(series ? { user: { id: String(n) } } : { user_id: String(n), response: removed.includes(n) ? 0 : 1 }),
    })) };
  });

  const attendees: number[] = [];
  let after: string | undefined;
  do {
    const page = await loadEventMembers(guild_id, id, after, occurrenceId);
    expect(page.members.length).toBeLessThanOrEqual(100);
    attendees.push(...page.members.map(({ user }) => Number(user.id)));
    if (page.next) expect(Number(page.next)).toBeGreaterThan(Number(after ?? 0));
    after = page.next;
  } while (after);
  const expected = new Set([...base.filter((n) => !removed.includes(n)), ...added]);
  expect(attendees).toEqual([...expected].sort((a, b) => a - b));
});

test("conflicting user IDs cannot exclude someone else's RSVP", async () => {
  const { guild_id, id, occurrenceId } = recurringEvent();
  service.request.mockResolvedValueOnce({ status: 200, body: [{ guild_scheduled_event_id: id, user: { id: "1" } }] })
    .mockResolvedValueOnce({ status: 200, body: [
      { guild_scheduled_event_id: id, user_id: "1", member: { user: { id: "2" } }, response: 0 },
    ] });
  await expect(loadEventMembers(guild_id, id, undefined, occurrenceId)).rejects.toThrow();
});

test("canceling a date invalidates its pending attendees and blocks further requests", async () => {
  const { guild_id, id, occurrenceId } = recurringEvent();
  service.request.mockResolvedValue({ status: 200, body: [] });
  const pending = loadEventMembers(guild_id, id, undefined, occurrenceId);
  emit("GUILD_SCHEDULED_EVENT_UPDATE", {
    guild_id, id, guild_scheduled_event_exceptions: [{ guild_id, event_id: id, event_exception_id: occurrenceId, is_canceled: true }],
  });
  await expect(pending).rejects.toThrow();
  service.request.mockClear();
  await expect(loadEventMembers(guild_id, id, "100", occurrenceId)).rejects.toThrow();
  await expect(loadEventMembers(guild_id, id, undefined, "1")).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("a private room stops an in-flight attendee page and blocks further requests", async () => {
  const [event] = getGuildEvents(G.lounge.id);
  const pending = loadEventMembers(event.guild_id, event.id);
  emit("CHANNEL_UPDATE", { id: event.channel_id, guild_id: event.guild_id,
    permission_overwrites: [{ id: ME.id, type: 1, allow: "0", deny: "1024" }] });
  await expect(pending).rejects.toThrow();
  service.request.mockClear();
  await expect(loadEventMembers(event.guild_id, event.id)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("deleting an event invalidates pending attendees and blocks subsequent pages", async () => {
  const [event] = getGuildEvents(G.lounge.id);
  const pending = loadEventMembers(event.guild_id, event.id);
  emit("GUILD_SCHEDULED_EVENT_DELETE", event);
  await expect(pending).rejects.toThrow();
  service.request.mockClear();
  await expect(loadEventMembers(event.guild_id, event.id, "100")).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});
