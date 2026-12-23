import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, RelationshipType, type Channel, type User, type VoiceState } from "@/discord/types";
import { Permissions as P } from "@/utils/permissions";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { useWatching } from "@/views/audio/watchStream";
import type { Invite } from "./actions/guilds";
import { emit } from "./dispatcher";
import { resumeGatewaySession } from "./lurking";
import { getVoiceState, useVoiceStateStore } from "./voiceState";
import { getGuilds, isGuestGuild, isJoinedGuild } from "./guild";
import { inviteVoiceTarget, liveInviteStream, useVoiceInviteState, voiceInviteChannel, type VoiceInviteTarget } from "./voiceInvites";

vi.mock("@/platform/native", () => ({
  DiscordService: { request: vi.fn() }, NativeEvents: { onConnection: () => vi.fn() }, proxied: (url: string) => url,
}));
vi.mock("@/views/audio/liveVoice", async () => {
  const { create } = await import("zustand");
  const store = create(() => ({ call: null }));
  return { useLiveVoice: Object.assign((select: (state: { call: null }) => unknown) => select(store.getState()), store) };
});
vi.mock("@/views/audio/watchStream", async () => {
  const { create } = await import("zustand");
  const store = create(() => ({ streams: [] }));
  return { useWatching: Object.assign((select: (state: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) };
});

const joinedAt = "2026-01-01T00:00:00.000Z";
const users = ["1", "2", "3", "4"].map((id) => ({
  id, username: `user${id}`, discriminator: "0", avatar: null, global_name: null,
}));
const owner: VoiceState = {
  user_id: "2", guild_id: "100", channel_id: "101", session_id: "owner-session", self_stream: true,
  deaf: false, mute: false, self_deaf: false, self_mute: false, self_video: false, suppress: false, request_to_speak_timestamp: null,
};
const guild = {
  id: "100", name: "Server", owner_id: "4", joined_at: joinedAt,
  roles: [{ id: "100", permissions: String(P.VIEW_CHANNEL | P.CONNECT) }],
  members: users.map(({ id }) => ({ user_id: id, roles: [], joined_at: joinedAt, flags: 0, pending: false })),
  channels: [
    { id: "101", name: "Voice", type: ChannelType.GUILD_VOICE },
    { id: "102", name: "Other", type: ChannelType.GUILD_VOICE },
    { id: "103", name: "Stage", type: ChannelType.GUILD_STAGE_VOICE },
  ],
  voice_states: [owner, { ...owner, user_id: "3", session_id: "third", self_stream: false },
    { ...owner, user_id: "4", channel_id: "102", session_id: "fourth" }],
};
const ready = { user: users[0], users: users.slice(1), session_id: "local", auth_session_id_hash: "auth", guilds: [guild] };
const invite: Invite = {
  code: "voice-code", guild: { id: "100", name: "Server", icon: null },
  channel: { id: "101", type: ChannelType.GUILD_VOICE, guild_id: "100" },
};
const target: VoiceInviteTarget = { guildId: "100", channelId: "101", channelType: ChannelType.GUILD_VOICE };
const streamTarget: VoiceInviteTarget = { ...target, streamUserId: "2" };

function readState(selected: VoiceInviteTarget | undefined = streamTarget) {
  let result = {
    joined: false, participants: [] as User[], watching: false, connected: false, canJoin: false,
    channel: undefined as Channel | undefined, stream: undefined as VoiceState | undefined,
  };
  function Probe() {
    result = { ...result, ...useVoiceInviteState(selected) };
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  return result;
}

function connect(channelId = "101", sessionId = "local") {
  emit("VOICE_STATE_UPDATE", { ...owner, user_id: "1", channel_id: channelId, session_id: sessionId, self_stream: false });
  useLiveVoice.setState({ call: { channelId, phase: "connected", canSpeak: true, canHear: true, requiresPTT: false } });
}

function playback() {
  useWatching.setState({ streams: [
    { watch: 1, account: "1", ownerId: "3", channelId: "101", sessionId: "other", phase: "connected", paused: false },
    { watch: 2, account: "1", ownerId: "2", channelId: "101", sessionId: "owner-session", phase: "connected", paused: false },
  ] });
}

beforeEach(() => emit("READY", ready));
afterEach(() => {
  emit("LOGOUT", null);
  useLiveVoice.setState({ call: null });
  useWatching.setState({ streams: [] });
});

test("classifies only pure guild voice and Stage targets and pins every destination field", () => {
  expect(inviteVoiceTarget(invite)).toEqual(target);
  expect(inviteVoiceTarget({ ...invite, type: 0, flags: 2, roles: [] })).toEqual(target);
  expect(inviteVoiceTarget({ ...invite, channel: { id: "101", type: ChannelType.GUILD_STAGE_VOICE } })?.channelType).toBe(13);
  const streaming = { ...invite, target_type: 1, target_user: { id: "2" } };
  expect(inviteVoiceTarget(streaming)).toEqual(streamTarget);
  expect(inviteVoiceTarget(streaming, streamTarget)).toBe(streamTarget);
  for (const change of [{ guildId: "200" }, { channelId: "102" }, { channelType: 13 }, { streamUserId: "3" }, { streamUserId: undefined }]) {
    expect(inviteVoiceTarget(streaming, { ...streamTarget, ...change })).toBeUndefined();
  }
  expect(inviteVoiceTarget(invite, streamTarget)).toBeUndefined();
  expect(inviteVoiceTarget(undefined)).toBeUndefined();
});

test("guest voice access pins its scope and requires the gateway member flag without granting membership", () => {
  const guestInvite = { ...invite, flags: 1 };
  const guest = { ...target, guest: true };
  expect(inviteVoiceTarget(guestInvite)).toEqual(guest);
  expect(inviteVoiceTarget(guestInvite, target)).toBeUndefined();
  expect(inviteVoiceTarget(invite, guest)).toBeUndefined();
  emit("READY", { ...ready, guilds: [{ ...guild, joined_at: null }] });
  expect(voiceInviteChannel(guest)).toBeUndefined();
  expect(isGuestGuild(guild.id)).toBe(false);
  emit("GUILD_MEMBER_UPDATE", { guild_id: guild.id, user: { id: "1" }, flags: 16 });
  expect(voiceInviteChannel(guest)?.id).toBe("101");
  expect(isJoinedGuild(guild.id)).toBe(false);
  expect(getGuilds()).toEqual([]);
  expect(voiceInviteChannel(target)).toBeUndefined();
  expect(readState({ ...streamTarget, guest: true }).joined).toBe(false);
  expect(liveInviteStream({ ...streamTarget, guest: true })?.user_id).toBe("2");
  emit("GUILD_DELETE", { id: guild.id });
  expect(voiceInviteChannel(guest)).toBeUndefined();
  expect(liveInviteStream({ ...streamTarget, guest: true })).toBeUndefined();
});

test("guest flags override join metadata and invalidate normal server lists immediately", () => {
  expect(getGuilds().map((g) => g.id)).toContain(guild.id);
  emit("GUILD_MEMBER_UPDATE", { guild_id: guild.id, user_id: "1", flags: 16 });
  expect(isJoinedGuild(guild.id)).toBe(false);
  expect(getGuilds()).toEqual([]);
  emit("GUILD_MEMBER_UPDATE", { guild_id: guild.id, user: { id: "1" }, flags: 0 });
  expect(isJoinedGuild(guild.id)).toBe(true);
  expect(getGuilds().map((g) => g.id)).toContain(guild.id);
});

test("rejects application, event and role grants and malformed mixed invite scope", () => {
  const invalid: Record<string, unknown>[] = [
    { type: 1 }, { type: null }, { target_type: 0 }, { target_type: 2 }, { target_type: null },
    { target_application: { id: "9" } }, { guild_scheduled_event: { id: "9" } },
    { roles: [{ id: "9" }] }, { roles: {} }, { flags: 8 }, { flags: -1 }, { flags: 1.5 },
    { guild: undefined }, { guild: { id: "0" } }, { guild_id: "200" }, { guild_id: null }, { profile: { id: "200" } },
    { channel: { id: "101", type: 1 } }, { channel: { id: "101", type: 0 } },
    { channel: { id: "101", type: 2, guild_id: "200" } }, { channel: { id: "101", type: 2, guild_id: null } },
    { channel: { id: "101", type: 2, recipients: [] } }, { channel: { id: "101", type: 2, recipient_ids: ["2"] } },
    { channel: { id: "101", type: 2, parent_id: "bad" } }, { target_user: { id: "2" } },
    { target_type: 1 }, { target_type: 1, target_user: { id: "0" } }, { target_type: 1, target_user: { id: 2 } },
  ];
  for (const patch of invalid) expect(inviteVoiceTarget({ ...invite, ...patch } as Invite), JSON.stringify(patch)).toBeUndefined();
});

test("uses only current authorized channel participants and advertised voice-state streams", () => {
  const state = readState();
  expect(state.channel?.id).toBe("101");
  expect(state.joined).toBe(true);
  expect(state.canJoin).toBe(true);
  expect(state.participants.map((user) => user.id)).toEqual(["2", "3"]);
  expect(state.stream).toBe(getVoiceState("100", "2"));
  expect(state.connected).toBe(false);
  expect(state.watching).toBe(false);
  expect(readState(target).stream).toBeUndefined();
  expect(readState({ ...streamTarget, channelId: "102" }).stream).toBeUndefined();
  expect(readState({ ...streamTarget, channelId: "102" }).participants.map((user) => user.id)).toEqual(["4"]);
  expect(voiceInviteChannel({ ...target, channelId: "999" })).toBeUndefined();
  expect(voiceInviteChannel({ ...target, channelType: 13 })).toBeUndefined();
  expect(voiceInviteChannel({ ...target, guildId: "200" })).toBeUndefined();
});

test("invite target and optional preview user objects cannot supply voice or member state", () => {
  const forged = {
    ...invite, target_type: 1, target_user: { id: "9", ...owner, user_id: "9", username: "forged" },
    approximate_member_count: 900, approximate_presence_count: 800,
  };
  const classified = inviteVoiceTarget(forged);
  if (!classified) throw new Error("Expected a structurally valid stream target");
  expect(classified.streamUserId).toBe("9");
  expect(liveInviteStream(classified)).toBeUndefined();
  emit("VOICE_STATE_UPDATE", { ...owner, self_stream: false });
  emit("STREAM_CREATE", { stream_key: "guild:100:101:2", viewer_ids: ["1"] });
  expect(liveInviteStream(streamTarget)).toBeUndefined();
  emit("VOICE_STATE_UPDATE", owner);
  expect(liveInviteStream(streamTarget)).toBe(getVoiceState("100", "2"));
});

test("VIEW and age restrictions hide data while revoked CONNECT only disables joining", () => {
  emit("CHANNEL_UPDATE", { id: "101", permission_overwrites: [{ id: "1", type: 1, allow: "0", deny: String(P.CONNECT) }] });
  expect(readState().channel?.id).toBe("101");
  expect(readState().participants.map((user) => user.id)).toEqual(["2", "3"]);
  expect(readState().canJoin).toBe(false);
  emit("CHANNEL_UPDATE", { id: "101", permission_overwrites: [{ id: "1", type: 1, allow: "0", deny: String(P.VIEW_CHANNEL) }] });
  expect(readState()).toMatchObject({ channel: undefined, participants: [], stream: undefined, connected: false, watching: false, canJoin: false });
  expect(liveInviteStream(streamTarget)).toBeUndefined();
  emit("CHANNEL_UPDATE", { id: "101", permission_overwrites: [], nsfw: true });
  expect(voiceInviteChannel(target)).toBeUndefined();
  emit("CHANNEL_UPDATE", { id: "101", nsfw: false, type: ChannelType.GUILD_STAGE_VOICE });
  expect(voiceInviteChannel(target)).toBeUndefined();
});

test("screening, revoked membership, lurked guilds and guest records never disclose voice", () => {
  emit("GUILD_MEMBER_UPDATE", { guild_id: "100", user_id: "1", pending: true });
  expect(readState()).toMatchObject({ joined: true, channel: undefined, participants: [], canJoin: false });
  emit("GUILD_MEMBER_UPDATE", { guild_id: "100", user_id: "1", pending: false, flags: 16 });
  expect(readState()).toMatchObject({ joined: false, channel: undefined, participants: [] });
  emit("GUILD_MEMBER_UPDATE", { guild_id: "100", user_id: "1", flags: 0 });
  expect(voiceInviteChannel(target)?.id).toBe("101");
  emit("GUILD_MEMBER_REMOVE", { guild_id: "100", user: { id: "1" } });
  expect(readState()).toMatchObject({ joined: false, channel: undefined, participants: [], stream: undefined });
  emit("READY", { ...ready, guilds: [{ ...guild, joined_at: null }] });
  expect(voiceInviteChannel(target)).toBeUndefined();
  emit("READY", ready);
  emit("GUILD_DELETE", { id: "100", unavailable: true });
  expect(voiceInviteChannel(target)).toBeUndefined();
});

test("a fetched profile is not membership and a current guild owner does not need a cached self member", () => {
  emit("READY", { ...ready, guilds: [] });
  expect(inviteVoiceTarget(invite)).toEqual(target);
  expect(readState()).toMatchObject({ joined: false, channel: undefined, participants: [] });
  emit("READY", { ...ready, guilds: [{ ...guild, owner_id: "1", members: guild.members.slice(1) }] });
  expect(voiceInviteChannel(target)?.id).toBe("101");
});

test("ended, moved, unknown, bot, system, blocked and ignored stream owners are unavailable", () => {
  for (const patch of [{ self_stream: false }, { channel_id: null }, { channel_id: "102" }, { session_id: "" }]) {
    emit("VOICE_STATE_UPDATE", { ...owner, ...patch });
    expect(liveInviteStream(streamTarget)).toBeUndefined();
  }
  emit("VOICE_STATE_UPDATE", owner);
  for (const patch of [{ bot: true }, { bot: false, system: true }]) {
    emit("USER_UPDATE", { id: "2", ...patch });
    expect(liveInviteStream(streamTarget)).toBeUndefined();
  }
  emit("USER_UPDATE", { id: "2", system: false });
  expect(liveInviteStream(streamTarget)).toBeDefined();
  emit("RELATIONSHIP_ADD", { id: "2", type: RelationshipType.BLOCKED });
  expect(readState().participants.map((user) => user.id)).toEqual(["3"]);
  expect(liveInviteStream(streamTarget)).toBeUndefined();
  emit("RELATIONSHIP_REMOVE", { id: "2" });
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "2" });
  expect(liveInviteStream(streamTarget)).toBeUndefined();
  emit("RELATIONSHIP_UNIGNORE_USER_SUCCESS", { userId: "2" });
  emit("GUILD_MEMBER_REMOVE", { guild_id: "100", user: { id: "2" } });
  expect(liveInviteStream(streamTarget)).toBeUndefined();
  emit("VOICE_STATE_UPDATE", { ...owner, user_id: "9" });
  expect(readState().participants.map((user) => user.id)).toEqual(["3"]);
  expect(liveInviteStream({ ...target, streamUserId: "9" })).toBeUndefined();
});

test("native connection and playback must match this account, exact room and current voice sessions", () => {
  connect("102");
  playback();
  expect(readState().connected).toBe(false);
  expect(readState().watching).toBe(false);
  connect("101", "other-device");
  expect(readState().connected).toBe(false);
  connect();
  expect(readState()).toMatchObject({ connected: true, watching: true });
  for (const patch of [{ account: "3" }, { ownerId: "3" }, { channelId: "102" }, { sessionId: "old-owner-session" }]) {
    useWatching.setState({ streams: [{ watch: 1, account: "1", ownerId: "2", channelId: "101", sessionId: "owner-session", phase: "connected", paused: false, ...patch }] });
    expect(readState().watching).toBe(false);
  }
  playback();
  emit("VOICE_STATE_UPDATE", { ...owner, session_id: "new-owner-session" });
  expect(readState().watching).toBe(false);
  emit("VOICE_STATE_UPDATE", owner);
  useLiveVoice.setState({ call: { channelId: "101", phase: "connecting", canSpeak: false, canHear: false, requiresPTT: false } });
  expect(readState()).toMatchObject({ connected: false, watching: false });
  connect();
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "2" });
  expect(readState()).toMatchObject({ connected: true, watching: false, stream: undefined });
});

