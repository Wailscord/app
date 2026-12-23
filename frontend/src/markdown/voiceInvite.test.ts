import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type VoiceState } from "@/discord/types";
import { getPath, navigate } from "@/router";
import { dispatch, emit } from "@/stores/dispatcher";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { Permissions } from "@/utils/permissions";
import { voiceInviteChannel } from "@/stores/voiceInvites";
import { openVoiceInvite } from "./voiceInvite";

const service = vi.hoisted(() => ({ join: vi.fn(), watch: vi.fn() }));
vi.mock("@/views/audio/GuildVoiceJoin", () => ({ joinVoiceShortcut: service.join }));
vi.mock("@/views/audio/watchStream", () => ({ watchStream: service.watch, useWatching: Object.assign(() => undefined, { getState: () => ({ streams: [] }), subscribe: () => () => {} }) }));
vi.mock("@/platform/native", () => ({
  DiscordService: {}, AppService: { setLocation: vi.fn(async () => {}) },
  NativeEvents: { onConnection: () => vi.fn() }, proxied: (value: string) => value,
}));
const peer = { id: "2", username: "nova", discriminator: "0", avatar: null, global_name: null };
const room = { id: "11", type: ChannelType.GUILD_VOICE, name: "Movie night" };
const target = { guildId: "10", channelId: room.id, channelType: room.type, streamUserId: peer.id };
const guild = { id: "10", name: "Club", icon: null, owner_id: "3", joined_at: "2026-01-01T00:00:00Z",
  roles: [{ id: "10", permissions: String(Permissions.VIEW_CHANNEL | Permissions.CONNECT) }],
  channels: [room], members: [{ user_id: "1", roles: [] }, { user_id: peer.id, roles: [] }],
};
const stream: VoiceState = { guild_id: guild.id, channel_id: room.id, user_id: peer.id, session_id: "owner",
  self_stream: true, deaf: false, mute: false, self_deaf: false, self_mute: false, self_video: false, suppress: false, request_to_speak_timestamp: null };
const ready = { user: { id: "1" }, users: [peer], auth_session_id_hash: "offline", session_id: "local", guilds: [{ ...guild, voice_states: [stream] }] };
const invite = { code: "movie", type: 0, target_type: 1, guild, channel: room, target_user: peer };
const open = (join = true, signal = new AbortController().signal) => openVoiceInvite(invite, target, "1", signal, join);
function connect() {
  emit("VOICE_STATE_UPDATE", { ...stream, user_id: "1", session_id: "local", self_stream: false });
  useLiveVoice.setState({ call: { channelId: room.id, phase: "connected", canSpeak: true, canHear: true, requiresPTT: false } });
}

beforeEach(() => {
  vi.useFakeTimers();
  emit("READY", ready);
  navigate("/channels/@me");
  service.join.mockReset().mockImplementation((request: () => unknown) => request());
  service.watch.mockReset();
});
afterEach(() => {
  emit("LOGOUT", null);
  useLiveVoice.setState({ call: null });
  vi.useRealTimers();
});

test("a Watch invite stops at onboarding, even if the stream is live and visible", async () => {
  emit("GUILD_UPDATE", { id: guild.id, features: ["COMMUNITY", "GUILD_ONBOARDING"] });
  emit("GUILD_MEMBER_UPDATE", { guild_id: guild.id, user: { id: "1" }, flags: 8 });
  await open();
  expect(getPath()).toBe("/channels/10/onboarding");
  expect(service.join).not.toHaveBeenCalled();
  expect(service.watch).not.toHaveBeenCalled();
});

test("visiting a voice breadcrumb opens only the exact authorized chat", async () => {
  await open(false);
  expect(getPath()).toBe("/channels/10/11");
  expect(service.join).not.toHaveBeenCalled();
  expect(service.watch).not.toHaveBeenCalled();
});

test("Watch waits for both the live native call and the current self voice session", async () => {
  const opening = open();
  expect(service.join).toHaveBeenCalledOnce();
  expect(service.join.mock.results[0].value).toMatchObject({ channel: { id: room.id, guild_id: guild.id } });
  expect(service.watch).not.toHaveBeenCalled();
  useLiveVoice.setState({ call: { channelId: room.id, phase: "connected", canSpeak: true, canHear: true, requiresPTT: false } });
  expect(service.watch).not.toHaveBeenCalled();
  emit("VOICE_STATE_UPDATE", { ...stream, user_id: "1", session_id: "local", self_stream: false });
  await opening;
  expect(service.watch).toHaveBeenCalledExactlyOnceWith(room.id, stream);
});

test.each(["route", "session", "block", "end", "replaced", "batch restart", "close", "timeout"])("a late voice connection after %s cannot start playback", async (reason) => {
  const controller = new AbortController();
  const opening = open(true, controller.signal);
  if (reason === "route") navigate("/channels/@me");
  if (reason === "session") emit("READY", ready);
  if (reason === "block") emit("RELATIONSHIP_ADD", { id: peer.id, user: peer, type: 2 });
  if (reason === "end") emit("VOICE_STATE_UPDATE", { ...stream, self_stream: false });
  if (reason === "replaced") emit("VOICE_STATE_UPDATE", { ...stream, session_id: "replacement" });
  if (reason === "batch restart") dispatch({ t: "VOICE_STATE_UPDATE_BATCH", s: 1, d: { voice_states: [{ ...stream, self_stream: false }, stream] } });
  if (reason === "close") controller.abort();
  if (reason === "timeout") await vi.advanceTimersByTimeAsync(10_000);
  connect();
  await opening;
  expect(service.watch).not.toHaveBeenCalled();
});

test("unjoined profile data and an acceptance response cannot supply a callable room", async () => {
  emit("READY", { ...ready, guilds: [] });
  const opening = open(false);
  expect(getPath()).toBe("/channels/@me");
  emit("GUILD_CREATE", { ...guild, joined_at: null });
  expect(service.join).not.toHaveBeenCalled();
  const rejected = expect(opening).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(10_000);
  await rejected;
  expect(getPath()).toBe("/channels/@me");
});

test("guest acceptance waits for its real voice-only guild and never grants another room", async () => {
  emit("READY", { ...ready, guilds: [] });
  const guestInvite = { ...invite, flags: 1 };
  const guestTarget = { ...target, guest: true };
  const opening = openVoiceInvite(guestInvite, guestTarget, "1", new AbortController().signal, false);
  expect(getPath()).toBe("/channels/@me");
  emit("GUILD_CREATE", { ...guild, joined_at: null, members: [{ user_id: "1", roles: [], flags: 16 }], voice_states: [] });
  await opening;
  expect(getPath()).toBe("/channels/10/11");
  expect(voiceInviteChannel({ ...guestTarget, channelId: "12" })).toBeUndefined();
  expect(service.join).not.toHaveBeenCalled();
  expect(service.watch).not.toHaveBeenCalled();
});

test("a deferred call switch cannot join after the consented source changes", async () => {
  const opening = open();
  const request = service.join.mock.calls[0][0] as () => unknown;
  emit("READY", ready);
  expect(request()).toBeUndefined();
  await opening;
  expect(service.watch).not.toHaveBeenCalled();
});
