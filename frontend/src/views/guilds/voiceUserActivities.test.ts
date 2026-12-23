import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, RelationshipType, type Activity, type VoiceState } from "@/discord/types";
import { getChannel } from "@/stores/channel";
import type { ChannelRoom } from "@/stores/channelRooms";
import { emit } from "@/stores/dispatcher";
import { getVoiceState } from "@/stores/voiceState";
import { Permissions } from "@/utils/permissions";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { currentVoiceUser, firstDesktopGame, participantRoom, visibleVoiceGame, voiceActivities, voiceHover, voicePresence } from "./voiceUserActivities";

vi.mock("@/platform/native", () => ({ DiscordService: { request: vi.fn() }, NativeEvents: { onConnection: () => vi.fn() }, proxied: (s: string) => s }));
vi.mock("@/views/audio/liveVoice", () => ({}));
vi.mock("@/views/audio/watchStream", () => ({}));

const me = { id: "1", username: "local", nsfw_allowed: false };
const user = { id: "2", username: "player", discriminator: "0", avatar: null, global_name: null };
const state: VoiceState = { user_id: user.id, guild_id: "10", channel_id: "11", session_id: "peer", deaf: false, mute: false,
  self_deaf: false, self_mute: false, self_video: false, suppress: false, request_to_speak_timestamp: null };
const joined = "2026-01-01T00:00:00.000Z";
const guild = { id: "10", name: "Guild", owner_id: "3", joined_at: joined, features: [],
  channels: [{ id: "11", name: "Room", type: ChannelType.GUILD_VOICE }],
  roles: [{ id: "10", permissions: String(Permissions.VIEW_CHANNEL | Permissions.CONNECT) }],
  members: [me, user].map(({ id }) => ({ user_id: id, roles: [], joined_at: joined, flags: 0, pending: false })), voice_states: [state] };
const game = { type: 0, application_id: "42", name: "Moonvale", session_id: "game" };
const song = { type: 2, name: "Spotify", details: "Weightless" };
const video = { type: 3, name: "Cinema", timestamps: { start: 5, end: 100 } };

beforeEach(() => {
  emit("READY", { user: me, users: [user], session_id: "local", auth_session_id_hash: "account", guilds: [guild] });
});
afterEach(() => { useStreamerMode.setState({ enabled: false }); emit("LOGOUT", null); });

function participant() {
  const channel = getChannel("11"), voice = getVoiceState("10", user.id);
  if (!channel || !voice) throw new Error("Missing voice roster");
  return { channel, user, state: voice, rooms: [] };
}