test("a resumed generation exposes only freshly observed voice objects and never retained participants", async () => {
  const cached = getVoiceState("100", "2");
  connect();
  playback();
  emit("CONNECTION_CLOSED", null);
  emit("CONNECTION_OPEN", null);
  await resumeGatewaySession(async () => "local");
  emit("RESUMED", null);
  expect(readState()).toMatchObject({ channel: { id: "101" }, participants: [], stream: undefined, connected: false, watching: false });
  if (!cached) throw new Error("Expected the READY voice snapshot");
  useVoiceStateStore.getState().states.get("100")?.set("2", cached);
  expect(liveInviteStream(streamTarget)).toBeUndefined();
  emit("VOICE_STATE_UPDATE", { ...owner, user_id: "4", channel_id: "102" });
  expect(readState().participants).toEqual([]);
  expect(liveInviteStream(streamTarget)).toBeUndefined();
  emit("VOICE_STATE_UPDATE", { ...owner, session_id: "fresh-owner" });
  expect(readState().participants.map((user) => user.id)).toEqual(["2"]);
  expect(liveInviteStream(streamTarget)?.session_id).toBe("fresh-owner");
  expect(readState()).toMatchObject({ connected: false, watching: false });
  connect();
  expect(readState()).toMatchObject({ connected: true, watching: false });
  emit("VOICE_STATE_UPDATE", { ...owner, session_id: "fresh-owner", self_stream: false });
  expect(liveInviteStream(streamTarget)).toBeUndefined();
  expect(readState().watching).toBe(false);
});

