import { afterEach, assert, expect, test, vi } from "vitest";
import { Permissions } from "@/utils/permissions";

afterEach(() => { vi.unstubAllGlobals(); });

async function open(mode = "moderator") {
  vi.resetModules();
  vi.stubGlobal("location", new URL(`http://localhost/?mock&voice=${mode}`));
  const { request } = await import("./index");
  const { voiceCall } = await import("./voice");
  const { G } = await import("./fixtures/guilds");
  const { ME, U } = await import("./fixtures/users");
  const { mockState } = await import("./state");
  const { on } = await import("./emitter");
  const { lounge } = G;
  const events: unknown[] = [];
  on("discord:dispatch", (event) => events.push(event));
  const state = (id: string) => lounge.voiceStates.find((v) => v.user_id === id);
  const patch = (id: string, body: object) => request("PATCH", `/guilds/${lounge.id}/members/${id}`, null, body).status;
  return { lounge, G, ME, U, events, state, patch, voiceCall, channels: mockState().channels };
}

test("server flags update voice independently of local controls and preserve prior snapshots", async () => {
  const { lounge, U, ME, state, patch, events, voiceCall } = await open();
  const id = U.lena.id;
  const previous = lounge.voiceStates;
  expect(patch(id, { mute: true })).toBe(200);
  expect(patch(id, { deaf: true })).toBe(200);
  expect(patch(id, { mute: false })).toBe(200);
  expect(previous.find((v) => v.user_id === id)).toMatchObject({ mute: false, deaf: false });
  expect(state(id)).toMatchObject({ mute: false, deaf: true, self_mute: true, self_deaf: false });
  expect(events.at(-1)).toMatchObject({ t: "VOICE_STATE_UPDATE", d: state(id) });

  const session = voiceCall("JoinVoice", [ME.id, lounge.ch.vc_general, "join", "0", false, false]);
  expect(patch(ME.id, { mute: true })).toBe(200);
  expect(patch(ME.id, { deaf: true })).toBe(200);
  expect(voiceCall("ExchangeVoice", [session, false, false, "off", []])).toMatchObject({ canSpeak: false, canHear: false });
  expect(patch(ME.id, { channel_id: lounge.ch.vc_gaming })).toBe(403);
  expect(patch(ME.id, { channel_id: null })).toBe(403);
  voiceCall("LeaveVoice", [session]);
});

test("unprivileged member patches cannot moderate voice or combine a voice change with a profile edit", async () => {
  const { patch, U, events, lounge } = await open("sounds");
  for (const body of [{ mute: true }, { deaf: false }, { channel_id: null }, { channel_id: lounge.ch.vc_gaming }]) {
    expect(patch(U.kai.id, body)).toBe(403);
  }
  for (const body of [{ mute: true, nick: "changed" }, { mute: true, deaf: true }, { channel_id: null, deaf: true }]) {
    expect(patch(U.kai.id, body)).toBe(400);
  }
  expect(events).toEqual([]);
  expect(patch("@me", { nick: "New name" })).toBe(200);
  expect(events.at(-1)).toMatchObject({ t: "GUILD_MEMBER_UPDATE", d: { nick: "New name" } });
});

test("moderation requires a visible source, the specific permission and a connected guild member", async () => {
  const { patch, lounge, U, ME, channels } = await open();
  const source = channels.get(lounge.ch.vc_general);
  assert.isDefined(source);
  expect(patch(U.otto.id, { mute: true })).toBe(404);
  for (const body of [{ mute: 1 }, { deaf: null }, { channel_id: false }]) expect(patch(U.kai.id, body)).toBe(400);
  source.permission_overwrites = [{ id: ME.id, type: 1, allow: "0", deny: String(Permissions.MUTE_MEMBERS | Permissions.MOVE_MEMBERS) }];
  expect(patch(U.kai.id, { mute: true })).toBe(403);
  expect(patch(U.kai.id, { channel_id: null })).toBe(403);
  expect(patch(U.kai.id, { deaf: true })).toBe(200);
  source.permission_overwrites[0].deny = String(Permissions.VIEW_CHANNEL);
  expect(patch(U.kai.id, { deaf: false })).toBe(403);
  lounge.members = lounge.members.filter((m) => m.user_id !== U.kai.id);
  expect(patch(U.kai.id, { mute: true })).toBe(404);
});

test("moving through a live Stage resets audience state and disconnect removes the participant", async () => {
  const { lounge, U, state, patch, events } = await open();
  const id = U.juno.id;
  expect(patch(id, { channel_id: lounge.ch.stage })).toBe(200);
  expect(state(id)).toMatchObject({ channel_id: lounge.ch.stage, suppress: true, self_video: false });
  expect(patch(id, { mute: true })).toBe(403);
  expect(patch(id, { deaf: true })).toBe(403);
  expect(patch(U.cleo.id, { channel_id: lounge.ch.vc_general })).toBe(200);
  expect(state(U.cleo.id)).toMatchObject({ suppress: false, request_to_speak_timestamp: null });
  expect(patch(id, { channel_id: null })).toBe(200);
  expect(state(id)).toBeUndefined();
  expect(events.at(-1)).toMatchObject({ t: "VOICE_STATE_UPDATE", d: { channel_id: null, user_id: id } });
  expect(patch(id, { channel_id: lounge.ch.vc_general })).toBe(404);
});

test("moves require a different available room, destination permissions and CONNECT for either participant", async () => {
  const { G, lounge, U, ME, patch, channels, state } = await open();
  const move = (channel_id: string) => patch(U.kai.id, { channel_id });
  lounge.stages.clear();
  expect(move(lounge.ch.vc_general)).toBe(400);
  for (const id of [lounge.ch.general, lounge.ch.stage, G.speedrun.ch["vc_race 1"]]) expect(move(id)).toBe(404);
  const room = channels.get(lounge.ch.vc_gaming);
  assert.isDefined(room);
  for (const permission of [Permissions.VIEW_CHANNEL, Permissions.MOVE_MEMBERS]) {
    room.permission_overwrites = [{ id: ME.id, type: 1, allow: "0", deny: String(permission) }];
    expect(move(room.id)).toBe(403);
  }
  room.permission_overwrites = [ME, U.kai].map(({ id }) => ({ id, type: 1 as const, allow: "0", deny: String(Permissions.CONNECT) }));
  expect(move(room.id)).toBe(403);
  room.permission_overwrites.pop();
  room.user_limit = 1;
  expect(move(room.id)).toBe(400);
  expect(state(U.kai.id)?.channel_id).toBe(lounge.ch.vc_general);
  room.user_limit = 2;
  expect(move(room.id)).toBe(200);
  expect(state(U.kai.id)?.channel_id).toBe(room.id);
});
