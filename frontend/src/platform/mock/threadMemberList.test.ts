import { afterEach, assert, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { on } from "./emitter";
import { G } from "./fixtures/guilds";
import { ME, U } from "./fixtures/users";
import { gatewaySend } from "./gateway";
import { buildThreadMemberListUpdate, presenceOf, type ThreadMemberListUpdate } from "./memberList";
import { mockState } from "./state";
import { threadParticipants } from "./threadMembers";

const guild = G.lounge;

function releaseThread() {
  const thread = guild.threads.find((t) => t.name === "Release planning");
  assert(thread);
  return thread;
}

afterEach(() => vi.useRealTimers());

test("Release planning delivers exactly its four joined participants with hydrated members and presences", () => {
  vi.useFakeTimers();
  mockState();
  const thread = releaseThread();
  const events: { t: string; d: ThreadMemberListUpdate }[] = [];
  const off = on("discord:dispatch", (event) => events.push(event as typeof events[number]));
  try {
    gatewaySend(37, { subscriptions: { [guild.id]: { thread_member_lists: [thread.id] } } });
    vi.runOnlyPendingTimers();
    expect(events.map((e) => e.t)).toEqual(["THREAD_MEMBER_LIST_UPDATE"]);
    const update = events[0].d;
    expect(update).toMatchObject({ guild_id: guild.id, thread_id: thread.id });
    expect(update.members.map((m) => m.user_id).toSorted()).toEqual([U.kai.id, U.nova.id, U.milo.id, ME.id].toSorted());
    for (const { user_id, member, presence } of update.members) {
      const fixture = guild.members.find((m) => m.user_id === user_id);
      expect(member).toMatchObject({ roles: fixture?.roles, joined_at: fixture?.joined_at, user: { id: user_id } });
      const status = presenceOf(user_id);
      expect(presence).toMatchObject({ user: { id: user_id }, status: status.status, activities: status.activities, client_status: status.client_status });
    }
  } finally { off(); }
});

test("fixtures without previews reveal only their known owner and joined member", () => {
  const thread = { ...releaseThread(), member_ids_preview: undefined, owner_id: U.kai.id, member: { join_timestamp: "2026-01-01T00:00:00.000Z", flags: 0 } };
  const state = { ...mockState(), threadParticipants: new Map<string, Set<string>>() };
  expect(buildThreadMemberListUpdate(guild, thread, threadParticipants(state, thread)).members.map((m) => m.user_id)).toEqual([U.kai.id, ME.id]);
  state.threadParticipants.delete(thread.id);
  const unjoined = { ...thread, member: undefined };
  expect(buildThreadMemberListUpdate(guild, unjoined, threadParticipants(state, unjoined)).members.map((m) => m.user_id)).toEqual([U.kai.id]);
  expect(buildThreadMemberListUpdate(guild, thread, ["unknown"]).members).toEqual([]);
});

test("thread snapshots reject archived, gated, foreign, missing and announcement thread subscriptions", () => {
  vi.useFakeTimers();
  const state = mockState();
  const original = releaseThread();
  const parent = state.channels.get(original.parent_id ?? "");
  assert(parent);
  const fixtures: Channel[] = [
    { ...original, id: "test-archived", thread_metadata: { ...original.thread_metadata, archived: true } as Channel["thread_metadata"] },
    { ...original, id: "test-foreign", guild_id: G.rust.id },
    { ...original, id: "test-missing-parent", parent_id: "absent" },
    { ...original, id: "test-foreign-parent", parent_id: G.rust.ch.general },
    { ...original, id: "test-announcement", type: ChannelType.ANNOUNCEMENT_THREAD },
    { ...original, id: "test-media", type: ChannelType.MEDIA_THREAD },
    { ...original, id: "test-gated", parent_id: "test-denied-parent" },
  ];
  const denied: Channel = { ...parent, id: "test-denied-parent", permission_overwrites: [{ id: ME.id, type: 1, allow: "0", deny: "1024" }] };
  for (const channel of [...fixtures, denied]) {
    state.channels.set(channel.id, channel);
    state.guildOf.set(channel.id, guild);
  }
  const events: unknown[] = [];
  const off = on("discord:dispatch", (event) => events.push(event));
  try {
    gatewaySend(37, { subscriptions: { [guild.id]: { thread_member_lists: [...fixtures.map((t) => t.id), "absent"] } } });
    vi.runOnlyPendingTimers();
    expect(events).toEqual([]);
  } finally {
    off();
    for (const channel of [...fixtures, denied]) {
      state.channels.delete(channel.id);
      state.guildOf.delete(channel.id);
      state.threadParticipants.delete(channel.id);
    }
  }
});

test("an archive arriving before mock delivery prevents a stale thread snapshot", () => {
  vi.useFakeTimers();
  const state = mockState();
  const thread = releaseThread();
  const events: unknown[] = [];
  const off = on("discord:dispatch", (event) => events.push(event));
  try {
    gatewaySend(37, { subscriptions: { [guild.id]: { thread_member_lists: [thread.id] } } });
    state.channels.set(thread.id, { ...thread, thread_metadata: { ...thread.thread_metadata, archived: true } as Channel["thread_metadata"] });
    vi.runOnlyPendingTimers();
    expect(events).toEqual([]);
  } finally { off(); state.channels.set(thread.id, thread); }
});

test("ordinary channel subscriptions still emit ranged guild lists instead of thread snapshots", () => {
  vi.useFakeTimers();
  const events: { t: string; d: { guild_id: string; id: string; ops: unknown[] } }[] = [];
  const off = on("discord:dispatch", (event) => events.push(event as typeof events[number]));
  try {
    gatewaySend(37, { subscriptions: { [guild.id]: { channels: { [guild.ch.general]: [[0, 9], [10, 19]] } } } });
    vi.runOnlyPendingTimers();
    expect(events.map((e) => e.t)).toEqual(["GUILD_MEMBER_LIST_UPDATE"]);
    expect(events[0].d).toMatchObject({ guild_id: guild.id, id: "everyone", ops: [
      { op: "SYNC", range: [0, 9] }, { op: "SYNC", range: [10, 19] },
    ] });
  } finally { off(); }
});