test("fresh batch, passive, supplemental and guild voice snapshots recover after resume without reviving other users", async () => {
  const events = [
    { type: "VOICE_STATE_UPDATE_BATCH", data: { voice_states: [{ ...owner }] } },
    { type: "PASSIVE_UPDATE_V2", data: { guild_id: "100", updated_voice_states: [{ ...owner }] } },
    { type: "READY_SUPPLEMENTAL", data: { guilds: [{ id: "100", voice_states: [{ ...owner }] }] } },
    { type: "GUILD_CREATE", data: { ...guild, voice_states: [{ ...owner }] } },
  ];
  for (const event of events) {
    emit("READY", ready);
    emit("CONNECTION_CLOSED", null);
    emit("CONNECTION_OPEN", null);
    await resumeGatewaySession(async () => "local");
    emit("RESUMED", null);
    expect(liveInviteStream(streamTarget)).toBeUndefined();
    emit(event.type, event.data);
    expect(liveInviteStream(streamTarget)?.session_id, event.type).toBe("owner-session");
    expect(readState().participants.map((user) => user.id), event.type).toEqual(["2"]);
    emit("CHANNEL_UPDATE", { id: "101", permission_overwrites: [{ id: "1", type: 1, allow: "0", deny: String(P.VIEW_CHANNEL) }] });
    emit(event.type === "GUILD_CREATE" ? "VOICE_STATE_UPDATE" : event.type, event.type === "GUILD_CREATE" ? { ...owner } : event.data);
    expect(liveInviteStream(streamTarget)).toBeUndefined();
    expect(readState().participants).toEqual([]);
  }
});

