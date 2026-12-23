import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { Permissions as P } from "@/utils/permissions";
import { emit, getVoiceState } from "../index";
import { changeMemberVoice, getVoiceMember, voiceDestinations } from "./voiceMember";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, proxied: (s: string) => s }));

const joined_at = "2026-03-05T00:00:00Z";
const flags = P.MUTE_MEMBERS | P.DEAFEN_MEMBERS | P.MOVE_MEMBERS;
const stage = { guild_id: "10", channel_id: "13", id: "30" };
const voice = { guild_id: "10", channel_id: "11", user_id: "2", session_id: "peer", mute: false, deaf: true };
const me = { user_id: "1", joined_at, roles: ["20"] };
const peer = { user_id: "2", joined_at, roles: [] };
const guild = {
  id: "10", owner_id: "2", joined_at, max_video_channel_users: 1, max_stage_video_channel_users: 1,
  roles: [{ id: "10", permissions: String(P.VIEW_CHANNEL | P.CONNECT) }, { id: "20", permissions: String(flags) }],
  members: [me, peer], voice_states: [voice], stage_instances: [stage],
  channels: [
    { id: "11", type: ChannelType.GUILD_VOICE },
    { id: "12", type: ChannelType.GUILD_VOICE },
    { id: "13", type: ChannelType.GUILD_STAGE_VOICE },
    { id: "14", type: ChannelType.GUILD_TEXT },
    { id: "15", type: ChannelType.GUILD_STAGE_VOICE },
    { id: "16", type: ChannelType.GUILD_VOICE, nsfw: true },
  ],
};

function target() {
  const member = getVoiceMember("10", "2");
  assert.isDefined(member);
  return member;
}

function deny(channel: string, bits: bigint) {
  emit("CHANNEL_UPDATE", { id: channel, permission_overwrites: [{ id: "1", type: 1, deny: String(bits), allow: "0" }] });
}

beforeEach(() => {
  request.mockResolvedValue({ status: 200 });
  emit("READY", { user: { id: "1" }, session_id: "desktop", guilds: [guild] });
});
afterEach(() => {
  emit("LOGOUT", null);
  request.mockReset();
});

test("server toggles use the current voice flags, independently of hierarchy and local mute", async () => {
  const member = target();
  await changeMemberVoice(member, "mute");
  await changeMemberVoice(member, "deaf");
  await changeMemberVoice(member, "disconnect");
  expect(request.mock.calls).toEqual([
    ["PATCH", "/guilds/10/members/2", null, { mute: true }],
    ["PATCH", "/guilds/10/members/2", null, { deaf: false }],
    ["PATCH", "/guilds/10/members/2", null, { channel_id: null }],
  ]);
  expect(getVoiceState("10", "2")).toMatchObject(voice);
  emit("VOICE_STATE_UPDATE", { ...voice, mute: true });
  await expect(changeMemberVoice(member, "mute")).rejects.toThrow(/permission/i);
  await changeMemberVoice(target(), "mute");
  expect(request).toHaveBeenLastCalledWith("PATCH", "/guilds/10/members/2", null, { mute: false });
});

