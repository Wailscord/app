import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { on } from "@/platform/mock/emitter";
import { G } from "@/platform/mock/fixtures/guilds";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { mockState } from "@/platform/mock/state";
import type { GatewayDispatch } from "@/platform/types";
import { idFromTimestamp } from "@/utils/snowflake";
import { dispatch, emit, getReadState, hasUnread } from "./index";
import { bulkAck } from "./actions/channels";
import { canMarkEvents, markEvents, restoreEvents, unreadEvents, visibleEvents } from "./eventReadState";
import { External, Scheduled, Voice, type ScheduledEvent } from "./events";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({
  DiscordService: service,
  AppService: { setLocation: vi.fn(async () => undefined), notify: vi.fn(), setBadge: vi.fn(async () => undefined) },
  proxied: (url: string) => url,
}));

const guildId = "11";
const joined = Date.UTC(2026, 0, 1);
const after = idFromTimestamp(joined);
const older: ScheduledEvent = {
  id: idFromTimestamp(joined + 10), name: "Market", status: Scheduled, creator_id: "33", guild_id: guildId,
  channel_id: null, entity_type: External, scheduled_start_time: "2027-01-02T10:00:00Z", scheduled_end_time: null,
};
const newer = { ...older, id: idFromTimestamp(joined + 20), channel_id: "22", entity_type: Voice, scheduled_start_time: "2027-01-01T10:00:00Z" };
const latest = { ...older, id: idFromTimestamp(joined + 30) };

function ready(account = "me", partial = false, ack?: string) {
  emit("READY", {
    user: { id: account },
    guilds: [{
      id: guildId, owner_id: "33", joined_at: new Date(joined).toISOString(), roles: [{ id: guildId, permissions: "1024" }],
      channels: [{ id: "22", type: 2 }, { id: "44", type: 0, last_message_id: newer.id }],
      guild_scheduled_events: [newer, older, { ...older, id: idFromTimestamp(joined - 1) }],
    }],
    read_state: { partial, entries: [
      { id: "44", last_message_id: older.id, mention_count: 1 },
      { id: guildId, last_message_id: latest.id, mention_count: 0 },
      ...(ack ? [{ id: guildId, read_state_type: 1, last_acked_id: ack, badge_count: 12 }] : []),
    ] },
  });
}

function card(id = guildId) {
  const entry = unreadEvents(id);
  assert.isDefined(entry);
  return entry;
}

beforeEach(() => {
  service.request.mockReset().mockResolvedValue({ status: 204, body: null });
});
afterEach(() => { emit("LOGOUT", {}); });

test("join time bounds a frozen window, but access, cancellation and new tails are live", async () => {
  ready();
  const entry = card();
  expect(entry).toMatchObject({ after, through: newer.id, mentions: 2 });
  expect(visibleEvents(entry)).toEqual([older, newer]);
  emit("GUILD_SCHEDULED_EVENT_CREATE", latest);
  expect(visibleEvents(entry)).toEqual([older, newer]);
  expect(canMarkEvents(entry)).toBe(false);
  await bulkAck([], [entry]);
  emit("GUILD_SCHEDULED_EVENT_UPDATE", { ...latest, status: 4 });
  expect(canMarkEvents(entry)).toBe(true);
  emit("CHANNEL_UPDATE", { id: "22", permission_overwrites: [{ id: guildId, type: 0, allow: "0", deny: "1024" }] });
  expect(visibleEvents(entry)).toEqual([older]);
  expect(unreadEvents(guildId)?.through).toBe(older.id);
  await markEvents(entry);
  emit("GUILD_UPDATE", { id: guildId, nsfw_level: 1 });
  expect(visibleEvents(entry)).toEqual([]);
  expect(unreadEvents(guildId)).toBeUndefined();
  expect(service.request).not.toHaveBeenCalled();
});

test("event and room mutes hide cards and prevent stale marks", async () => {
  ready();
  const entry = card();
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: guildId, channel_overrides: [{ channel_id: "22", muted: true }] });
  expect(visibleEvents(entry)).toEqual([older]);
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: guildId, mute_scheduled_events: true, channel_overrides: [] });
  expect(visibleEvents(entry)).toEqual([]);
  await bulkAck([], [entry]);
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: guildId, mute_scheduled_events: false, muted: true, channel_overrides: [] });
  expect(unreadEvents(guildId)).toBeUndefined();
  expect(service.request).not.toHaveBeenCalled();
});