test("hover spans the portal gap, closes on profile open, and never opens a stale session", () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("document", { hidden: false });
  const row = participant();
  const shown = vi.fn();
  const hover = voiceHover(shown);
  try {
    hover.enter(row);
    vi.advanceTimersByTime(149);
    expect(shown).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(shown).toHaveBeenLastCalledWith(row);
    hover.leave();
    vi.advanceTimersByTime(174);
    hover.enter(row);
    vi.advanceTimersByTime(200);
    expect(shown).toHaveBeenCalledTimes(1);
    hover.leave();
    vi.advanceTimersByTime(175);
    expect(shown).toHaveBeenLastCalledWith();
    hover.enter(row);
    vi.advanceTimersByTime(150);
    hover.setProfile(true);
    hover.enter(row);
    vi.advanceTimersByTime(250);
    expect(shown).toHaveBeenCalledTimes(4);
    expect(shown).toHaveBeenLastCalledWith();
    hover.setProfile(false);
    hover.enter(row);
    emit("VOICE_STATE_UPDATE", { ...state, session_id: "new" });
    vi.advanceTimersByTime(150);
    expect(shown).toHaveBeenCalledTimes(4);
  } finally {
    hover.close();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

test("streamed game absorbs matching names and IDs, leaving live music and video in gateway order", () => {
  const activities: Activity[] = [{ type: 4, name: "status" }, { ...game, flags: 256 }, { ...game, type: 1 }, game,
    { ...game, name: "Alias" }, { type: 0, name: game.name }, song, { ...song, details: "Duplicate" }, video, { ...game, type: 5 }];
  const result = voiceActivities(activities, true, 90);
  expect(result.game).toBe(game);
  expect([...result.cards.values()]).toEqual([song, video]);
  expect(result.expires).toBe(100);
  expect([...voiceActivities(activities, true, 100).cards.values()]).toEqual([song]);
  expect([...voiceActivities([game, { ...game, name: "Alias" }, song], false, 90).cards.values()]).toEqual([game, song]);
});

test("the game indicator requires the first desktop game to have a session", () => {
  const others = [song, { ...game, flags: 256 }, { ...game, platform: "ps5" }, { ...game, timestamps: { end: 99 } }];
  expect(firstDesktopGame([...others, game], 100)).toBe(game);
  expect(firstDesktopGame([{ ...game, session_id: undefined }, game], 100)).toBeUndefined();
  expect(firstDesktopGame([{ ...game, application_id: "438122941302046720" }], 100)).toBeUndefined();
  expect(visibleVoiceGame({ ...game, embedded_surfaces: [0], id: "42" })).toBe(false);
  expect(visibleVoiceGame({ ...game, id: "42", content_classification: { developer_age_restricted: true } })).toBe(false);
});

test("a voice room must contain the participant in the exact guild, channel and application", () => {
  const row = participant();
  const room: ChannelRoom = { app: { id: "42", name: "Moonvale" }, instance: {
    application_id: "42", launch_id: "launch", composite_instance_id: "instance", location: { id: "room", kind: "gc", channel_id: "11", guild_id: "10" },
    participants: [{ user_id: user.id, session_id: "embedded" }], content_classification: { loaded: true },
  } };
  expect(participantRoom(row, room)).toBe(true);
  for (const patch of [{ participants: [{ user_id: "3", session_id: "peer" }] }, { application_id: "43" },
    { location: { ...room.instance.location, channel_id: "12" } }, { location: { ...room.instance.location, guild_id: "20" } }]) {
    expect(participantRoom(row, { ...room, instance: { ...room.instance, ...patch } })).toBe(false);
  }
});

test("guild indicators cannot borrow a different guild's visible activity", () => {
  emit("PRESENCE_UPDATE", { user, guild_id: "10", status: "online", activities: [game] });
  emit("PRESENCE_UPDATE", { user, guild_id: "20", status: "online", activities: [song] });
  expect(voicePresence(user.id)).toEqual([song]);
  expect(voicePresence(user.id, "10")).toEqual([game]);
  expect(voicePresence(user.id, "30")).toBeUndefined();
  emit("PRESENCE_UPDATE", { user, guild_id: "10", status: "invisible", activities: [game] });
  expect(voicePresence(user.id, "10")).toBeUndefined();
  expect(voicePresence(user.id)).toBeUndefined();
});

test.each(["move", "session", "block", "ignore", "streamer", "disconnect", "delete", "login", "age gate", "lost CONNECT"])(
  "a %s revokes the original preview but a mute change does not", reason => {
    const row = participant();
    expect(currentVoiceUser(row)).toBe(true);
    emit("VOICE_STATE_UPDATE", { ...state, self_mute: true });
    expect(currentVoiceUser(row)).toBe(true);
    if (reason === "move") emit("VOICE_STATE_UPDATE", { ...state, channel_id: "12" });
    if (reason === "session") emit("VOICE_STATE_UPDATE", { ...state, session_id: "next" });
    if (reason === "block") emit("RELATIONSHIP_ADD", { id: user.id, type: RelationshipType.BLOCKED });
    if (reason === "ignore") emit("RELATIONSHIP_ADD", { id: user.id, type: RelationshipType.FRIEND, user_ignored: true });
    if (reason === "streamer") useStreamerMode.setState({ enabled: true });
    if (reason === "disconnect") emit("CONNECTION_CLOSED", null);
    if (reason === "delete") emit("CHANNEL_DELETE", row.channel);
    if (reason === "age gate") emit("CHANNEL_UPDATE", { id: row.channel.id, nsfw: true });
    if (reason === "lost CONNECT") emit("CHANNEL_UPDATE", { id: row.channel.id, permission_overwrites: [
      { id: guild.id, type: 0, deny: String(Permissions.CONNECT), allow: "0" },
    ] });
    if (reason === "login") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "next" });
    expect(currentVoiceUser(row)).toBe(false);
  });