test("resume cannot validate an advertisement after auth replacement or membership revocation", async () => {
  emit("CONNECTION_CLOSED", null);
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
  emit("CONNECTION_OPEN", null);
  await resumeGatewaySession(async () => "local");
  emit("RESUMED", null);
  emit("VOICE_STATE_UPDATE", { ...owner });
  expect(liveInviteStream(streamTarget)).toBeUndefined();
  emit("READY", ready);
  emit("CONNECTION_CLOSED", null);
  emit("GUILD_MEMBER_REMOVE", { guild_id: "100", user: { id: "1" } });
  emit("CONNECTION_OPEN", null);
  await resumeGatewaySession(async () => "local");
  emit("RESUMED", null);
  emit("VOICE_STATE_UPDATE", { ...owner });
  expect(readState()).toMatchObject({ joined: false, channel: undefined, participants: [], stream: undefined });
});

test("auth changes and closed or replaced gateway generations invalidate retained snapshots", async () => {
  connect();
  playback();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
  expect(readState()).toMatchObject({ joined: false, channel: undefined, participants: [], stream: undefined, connected: false, watching: false });
  emit("READY", ready);
  expect(liveInviteStream(streamTarget)).toBeDefined();
  emit("CONNECTION_CLOSED", null);
  expect(liveInviteStream(streamTarget)).toBeUndefined();
  emit("CONNECTION_OPEN", null);
  await resumeGatewaySession(async () => "local");
  emit("RESUMED", null);
  expect(liveInviteStream(streamTarget)).toBeUndefined();
  emit("READY", { ...ready, session_id: "new-local" });
  expect(liveInviteStream(streamTarget)).toBeDefined();
  connect("101", "local");
  expect(readState().connected).toBe(false);
  connect("101", "new-local");
  expect(readState().connected).toBe(true);
  emit("READY", { ...ready, user: users[2], auth_session_id_hash: "other-account" });
  expect(readState()).toMatchObject({ connected: false, watching: false });
  emit("LOGOUT", null);
  expect(readState()).toMatchObject({ joined: false, participants: [], stream: undefined });
});