test("Undo preserves a partial read by another device and cannot rewind a newer ack", async () => {
  ready();
  const entry = card();
  const ack = { resource_id: guildId, entity_id: older.id, ack_type: 1 };
  emit("GUILD_FEATURE_ACK", { ...ack, ack_type: 2 });
  expect(visibleEvents(entry)).toEqual([older, newer]);
  emit("GUILD_FEATURE_ACK", ack);
  expect(visibleEvents(entry)).toEqual([newer]);
  await markEvents(entry);
  expect(service.request).toHaveBeenCalledWith("POST", `/guilds/${guildId}/ack/1/${newer.id}`, null, {});
  expect(visibleEvents(entry)).toEqual([]);
  emit("GUILD_SCHEDULED_EVENT_CREATE", latest);
  await restoreEvents(entry);
  expect(service.request).toHaveBeenLastCalledWith("POST", `/guilds/${guildId}/ack/1/${older.id}`, null, {});
  expect(visibleEvents(entry)).toEqual([newer]);
  expect(unreadEvents(guildId)?.mentions).toBe(2);
  const updated = card();
  await markEvents(updated);
  emit("GUILD_FEATURE_ACK", { ...ack, entity_id: idFromTimestamp(joined + 40) });
  await restoreEvents(updated);
  expect(service.request).toHaveBeenCalledTimes(3);
  expect(getReadState(guildId).ackMessageId).toBe(latest.id);
});

test("a failed Undo leaves the read intact and revoked access prevents a retry", async () => {
  ready();
  const entry = card();
  await markEvents(entry);
  service.request.mockRejectedValueOnce(new Error("offline"));
  await expect(restoreEvents(entry)).rejects.toThrow("offline");
  expect(visibleEvents(entry)).toEqual([]);
  emit("CHANNEL_DELETE", { id: newer.channel_id, guild_id: guildId });
  await restoreEvents(entry);
  expect(service.request).toHaveBeenCalledTimes(2);
  expect(unreadEvents(guildId)).toBeUndefined();
});

test("a failed mixed POST restores channel counts and only unconfirmed events", async () => {
  ready();
  const entry = card();
  service.request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  const saving = bulkAck(["44"], [entry, entry]);
  expect(service.request).toHaveBeenCalledWith("POST", "/read-states/ack-bulk", null, { read_states: [
    { channel_id: "44", message_id: newer.id, read_state_type: 0 },
    { channel_id: guildId, message_id: newer.id, read_state_type: 1 },
  ] });
  expect(hasUnread("44")).toBe(false);
  expect(unreadEvents(guildId)).toBeUndefined();
  emit("GUILD_FEATURE_ACK", { resource_id: guildId, ack_type: 1, entity_id: older.id });
  emit("GUILD_SCHEDULED_EVENT_CREATE", latest);
  await expect(saving).rejects.toThrow("Denied");
  expect(getReadState("44")).toMatchObject({ ackMessageId: older.id, mentionCount: 1 });
  expect(visibleEvents(entry)).toEqual([newer]);
  expect(unreadEvents(guildId)).toMatchObject({ through: latest.id, mentions: 2 });
});

test("partial READY keeps confirmed reads only for the same account and invalidates pending writes", async () => {
  ready("me", false, older.id);
  const entry = card();
  expect(entry.mentions).toBe(1);
  const saving = markEvents(entry);
  ready("me", true);
  await expect(saving).rejects.toMatchObject({ name: "AbortError" });
  expect(visibleEvents(entry)).toEqual([]);
  const next = card();
  expect(next.after).toBe(older.id);
  ready("other", true);
  await markEvents(next);
  await restoreEvents(entry);
  expect(visibleEvents(next)).toEqual([]);
  expect(unreadEvents(guildId)?.after).toBe(after);
  expect(service.request).toHaveBeenCalledTimes(1);
});

test("creating an event marks it as read but leaves a later event unread", () => {
  ready();
  emit("GUILD_SCHEDULED_EVENT_CREATE", { ...latest, creator_id: "me" });
  expect(unreadEvents(guildId)).toBeUndefined();
  const incoming = { ...older, id: idFromTimestamp(joined + 40) };
  emit("GUILD_SCHEDULED_EVENT_CREATE", incoming);
  emit("GUILD_FEATURE_ACK", { resource_id: guildId, ack_type: 1, entity_id: latest.id });
  expect(card().after).toBe(latest.id);
  expect(visibleEvents(card())).toEqual([incoming]);
});

test("mock feature and mixed acks dispatch and survive snapshot hydration independently", async () => {
  const state = mockState();
  const saved = new Map(state.readStates);
  const received: GatewayDispatch[] = [];
  const off = on("discord:dispatch", (event) => {
    received.push(event as GatewayDispatch);
    dispatch(event as GatewayDispatch);
  });
  try {
    service.request.mockImplementation(request);
    emit("READY", buildSnapshot(state));
    const { id, ch } = G.lounge;
    const entry = card(id);
    expect(visibleEvents(entry).length).toBeGreaterThan(0);
    await markEvents(entry);
    expect(received).toContainEqual(expect.objectContaining({ t: "GUILD_FEATURE_ACK", d: { resource_id: id, ack_type: 1, entity_id: entry.through } }));
    await restoreEvents(entry);
    emit("READY", buildSnapshot(state));
    const restored = card(id);
    expect(restored.after).toBe(entry.after);
    await bulkAck([ch.general], [restored]);
    emit("READY", buildSnapshot(state));
    expect(unreadEvents(id)).toBeUndefined();
    expect(hasUnread(ch.general)).toBe(false);
    expect(getReadState(id).ackMessageId).toBeNull();
  } finally {
    off();
    state.readStates = saved;
  }
});