test("open menus lose individual actions on channel overrides, role edits and role loss", async () => {
  const member = target();
  deny("11", P.MUTE_MEMBERS);
  expect(target()).toMatchObject({ mute: false, deaf: true, move: true });
  await expect(changeMemberVoice(member, "mute")).rejects.toThrow();
  emit("GUILD_ROLE_UPDATE", { guild_id: "10", role: { id: "20", permissions: String(P.MOVE_MEMBERS) } });
  expect(target()).toMatchObject({ mute: false, deaf: false, move: true });
  await expect(changeMemberVoice(member, "deaf")).rejects.toThrow();
  emit("GUILD_MEMBER_UPDATE", { guild_id: "10", ...me, roles: [] });
  expect(voiceDestinations(target())).toEqual([]);
  await expect(changeMemberVoice(member, "disconnect")).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

test("missing members, guests, hidden rooms and stale connections cannot be moderated", async () => {
  const member = target();
  const blocked = async () => {
    expect(getVoiceMember("10", "2")).toBeUndefined();
    await expect(changeMemberVoice(member, "disconnect")).rejects.toThrow();
  };
  emit("CONNECTION_CLOSED", null);
  await blocked();
  emit("RESUMED", {});
  expect(target().move).toBe(true);
  deny("11", P.VIEW_CHANNEL);
  await blocked();
  deny("11", 0n);
  emit("GUILD_MEMBER_UPDATE", { ...peer, guild_id: "10", flags: 16 });
  await blocked();
  emit("GUILD_MEMBER_REMOVE", { guild_id: "10", user: { id: "2" } });
  await blocked();
  emit("GUILD_MEMBER_ADD", { ...peer, guild_id: "10", flags: 0 });
  emit("VOICE_STATE_UPDATE", { ...voice, session_id: "replacement" });
  await expect(changeMemberVoice(member, "disconnect")).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

test("moves recheck the destination and accept Connect on either side", async () => {
  const member = target();
  const rooms = () => voiceDestinations(member);
  expect(rooms().map((room) => room.channel.id)).toEqual(["12", "13", "15"]);
  const [room, townHall] = rooms();
  deny("12", P.MOVE_MEMBERS);
  await expect(changeMemberVoice(member, room)).rejects.toThrow();
  deny("12", P.VIEW_CHANNEL);
  await expect(changeMemberVoice(member, room)).rejects.toThrow();
  emit("STAGE_INSTANCE_CREATE", { ...stage, id: "31" });
  await expect(changeMemberVoice(member, townHall)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  deny("12", P.CONNECT);
  await changeMemberVoice(member, room);
  expect(request).toHaveBeenCalledExactlyOnceWith("PATCH", "/guilds/10/members/2", null, { channel_id: "12" });
  emit("CHANNEL_DELETE", { id: "12" });
  await expect(changeMemberVoice(member, room)).rejects.toThrow();
});

test("a Stage listener can be moved but not server muted or deafened", async () => {
  emit("VOICE_STATE_UPDATE", { ...voice, channel_id: "13", suppress: true });
  const listener = target();
  expect(listener).toMatchObject({ mute: false, deaf: false, move: true });
  await expect(changeMemberVoice(listener, "mute")).rejects.toThrow();
  await expect(changeMemberVoice(listener, "deaf")).rejects.toThrow();
  emit("STAGE_INSTANCE_DELETE", stage);
  await expect(changeMemberVoice(listener, "disconnect")).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

test("self moves require Connect and never issue a member PATCH", async () => {
  emit("VOICE_STATE_UPDATE", { ...voice, user_id: "1", session_id: "desktop" });
  const self = getVoiceMember("10", "1");
  assert.isDefined(self);
  const [room] = voiceDestinations(self);
  deny("12", P.CONNECT);
  expect(voiceDestinations(self).map((r) => r.channel.id)).toEqual(["13", "15"]);
  await expect(changeMemberVoice(self, room)).rejects.toThrow();
  await expect(changeMemberVoice(self, "disconnect")).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

test("a moderator gets one extra video slot in voice but none in a streaming Stage", async () => {
  const member = target();
  const [room, townHall] = voiceDestinations(member);
  emit("VOICE_STATE_UPDATE", { ...voice, user_id: "3", channel_id: "13", self_stream: true });
  emit("VOICE_STATE_UPDATE", { ...voice, user_id: "4", channel_id: "12", self_video: true });
  expect(voiceDestinations(member).map((r) => r.channel.id)).toEqual(["12", "15"]);
  emit("VOICE_STATE_UPDATE", { ...voice, user_id: "5", channel_id: "12" });
  expect(voiceDestinations(member).map((r) => r.channel.id)).toEqual(["15"]);
  await expect(changeMemberVoice(member, room)).rejects.toThrow();
  await expect(changeMemberVoice(member, townHall)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});
