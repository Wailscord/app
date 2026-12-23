import { afterEach, assert, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { Permissions } from "@/utils/permissions";
import type { VideoInput } from "../types";

afterEach(() => { vi.unstubAllGlobals(); });

async function open(query = "") {
  vi.resetModules();
  vi.stubGlobal("location", new URL(`http://localhost/?mock&${query}`));
  const { voiceCall } = await import("./voice");
  const { mockState } = await import("./state");
  const { G: { lounge } } = await import("./fixtures/guilds");
  const { DMS } = await import("./fixtures/dms");
  const { ME, U } = await import("./fixtures/users");
  const { privateCalls } = await import("./snapshot");
  const { SESSION_ID } = await import("./session");
  const { dispatch, on } = await import("./emitter");
  const events: unknown[] = [];
  on("discord:dispatch", (event) => events.push(event));
  const s = mockState();
  const calls = () => privateCalls(s);
  const message = (id: string) => calls().cached_calls.find((c) => c.channel_id === id)?.message_id ?? undefined;
  const self = () => calls().cached_call_voice_states.find((v) => v.user_id === ME.id);
  const join = (id: string, intent: string, msg = "0", account = ME.id) => voiceCall("JoinVoice", [account, id, intent, msg, false, false]);
  const exchange = (id: unknown, mute = false, deaf = false, video?: VideoInput) =>
    voiceCall("ExchangeVoice", [id, mute, deaf, "off", [], video]);
  const share = (id: unknown, share: number) => voiceCall("ExchangeScreen", [id, { share, paused: false, profile }]);
  const leave = (id: unknown) => voiceCall("LeaveVoice", [id]);
  const sound = (id: unknown, sound_id = "1", source_guild_id?: string) => voiceCall("SendVoiceSound", [id, { sound_id, source_guild_id }]);
  return { s, lounge, DMS, ME, U, SESSION_ID, events, dispatch, calls, message, self, join, exchange, share, leave, sound, voiceCall };
}

const profile = { resolution: 720, fps: 30, width: 1280, height: 720 };

test.each(["full", "stage-full"])("a %s room rejects a join without disturbing the current participants", async (mode) => {
  const { lounge, events, join } = await open(`voice=${mode}`);
  const stage = mode === "stage-full" ? lounge.stages.get(lounge.ch.stage) : undefined;
  const before = structuredClone(lounge.voiceStates);
  expect(() => join(stage?.channel_id ?? lounge.ch.vc_general, stage ? "stage" : "join", stage?.id)).toThrow(/full/);
  expect(lounge.voiceStates).toEqual(before);
  expect(events).toEqual([]);
});

test("game post voice inherits the forum grants, fills the last seat and ends when No Mic is applied", async () => {
  const { s, lounge, ME, join, exchange } = await open();
  const parent = s.channels.get(lounge.ch.help);
  assert.isDefined(parent);
  const tag = { id: "601", name: "No Mic", moderated: false, emoji_id: null, emoji_name: null };
  parent.available_tags = [tag];
  const thread: Channel = {
    id: "602", guild_id: lounge.id, type: ChannelType.PUBLIC_THREAD, parent_id: parent.id, user_limit: 1,
    thread_metadata: { archived: false, locked: true, auto_archive_duration: 60, archive_timestamp: "2026-03-05T00:00:00Z" },
  };
  s.channels.set(thread.id, thread);
  s.guildOf.set(thread.id, lounge);
  expect(() => join(thread.id, "join")).toThrow(/unavailable/);
  parent.flags = 1 << 22;
  const deny = (bits: bigint) => {
    parent.permission_overwrites = [{ id: ME.id, type: 1, allow: "0", deny: String(bits) }];
  };
  deny(Permissions.CONNECT);
  expect(() => join(thread.id, "join")).toThrow(/unavailable/);
  deny(Permissions.SPEAK | Permissions.SEND_MESSAGES_IN_THREADS);
  const id = join(thread.id, "join");
  expect(exchange(id)).toMatchObject({ phase: "connected", canSpeak: false });
  thread.applied_tags = [tag.id];
  expect(() => exchange(id)).toThrow(/failed/);
  expect(lounge.voiceStates.some((v) => v.user_id === ME.id)).toBe(false);
  expect(() => join(thread.id, "join")).toThrow(/unavailable/);
  thread.applied_tags = [];
  assert.isDefined(thread.thread_metadata);
  thread.thread_metadata.archived = true;
  thread.thread_metadata.locked = false;
  for (const bit of [Permissions.SEND_MESSAGES_IN_THREADS, Permissions.SEND_MESSAGES]) {
    deny(bit);
    expect(() => join(thread.id, "join")).toThrow(/unavailable/);
  }
  deny(0n);
  const archived = join(thread.id, "join");
  expect(exchange(archived)).toMatchObject({ phase: "connected", canSpeak: true });
  thread.thread_metadata.locked = true;
  expect(() => exchange(archived)).toThrow(/failed/);
});

test("the Clips warning follows consent and disappears with the participant", async () => {
  const { s, lounge, U, join, exchange } = await open("voice=clips");
  const id = join(lounge.ch.vc_general, "join");
  expect(exchange(id)).toMatchObject({ clipsEnabled: true, clipsMayRecord: true });
  s.settings.clips = { allowVoiceRecording: false };
  expect(exchange(id)).toMatchObject({ clipsEnabled: true, clipsMayRecord: false });
  lounge.voiceStates = lounge.voiceStates.filter((v) => v.user_id !== U.kai.id);
  expect(exchange(id)).toMatchObject({ clipsEnabled: false, clipsMayRecord: false });
});

test("manual Clips needs an active stream and explicit capture, independent of voice consent", async () => {
  const { s, lounge, ME, join, share, SESSION_ID, voiceCall } = await open("voice=clips&stage=connected");
  const { mockTransport } = await import("./index");
  const { hubGames } = await import("./fixtures/guildSpace");
  const call = (method: string, ...args: unknown[]) => mockTransport.call("DiscordService", method, [ME.id, SESSION_ID, ...args]);
  s.settings.clips = { allowVoiceRecording: false };
  const id = join(lounge.ch.vc_general, "join");
  const record = () => call("SetClipCapture", id, 1, true);
  await expect(record()).rejects.toThrow();
  expect(share(id, 1)).toMatchObject({ phase: "connected" });
  const payload = { data: "AAAAIGZ0eXA=", durationMs: 200, applicationId: hubGames[0].id, applicationName: hubGames[0].name };
  const save = () => call("SaveLocalClip", id, 1, payload);
  await expect(save()).rejects.toThrow();
  await record();
  const clip = await save();
  assert(clip && typeof clip === "object" && "id" in clip);
  expect(await call("LocalClips")).toEqual([expect.objectContaining({ durationMs: 200, applicationId: hubGames[0].id })]);
  expect(clip).not.toHaveProperty("data");
  const key = clip.id;
  await expect(mockTransport.call("DiscordService", "ReadLocalClip", [ME.id, "expired", key, 0])).rejects.toThrow();
  voiceCall("ExchangeScreen", [id, { share: 1, paused: true }]);
  await expect(save()).rejects.toThrow();
  share(id, 1);
  await expect(save()).rejects.toThrow();
  await expect(call("ReadClipSource", key, 0)).resolves.toMatchObject({ data: payload.data, durationMs: 200, edits: "" });
  const edits = JSON.stringify({ startMs: 0, endMs: 150 });
  const change = { revision: 0, data: "AAAAIGZ0eXB4", durationMs: 150, title: "Trimmed", edits };
  await expect(call("EditLocalClip", key, change)).resolves.toMatchObject({ id: key, durationMs: 150, revision: 1, title: "Trimmed" });
  await expect(call("ReadLocalClip", key, 1)).resolves.toBe(change.data);
  await expect(call("ReadClipSource", key, 1)).resolves.toMatchObject({ data: payload.data, edits });
  await expect(call("UploadBoardClip", key, 0)).rejects.toThrow();
  await expect(call("DeleteLocalClip", key, 0)).rejects.toThrow();
  await expect(call("EditLocalClip", key, change)).rejects.toThrow();
  await expect(call("EditLocalClip", key, { revision: 1, title: "", reset: true })).resolves.toMatchObject({ revision: 2, durationMs: 200 });
  await expect(call("ReadLocalClip", key, 2)).resolves.toBe(payload.data);
  await call("DeleteLocalClip", key, 2);
  await expect(call("ReadLocalClip", key, 2)).rejects.toThrow();
  await expect(call("UploadBoardClip", key, 2)).rejects.toThrow();
});

test("voice priority follows channel overrides and cannot outlive speaking permission", async () => {
  const { s, lounge, ME, join, exchange } = await open("voice=priority");
  const channel = s.channels.get(lounge.ch.vc_general);
  assert.isDefined(channel);
  const id = join(channel.id, "join");
  expect(exchange(id)).toMatchObject({ canSpeak: true, canPriority: true });
  channel.permission_overwrites = [{ id: ME.id, type: 1, allow: "0", deny: String(Permissions.PRIORITY_SPEAKER) }];
  expect(exchange(id)).toMatchObject({ canSpeak: true, canPriority: false });
  channel.permission_overwrites = [{ id: ME.id, type: 1, allow: String(Permissions.PRIORITY_SPEAKER), deny: String(Permissions.SPEAK) }];
  expect(exchange(id)).toMatchObject({ canSpeak: false, canPriority: false });
});

test("guild voice reports server restrictions independently from local mute and deafen", async () => {
  const { s, lounge, ME, SESSION_ID, join, exchange, leave, events } = await open();
  const channel = s.channels.get(lounge.ch.vc_general);
  assert.isDefined(channel);
  const deny = (permission: bigint) => {
    channel.permission_overwrites = [{ id: lounge.id, type: 0, allow: "0", deny: String(permission) }];
  };
  for (const id of [lounge.ch.general, lounge.ch.stage, "0"]) expect(() => join(id, "join")).toThrow();
  for (const bit of [Permissions.CONNECT, Permissions.VIEW_CHANNEL]) {
    deny(bit);
    expect(() => join(channel.id, "join")).toThrow();
  }
  deny(Permissions.SPEAK);
  const id = join(channel.id, "join");
  const self = lounge.voiceStates.find((v) => v.user_id === ME.id);
  assert.isDefined(self);
  expect(self).toMatchObject({ channel_id: channel.id, session_id: SESSION_ID });
  expect(exchange(id)).toMatchObject({ phase: "connected", canSpeak: false, canHear: true });
  deny(Permissions.USE_VAD);
  expect(exchange(id)).toMatchObject({ canSpeak: true, requiresPTT: true });
  expect(self.self_mute).toBe(false);
  deny(0n);
  expect(exchange(id, false, true)).toMatchObject({ phase: "connected", canSpeak: true, canHear: true, requiresPTT: false });
  expect(self).toMatchObject({ self_deaf: true, self_mute: true });
  events.length = 0;
  exchange(id, true, true);
  expect(events).toEqual([]);
  self.deaf = true;
  expect(exchange(id)).toMatchObject({ canSpeak: false, canHear: false });
  expect(events).toMatchObject([{ t: "VOICE_STATE_UPDATE", d: { self_mute: false, self_deaf: false, deaf: true } }]);
  deny(Permissions.CONNECT);
  expect(() => exchange(id)).toThrow();
  leave(id);
  expect(lounge.voiceStates.some((v) => v.user_id === ME.id)).toBe(false);
});

test("late exchanges and stops cannot reopen a retired watch or replace the current one", async () => {
  const { lounge, U, join, leave } = await open();
  const { mockTransport } = await import("./index");
  const owner = lounge.voiceStates.find((v) => v.user_id === U.kai.id);
  assert.isDefined(owner);
  const id = join(lounge.ch.vc_general, "join");
  const poll = (watch: number, sessionId = owner.session_id, ownerId = owner.user_id) =>
    mockTransport.call("DiscordService", "ExchangeStream", [id, { watch, ownerId, sessionId, audio: false }]);
  const stop = (watch: number) => mockTransport.call("DiscordService", "StopWatching", [id, watch]);
  const ended = { phase: "ended" };
  await stop(1);
  expect(await poll(1)).toEqual(ended);
  expect(await poll(2, "stale")).toEqual(ended);
  expect(await poll(3)).toMatchObject({ phase: "connected" });
  await stop(2);
  expect(await poll(2)).toEqual(ended);
  expect(await poll(3, owner.session_id, U.juno.id)).toEqual(ended);
  expect(await poll(3)).toMatchObject({ phase: "connected" });
  owner.self_stream = false;
  expect(await poll(3)).toEqual(ended);
  owner.self_stream = true;
  expect(await poll(3)).toEqual(ended);
  leave(id);
  const next = join(lounge.ch.vc_general, "join");
  await expect(poll(4)).rejects.toThrow(/ended/);
  await stop(5);
  expect(await mockTransport.call("DiscordService", "ExchangeStream", [next, {
    watch: 1, ownerId: owner.user_id, sessionId: owner.session_id, audio: false,
  }])).toMatchObject({ phase: "connected" });
  leave(next);
});

async function multistream() {
  const mock = await open("voice=multistream");
  const { lounge, U, join, voiceCall } = mock;
  const id = join(lounge.ch.vc_general, "join");
  const state = (userId: string) => {
    const owner = lounge.voiceStates.find((v) => v.user_id === userId);
    assert.isDefined(owner);
    return owner;
  };
  const kai = state(U.kai.id), lena = state(U.lena.id), juno = state(U.juno.id);
  const poll = (watch: number, owner: typeof kai, sinkId?: number) => voiceCall("ExchangeStream", [id, {
    watch, ownerId: owner.user_id, sessionId: owner.session_id, audio: false,
    sink: sinkId && { id: sinkId, pixels: 640 * 360 },
  }]);
  const stop = (watch: number) => voiceCall("StopWatching", [id, watch]);
  return { ...mock, id, kai, lena, juno, poll, stop };
}

test("concurrent watches keep separate viewers and video sources through stop and leave", async () => {
  const { id, kai, lena, juno, poll, stop, leave, share, ME, U } = await multistream();
  const codec = await import("@/views/audio/cameraCodec");
  const sources: AbortSignal[] = [];
  const camera = vi.spyOn(codec, "openCamera").mockImplementation(async (signal) => {
    sources.push(signal);
    const frame = { data: "AQ==", timestamp: sources.length, key: true };
    return { stream: {} as MediaStream, drain: () => frame, setQuality: vi.fn(), takeRate: () => ({ offered: 0, encoded: 0 }) };
  });
  try {
    const peers = [U.kai.id, U.lena.id, U.milo.id, U.juno.id, U.rhea.id, U.gus.id];
    const watches = [[3, juno], [1, kai], [2, lena]] as const;
    for (const [watch, owner] of watches) {
      expect(poll(watch, owner, watch + 10)).toMatchObject({
        phase: "connected", viewerIds: [...peers.filter((user) => user !== owner.user_id), ME.id],
      });
    }
    expect(share(id, 1)).toMatchObject({ viewerIds: peers });
    await Promise.all(camera.mock.results.map((result) => result.value));
    for (const [index, [watch, owner]] of watches.entries()) {
      const result = poll(watch, owner, watch + 10);
      expect(result).not.toHaveProperty("viewerIds", expect.any(Array));
      expect(result).toMatchObject({ video: { frames: [{ userId: owner.user_id, sinkId: watch + 10, timestamp: index + 1 }] } });
    }
    stop(1);
    expect(poll(1, kai)).toEqual({ phase: "ended" });
    expect(sources.map((signal) => signal.aborted)).toEqual([false, true, false]);
    expect(poll(3, juno, 13)).toMatchObject({ video: { frames: [{ timestamp: 1 }] } });
    expect(poll(2, lena, 12)).toMatchObject({ video: { frames: [{ timestamp: 3 }] } });
  } finally {
    leave(id);
    camera.mockRestore();
  }
  expect(sources.map((signal) => signal.aborted)).toEqual([true, true, true]);
});

test("early stops and the first-poll window retire IDs without aging out active watches", async () => {
  const { id, kai, lena, juno, poll, stop, leave } = await multistream();
  const ended = { phase: "ended" };
  expect(poll(1, kai)).toMatchObject({ phase: "connected" });
  stop(2);
  stop(67);
  expect(poll(67, lena)).toEqual(ended);
  expect(poll(2, lena)).toEqual(ended);
  expect(poll(3, lena)).toEqual(ended);
  expect(poll(4, lena)).toMatchObject({ phase: "connected" });
  stop(6);
  expect(poll(6, juno)).toEqual(ended);
  expect(poll(69, juno)).toMatchObject({ phase: "connected" });
  expect(poll(1, kai)).toMatchObject({ phase: "connected" });
  expect(poll(4, lena)).toMatchObject({ phase: "connected" });
  stop(1);
  expect(poll(1, kai)).toEqual(ended);
  expect(poll(5, kai)).toEqual(ended);
  expect(poll(69, juno)).toMatchObject({ phase: "connected" });
  leave(id);
});

test("only a newer eligible watch replaces an owner and departure retires it between polls", async () => {
  const { id, kai, lena, poll, stop, lounge, leave, dispatch } = await multistream();
  const ended = { phase: "ended" };
  const stale = { ...kai, session_id: "stale" };
  expect(poll(1, kai)).toMatchObject({ phase: "connected" });
  expect(poll(2, lena)).toMatchObject({ phase: "connected" });
  expect(poll(1, lena)).toEqual(ended);
  expect(poll(1, stale)).toEqual(ended);
  expect(poll(3, stale)).toEqual(ended);
  expect(poll(3, kai)).toEqual(ended);
  expect(poll(1, kai)).toMatchObject({ phase: "connected" });
  expect(poll(5, kai)).toMatchObject({ phase: "connected" });
  expect(poll(4, kai)).toEqual(ended);
  expect(poll(1, kai)).toEqual(ended);
  stop(1);
  expect(poll(5, kai)).toMatchObject({ phase: "connected" });
  kai.channel_id = lounge.ch.vc_gaming;
  dispatch("VOICE_STATE_UPDATE", kai);
  kai.channel_id = lounge.ch.vc_general;
  dispatch("VOICE_STATE_UPDATE", kai);
  expect(poll(5, kai)).toEqual(ended);
  expect(poll(4, kai)).toEqual(ended);
  expect(poll(2, lena)).toMatchObject({ phase: "connected" });
  expect(poll(6, kai)).toMatchObject({ phase: "connected" });
  leave(id);
});

test("late screen exchanges and stops cannot restart a share or interrupt a replacement, camera or watch", async () => {
  const { lounge, U, ME, join, exchange, leave, events, voiceCall } = await open();
  const { mockTransport } = await import("./index");
  const owner = lounge.voiceStates.find((v) => v.user_id === U.kai.id);
  assert.isDefined(owner);
  const id = join(lounge.ch.vc_general, "join");
  const watch = () => voiceCall("ExchangeStream", [id, {
    watch: 1, ownerId: owner.user_id, sessionId: owner.session_id, audio: false,
  }]);
  const poll = (share: number, paused = false) => mockTransport.call("DiscordService", "ExchangeScreen", [id, { share, paused, profile }]);
  const stop = (share: number) => mockTransport.call("DiscordService", "StopSharing", [id, share]);
  const ended = { phase: "ended", quality: 0 };
  expect(exchange(id, true, false, { camera: true })).toMatchObject({ canShare: true });
  expect(watch()).toMatchObject({ phase: "connected" });
  events.length = 0;
  await stop(1);
  expect(await poll(1)).toEqual(ended);
  expect(await poll(2)).toEqual({ phase: "connected", quality: 100 });
  expect(watch()).toMatchObject({ phase: "connected" });
  expect(await poll(2, true)).toEqual({ phase: "connected", quality: 0 });
  expect(await poll(3)).toEqual({ phase: "connected", quality: 100 });
  await stop(2);
  expect(await poll(2)).toEqual(ended);
  expect(await poll(3)).toMatchObject({ phase: "connected" });
  await stop(3);
  expect(await poll(3)).toEqual(ended);
  expect(watch()).toMatchObject({ phase: "connected" });
  expect(events).toMatchObject([true, false].map((self_stream) => ({
    t: "VOICE_STATE_UPDATE", d: { user_id: ME.id, self_stream, self_mute: true, self_video: true },
  })));
  leave(id);
  const next = join(lounge.ch.vc_general, "join");
  await expect(poll(4)).rejects.toThrow(/ended/);
  await stop(5);
  expect(voiceCall("ExchangeScreen", [next, { share: 1, paused: false, profile }])).toMatchObject({ phase: "connected" });
  leave(next);
});

test("losing STREAM retires a screen even between its polls, independently of camera capacity", async () => {
  const { s, lounge, ME, join, exchange, share, leave } = await open();
  const channel = s.channels.get(lounge.ch.vc_general);
  assert.isDefined(channel);
  const id = join(channel.id, "join");
  lounge.properties.max_video_channel_users = 1;
  const self = lounge.voiceStates.find((v) => v.user_id === ME.id);
  expect(exchange(id)).toMatchObject({ canShare: true, video: { available: false } });
  expect(share(id, 1)).toMatchObject({ phase: "connected" });
  channel.permission_overwrites = [{ id: ME.id, type: 1, allow: "0", deny: String(Permissions.STREAM) }];
  expect(exchange(id)).toMatchObject({ phase: "connected", canShare: false });
  expect(self?.self_stream).toBe(false);
  channel.permission_overwrites = [];
  expect(share(id, 1)).toMatchObject({ phase: "ended" });
  expect(share(id, 2)).toMatchObject({ phase: "connected" });
  leave(id);
  expect(self?.self_stream).toBe(false);
  const afk = join(lounge.ch.afk, "join");
  expect(exchange(afk)).toMatchObject({ canShare: false });
  expect(share(afk, 3)).toMatchObject({ phase: "ended" });
  leave(afk);
});

test("boosts allow HD but not Source and a downgrade retires an HD stream", async () => {
  const { lounge, ME, join, exchange, voiceCall, leave } = await open();
  ME.premium_type = 0;
  const id = join(lounge.ch.vc_general, "join");
  const poll = (share: number, resolution: number, fps: number) => voiceCall("ExchangeScreen", [
    id, { share, paused: false, profile: { resolution, fps, width: 1920, height: 1080 } },
  ]);
  expect(poll(1, 0, 15)).toMatchObject({ phase: "ended" });
  expect(poll(2, 1080, 60)).toMatchObject({ phase: "connected" });
  lounge.properties.premium_tier = 1;
  expect(exchange(id)).toMatchObject({ canShare: true });
  lounge.properties.premium_tier = 2;
  expect(poll(2, 1080, 60)).toMatchObject({ phase: "ended" });
  expect(poll(3, 0, 5)).toMatchObject({ phase: "connected" });
  leave(id);
});

test("stream sound needs initial consent and a continuing speaking grant, not an open microphone", async () => {
  const { lounge, ME, join, exchange, leave, voiceCall } = await open();
  const id = join(lounge.ch.vc_general, "join");
  const self = lounge.voiceStates.find((v) => v.user_id === ME.id);
  assert.isDefined(self);
  const poll = (share: number, audio: boolean) => voiceCall("ExchangeScreen", [id, { share, paused: false, audio, profile }]);
  expect(exchange(id, true)).toMatchObject({ canSpeak: true });
  expect(poll(1, false)).toMatchObject({ phase: "connected" });
  expect(poll(1, true)).toMatchObject({ phase: "ended" });
  expect(poll(2, true)).toMatchObject({ phase: "connected" });
  expect(self.self_mute).toBe(true);
  self.mute = true;
  expect(exchange(id, true)).toMatchObject({ canSpeak: false, canShare: true });
  expect(self.self_stream).toBe(false);
  expect(poll(3, true)).toMatchObject({ phase: "ended" });
  expect(poll(4, false)).toMatchObject({ phase: "connected" });
  leave(id);
});

test("a private screen follows the joined call and ends when membership is lost", async () => {
  const { DMS, ME, s, join, exchange, share, self, events } = await open();
  const dm = DMS.nova.id;
  const id = join(dm, "start");
  expect(exchange(id)).toMatchObject({ canShare: true });
  expect(share(id, 1)).toMatchObject({ phase: "connected" });
  expect(self()).toMatchObject({ self_stream: true });
  const call = s.messages.get(dm)?.at(-1)?.call;
  assert.isDefined(call);
  call.participants = [];
  expect(() => share(id, 1)).toThrow(/failed/);
  expect(s.privateVoice).toBeUndefined();
  expect(events.at(-1)).toMatchObject({ t: "VOICE_STATE_UPDATE", d: { user_id: ME.id, channel_id: null, self_stream: false } });
});

test("a private share ends when the owner leaves the group, even if the group call stays active", async () => {
  const { DMS, U, calls, join, message, exchange, leave, voiceCall } = await open("ring=group&voice=private-stream");
  const group = DMS.weekend;
  const id = join(group.id, "accept", message(group.id));
  const owner = calls().cached_call_voice_states.find((v) => v.user_id === U.juno.id);
  assert.isDefined(owner);
  const poll = (watch: number, sessionId = owner.session_id) => voiceCall("ExchangeStream", [id, {
    watch, ownerId: owner.user_id, sessionId, audio: false,
  }]);
  expect(poll(1, "old")).toEqual({ phase: "ended" });
  expect(poll(2)).toMatchObject({ phase: "connected" });
  group.recipient_ids = [U.milo.id];
  expect(poll(2)).toEqual({ phase: "ended" });
  expect(poll(3)).toEqual({ phase: "ended" });
  expect(exchange(id)).toMatchObject({ phase: "connected" });
  leave(id);
});

test("the screen and the watched stream get separate spectator lists on the first update", async () => {
  const { lounge, U, ME, join, leave, voiceCall, share } = await open("voice=spectators");
  const owner = lounge.voiceStates.find((v) => v.user_id === U.kai.id);
  assert.isDefined(owner);
  const id = join(lounge.ch.vc_general, "join");
  const watch = () => voiceCall("ExchangeStream", [id, { watch: 1, ownerId: owner.user_id, sessionId: owner.session_id, audio: false }]);
  const peers = [U.lena.id, U.milo.id, U.juno.id, U.rhea.id, U.gus.id];
  expect(watch()).toMatchObject({ viewerIds: [...peers, ME.id] });
  expect(share(id, 1)).toMatchObject({ viewerIds: [U.kai.id, ...peers] });
  expect(watch()).not.toHaveProperty("viewerIds", expect.any(Array));
  expect(share(id, 1)).not.toHaveProperty("viewerIds", expect.any(Array));
  leave(id);
});

test("only visible, unpaused shares produce pictures, and stopping releases the preview", async () => {
  const { lounge, U, join, leave, voiceCall } = await open("voice=stream");
  const codec = await import("@/views/audio/cameraCodec");
  const { previewCamera } = await import("./camera");
  const owner = lounge.voiceStates.find((v) => v.user_id === U.kai.id);
  assert.isDefined(owner);
  const id = join(lounge.ch.vc_general, "join");
  const frame = { data: "AQ==", timestamp: 90, key: true };
  const camera = vi.spyOn(codec, "openCamera").mockResolvedValue({
    stream: {} as MediaStream, drain: () => frame, setQuality: vi.fn(), takeRate: () => ({ offered: 0, encoded: 0 }),
  });
  const now = vi.spyOn(performance, "now").mockReturnValue(0);
  try {
    const poll = (sinkId?: number) => voiceCall("ExchangeStream", [id, {
      watch: 1, ownerId: owner.user_id, sessionId: owner.session_id, audio: false,
      sink: sinkId && { id: sinkId, pixels: 640 * 360 },
    }]);
    expect(poll()).toMatchObject({ phase: "connected" });
    expect(camera).not.toHaveBeenCalled();
    poll(1);
    expect(camera).toHaveBeenCalledWith(expect.any(AbortSignal), expect.any(Function), previewCamera);
    await camera.mock.results[0].value;
    expect(poll(1)).toMatchObject({ video: { frames: [{ ...frame, userId: owner.user_id, sinkId: 1 }] } });
    poll();
    expect(camera.mock.calls[0][0].aborted).toBe(true);
    poll(2);
    now.mockReturnValue(8000);
    expect(poll(2)).toMatchObject({ paused: true });
    expect(camera.mock.calls[1][0].aborted).toBe(true);
    now.mockReturnValue(11000);
    expect(poll(2)).toMatchObject({ paused: false });
    await camera.mock.results[2].value;
    expect(poll(2)).toMatchObject({ video: { frames: [{ ...frame, userId: owner.user_id, sinkId: 2 }] } });
    voiceCall("StopWatching", [id, 1]);
    expect(camera.mock.calls[2][0].aborted).toBe(true);
    expect(poll(2)).toEqual({ phase: "ended" });
  } finally {
    now.mockRestore();
    camera.mockRestore();
    leave(id);
  }
});

test("sparse entrance edits preserve per-server settings and deleting an override restores the next connection's default", async () => {
  const { s, lounge, ME, events, join, exchange, leave, voiceCall } = await open("voice=sounds");
  const { updateSettings } = await import("./discord");
  ME.premium_type = 2;
  const server = { hubProgress: 2, dismissedGuildContent: "CA==" };
  const others = { "0": { joinSound: { soundId: "1" } }, "413": { joinSound: { soundId: "4", guildId: "0" } } };
  const guilds = { ...others, [lounge.id]: server };
  s.settings.guilds = { guilds };
  const sound = { guildId: "0", soundId: "2" };
  const change = (joinSound: typeof sound | null) => updateSettings({ guilds: { guilds: { [lounge.id]: { joinSound } } } }, 1);
  change(sound);
  expect(s.settings.guilds).toEqual({ guilds: { ...others, [lounge.id]: { ...server, joinSound: sound } } });
  const announce = (call: unknown, id: string) => voiceCall("PlayEntranceSound", [call, "0", id]);
  const first = join(lounge.ch.vc_general, "join");
  exchange(first, true);
  expect(() => announce(first, "1")).toThrow();
  announce(first, "2");
  expect(events.at(-1)).toMatchObject({ t: "VOICE_CHANNEL_EFFECT_SEND", d: { sound_id: "2" } });
  expect(() => announce(first, "2")).toThrow();
  change(null);
  expect(s.settings.guilds).toEqual({ guilds });
  leave(first);
  const second = join(lounge.ch.vc_gaming, "join");
  exchange(second);
  expect(() => announce(first, "1")).toThrow();
  announce(second, "1");
  expect(events.at(-1)).toMatchObject({ t: "VOICE_CHANNEL_EFFECT_SEND", d: { sound_id: "1" } });
  leave(second);
});

test("echoes require the assigned guild and an unexpired matching play in this call", async () => {
  const { lounge, join, exchange, sound, leave, events, voiceCall, ME } = await open("voice=sounds&echo");
  const echo = (id: unknown, source = "0", sound = "1") => voiceCall("SendSoundboardEcho", [id, source, sound]);
  const id = join(lounge.ch.vc_general, "join");
  exchange(id, true);
  expect(() => echo(id)).toThrow();
  sound(id);
  expect(() => echo(id, lounge.id)).toThrow();
  expect(() => echo(id, "0", "4")).toThrow();
  echo(id);
  expect(events.at(-1)).toMatchObject({ t: "VOICE_CHANNEL_EFFECT_SEND", d: {
    channel_id: lounge.ch.vc_general, sound_id: "1", name: "Quack", is_echo: true, author_id: ME.id,
  } });
  exchange(id, true, true);
  expect(() => echo(id)).toThrow();
  exchange(id, true);
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 7500);
  try { expect(() => echo(id)).toThrow(); }
  finally { now.mockRestore(); }
  sound(id);
  leave(id);
  const next = join(lounge.ch.vc_general, "join");
  exchange(next);
  expect(() => echo(next)).toThrow();
  expect(() => echo(id)).toThrow();
  leave(next);
});

test("the ordinary sound permission alone never unlocks replay", async () => {
  const { lounge, join, exchange, sound, leave, voiceCall } = await open("voice=sounds");
  const id = join(lounge.ch.vc_general, "join");
  exchange(id);
  sound(id);
  expect(() => voiceCall("SendSoundboardEcho", [id, "0", "1"])).toThrow();
  leave(id);
});

test("Soundboard uses the current call without unmuting and rejects stale or revoked sends", async () => {
  const { s, lounge, ME, events, join, exchange, leave, sound } = await open("voice=sounds");
  const { mockSoundboard } = await import("./rest/guildSoundboard");
  const channel = s.channels.get(lounge.ch.vc_general);
  assert.isDefined(channel);
  const id = join(channel.id, "join");
  exchange(id, true);
  const chime = Array.from(mockSoundboard(s).values()).find(({ sound }) => sound.guild_id === lounge.id);
  assert.isDefined(chime);
  sound(id, chime.sound.sound_id, lounge.id);
  expect(events.at(-1)).toMatchObject({ t: "VOICE_CHANNEL_EFFECT_SEND", d: {
    channel_id: channel.id, user_id: ME.id, sound_id: chime.sound.sound_id, source_guild_id: lounge.id,
  } });
  expect(lounge.voiceStates.find((v) => v.user_id === ME.id)?.self_mute).toBe(true);
  exchange(id, true, true);
  expect(() => sound(id)).toThrow();
  exchange(id);
  channel.permission_overwrites = [{ id: ME.id, type: 1, deny: String(Permissions.USE_SOUNDBOARD), allow: "0" }];
  expect(() => sound(id)).toThrow();
  leave(id);
  const next = join(lounge.ch.vc_gaming, "join");
  expect(() => sound(id)).toThrow();
  expect(() => sound(next, "1", lounge.id)).toThrow();
  sound(next);
  expect(events.at(-1)).toMatchObject({ t: "VOICE_CHANNEL_EFFECT_SEND", d: { channel_id: lounge.ch.vc_gaming, sound_id: "1" } });
  leave(next);
});

async function stage(mode = "stage") {
  const mock = await open(`voice=${mode}`);
  const { request } = await import("./index");
  const { lounge, ME, join } = mock;
  const channel_id = lounge.ch.stage;
  const path = `/stage-instances/${channel_id}`;
  const connect = (ref = lounge.stages.get(channel_id)?.id) => join(channel_id, "stage", ref);
  const state = (id = ME.id) => lounge.voiceStates.find((v) => v.user_id === id);
  const patch = (body: object, user = "@me") =>
    request("PATCH", `/guilds/${lounge.id}/voice-states/${user}`, null, { channel_id, ...body }).status;
  return { ...mock, request, channel_id, path, connect, state, patch };
}

const accept = { suppress: false, request_to_speak_timestamp: null };
const hand = { request_to_speak_timestamp: "2026-12-16T12:00:00Z" };

test("a Stage listener loses the share when its speaker moves to the audience, not the call", async () => {
  const { connect, exchange, state, patch, U, leave, voiceCall } = await stage("stage-video");
  const owner = state(U.ada.id);
  assert.isDefined(owner);
  const id = connect();
  const poll = () => voiceCall("ExchangeStream", [id, {
    watch: 1, ownerId: owner.user_id, sessionId: owner.session_id, audio: true,
  }]);
  expect(poll()).toMatchObject({ phase: "connected" });
  expect(patch({ suppress: true }, owner.user_id)).toBe(204);
  expect(poll()).toEqual({ phase: "ended" });
  expect(exchange(id)).toMatchObject({ phase: "connected", canSpeak: false });
  leave(id);
});

test("Nova stays visible to a moderator before promotion, while sending muted, and after demotion", async () => {
  const { connect, exchange, state, patch, U, leave } = await stage("stage-video");
  const codec = await import("@/views/audio/cameraCodec");
  const { previewCamera } = await import("./camera");
  const frame = { data: "AQ==", timestamp: 90, key: true };
  const open = vi.spyOn(codec, "openCamera").mockResolvedValue({
    stream: {} as MediaStream, drain: () => frame, setQuality: vi.fn(), takeRate: () => ({ offered: 0, encoded: 0 }),
  });
  const id = connect();
  try {
    const poll = (camera: boolean) => exchange(id, true, false, {
      camera, sinks: { [U.nova.id]: { id: 8, pixels: 640 * 360 } },
    });
    expect(poll(true)).toMatchObject({ video: { available: false } });
    expect(state()?.self_video).toBe(false);
    expect(open).toHaveBeenCalledWith(expect.any(AbortSignal), expect.any(Function), previewCamera);
    await open.mock.results[0].value;
    const frames = [{ ...frame, userId: U.nova.id, sinkId: 8 }];
    expect(poll(false)).toMatchObject({ video: { available: false, frames } });
    expect(patch(accept)).toBe(204);
    expect(poll(false)).toMatchObject({ video: { available: true, frames } });
    expect(state()?.self_video).toBe(false);
    expect(poll(true)).toMatchObject({ video: { available: true, frames } });
    expect(state()).toMatchObject({ self_mute: true, self_video: true });
    expect(patch({ suppress: true })).toBe(204);
    expect(poll(true)).toMatchObject({ video: { available: false, frames } });
    expect(state()?.self_video).toBe(false);
    leave(id);
    expect(open.mock.calls[0][0].aborted).toBe(true);
  } finally {
    open.mockRestore();
  }
});

test("Stage cameras enforce STREAM, occupancy and five accepted speakers including self", async () => {
  const { s, lounge, channel_id, connect, patch, state, exchange, U } = await stage("stage-video");
  const channel = s.channels.get(channel_id);
  const nova = state(U.nova.id);
  assert.isDefined(channel);
  assert.isDefined(nova);
  const id = connect();
  expect(patch(accept)).toBe(204);
  const send = () => exchange(id, true, false, { camera: true });
  lounge.properties.max_stage_video_channel_users = 5;
  send();
  expect(state()?.self_video).toBe(true);
  for (const max of [4, 0, undefined]) {
    lounge.properties.max_stage_video_channel_users = max;
    expect(send()).toMatchObject({ video: { available: false } });
    expect(state()?.self_video).toBe(false);
  }
  lounge.properties.max_stage_video_channel_users = 50;
  channel.permission_overwrites = [{ id: lounge.id, type: 0, allow: "0", deny: String(Permissions.STREAM) }];
  expect(send()).toMatchObject({ video: { available: false } });
  channel.permission_overwrites = [];
  for (const user_id of ["1", "2", "3"]) lounge.voiceStates.push({ ...nova, user_id });
  const invited = { ...nova, ...hand, user_id: "4" };
  lounge.voiceStates.push(invited);
  send();
  expect(state()?.self_video).toBe(true);
  expect(send()).toMatchObject({ video: { available: true } });
  Object.assign(invited, accept);
  expect(send()).toMatchObject({ video: { available: false } });
  expect(state()?.self_video).toBe(false);
});

test("a Stage screen needs a free slot and stays retired after demotion or a competing share", async () => {
  const { lounge, connect, patch, state, exchange, share, U, leave } = await stage("stage-video");
  const owner = state(U.ada.id);
  assert.isDefined(owner);
  const id = connect();
  expect(patch(accept)).toBe(204);
  expect(exchange(id)).toMatchObject({ canShare: false, video: { available: true } });
  expect(share(id, 1)).toMatchObject({ phase: "ended" });
  owner.self_stream = false;
  for (const max of [4, 0, undefined]) {
    lounge.properties.max_stage_video_channel_users = max;
    expect(exchange(id)).toMatchObject({ canShare: false });
  }
  lounge.properties.max_stage_video_channel_users = 5;
  expect(exchange(id)).toMatchObject({ canShare: true });
  expect(share(id, 1)).toMatchObject({ phase: "ended" });
  expect(share(id, 2)).toMatchObject({ phase: "connected" });
  expect(exchange(id)).toMatchObject({ canShare: true });
  owner.self_stream = true;
  expect(share(id, 2)).toMatchObject({ phase: "ended" });
  expect(state()?.self_stream).toBe(false);
  owner.self_stream = false;
  expect(share(id, 2)).toMatchObject({ phase: "ended" });
  expect(share(id, 3)).toMatchObject({ phase: "connected" });
  expect(patch({ suppress: true })).toBe(204);
  expect(patch(accept)).toBe(204);
  expect(share(id, 3)).toMatchObject({ phase: "ended" });
  leave(id);
});

test("a Stage invitation needs explicit acceptance and a separate local unmute, without SPEAK", async () => {
  const { s, lounge, channel_id, state, patch, connect, exchange, leave, events } = await stage("stage-invited");
  const channel = s.channels.get(channel_id);
  assert.isDefined(channel);
  channel.permission_overwrites = [{ id: lounge.id, type: 0, allow: "0", deny: String(Permissions.SPEAK) }];
  const id = connect();
  expect(state()).toMatchObject({ suppress: false, request_to_speak_timestamp: expect.any(String), self_mute: true });
  expect(patch({ request_to_speak_timestamp: null })).toBe(400);
  expect(exchange(id, false, false, { camera: true })).toMatchObject({ canSpeak: false, canShare: false, canHear: true, video: { available: false } });
  expect(state()?.self_mute).toBe(true);
  expect(patch(accept)).toBe(204);
  expect(events.at(-1)).toMatchObject({ t: "VOICE_STATE_UPDATE", d: { ...accept, self_mute: true } });
  expect(exchange(id, true)).toMatchObject({ canSpeak: true });
  expect(state()?.self_mute).toBe(true);
  exchange(id);
  const speaker = state();
  assert.isDefined(speaker);
  expect(speaker.self_mute).toBe(false);
  speaker.mute = true;
  expect(exchange(id)).toMatchObject({ canSpeak: false, canHear: true });
  speaker.mute = false;
  expect(patch({ suppress: true, self_video: false, self_stream: false })).toBe(204);
  expect(exchange(id)).toMatchObject({ canSpeak: false });
  expect(state()?.self_mute).toBe(true);
  expect(patch(accept)).toBe(403);
  leave(id);
  connect();
  expect(patch({ suppress: true, request_to_speak_timestamp: null })).toBe(204);
  expect(state()).toMatchObject({ suppress: true, request_to_speak_timestamp: null, self_mute: true });
});

test("requesting to speak does not let listeners unmute or moderate the Stage", async () => {
  const { state, connect, patch, request, path, exchange, events, U, s, lounge, channel_id } = await stage("stage-audience");
  const id = connect();
  expect(patch(hand)).toBe(204);
  expect(state()).toMatchObject({ ...hand, suppress: true });
  expect(exchange(id)).toMatchObject({ canSpeak: false });
  events.length = 0;
  expect(patch(accept)).toBe(403);
  expect(patch({ suppress: false }, U.cleo.id)).toBe(403);
  expect(request("PATCH", path, null, { topic: "Not mine" }).status).toBe(403);
  expect(request("DELETE", path, null, null).status).toBe(403);
  expect(events).toEqual([]);
  const channel = s.channels.get(channel_id);
  assert.isDefined(channel);
  channel.permission_overwrites = [{ id: lounge.id, type: 0, allow: "0", deny: String(Permissions.REQUEST_TO_SPEAK) }];
  expect(patch({ request_to_speak_timestamp: null })).toBe(204);
  expect(patch(hand)).toBe(403);
  expect(state()).toMatchObject({ suppress: true, request_to_speak_timestamp: null });
});

test("a moderator can switch, invite or dismiss a request, and move speakers only in the same Stage", async () => {
  const { connect, exchange, patch, state, U, events } = await stage();
  const id = connect();
  expect(exchange(id)).toMatchObject({ canSpeak: false });
  expect(patch(accept)).toBe(204);
  expect(exchange(id, true)).toMatchObject({ canSpeak: true });
  expect(patch({ suppress: true }, U.kai.id)).toBe(404);
  expect(patch({ suppress: true }, U.cleo.id)).toBe(204);
  expect(state(U.cleo.id)).toMatchObject({ suppress: true, request_to_speak_timestamp: null });
  expect(patch({ ...hand, suppress: false }, U.cleo.id)).toBe(204);
  expect(state(U.cleo.id)).toMatchObject({ ...hand, suppress: false });
  const listener = state(U.sol.id);
  assert.isDefined(listener);
  listener.request_to_speak_timestamp = hand.request_to_speak_timestamp;
  expect(patch({ suppress: false }, U.sol.id)).toBe(204);
  expect(listener).toMatchObject({ ...hand, suppress: false });
  expect(patch({ suppress: true }, U.ada.id)).toBe(204);
  expect(events.at(-1)).toMatchObject({ t: "VOICE_STATE_UPDATE", d: { user_id: U.ada.id, suppress: true } });
});

test("restarting a Stage invalidates old joins and exchanges but editing the topic does not", async () => {
  const { connect, exchange, path, request, channel_id, events, state, lounge } = await stage("stage-empty");
  const create = () => request("POST", "/stage-instances", null, { channel_id, topic: "Questions", privacy_level: 2 });
  expect(() => connect()).toThrow();
  expect(create().status).toBe(200);
  const first = lounge.stages.get(channel_id);
  assert.isDefined(first);
  expect(events.at(-1)).toMatchObject({ t: "STAGE_INSTANCE_CREATE", d: first });
  expect(create().status).toBe(400);
  const id = connect();
  expect(request("PATCH", path, null, { topic: "Answers" }).body).toMatchObject({ id: first.id, topic: "Answers" });
  expect(events.at(-1)).toMatchObject({ t: "STAGE_INSTANCE_UPDATE", d: { id: first.id, topic: "Answers" } });
  expect(exchange(id)).toMatchObject({ canHear: true });
  expect(request("DELETE", path, null, null).status).toBe(204);
  expect(events.at(-1)).toMatchObject({ t: "STAGE_INSTANCE_DELETE", d: { id: first.id } });
  expect(state()).toBeUndefined();
  expect(create().status).toBe(200);
  expect(() => connect(first.id)).toThrow();
  const next = connect();
  expect(() => exchange(id)).toThrow();
  expect(exchange(next)).toMatchObject({ canSpeak: false, canHear: true });
  lounge.stages.set(channel_id, first);
  expect(() => exchange(next)).toThrow();
  expect(state()).toBeUndefined();
});

test("regional restrictions keep even a gateway-promoted speaker listen-only", async () => {
  const { connect, exchange, state, patch } = await stage("stage-restricted");
  const id = connect();
  expect(patch(hand)).toBe(403);
  const voice = state();
  assert.isDefined(voice);
  voice.suppress = false;
  expect(exchange(id, false, false, { camera: true })).toMatchObject({ canSpeak: false, canShare: false, canHear: true, video: { available: false } });
  expect(voice.self_mute).toBe(true);
});

test("accept checks the exact ringing call and clears only that ring; leaving preserves the peers", async () => {
  const { DMS, ME, U, s, events, calls, message, self, join, exchange, leave } = await open("ring=all");
  const dm = DMS.lena.id;
  const group = DMS.weekend.id;
  const msg = message(dm);
  expect(() => join(dm, "accept", msg, "other")).toThrow();
  expect(() => join(dm, "accept", message(group))).toThrow();
  expect(() => join(dm, "join", msg)).toThrow();
  expect(() => join(dm, "start")).toThrow();
  expect(events).toEqual([]);
  const id = join(dm, "accept", msg);
  expect([...s.rings.keys()]).toEqual([group]);
  expect(events).toContainEqual(expect.objectContaining({ t: "CALL_UPDATE", d: { channel_id: dm, ongoing_rings: {} } }));
  expect(() => join(group, "accept", message(group))).toThrow();
  exchange(id, true);
  expect(self()).toMatchObject({ channel_id: dm, self_mute: true });
  leave(id);
  expect(self()).toBeUndefined();
  expect(message(dm)).toBe(msg);
  expect(calls().cached_call_voice_states).toContainEqual(expect.objectContaining({ channel_id: dm, user_id: U.lena.id }));
  expect(() => join(dm, "accept", msg)).toThrow();
  const next = join(dm, "join", msg);
  expect(next).not.toBe(id);
  leave(id);
  expect(() => exchange(id)).toThrow();
  expect(self()).toMatchObject({ channel_id: dm, user_id: ME.id });
  leave(next);
  const accepted = join(group, "accept", message(group));
  expect(s.rings.size).toBe(0);
  leave(accepted);
  expect(calls().cached_call_voice_states.filter((v) => v.channel_id === group).map((v) => v.user_id)).toEqual([U.juno.id, U.milo.id]);
});

test("new calls ring friends only on request, and never ring app-managed groups", async () => {
  const { DMS, U, s, events, message, join, leave, lounge } = await open();
  const dm = DMS.nova.id;
  const rings = () => events.filter((event) => (event as { t: string }).t === "CALL_UPDATE");
  expect(() => join(lounge.ch.vc_general, "startSilent")).toThrow();
  const quiet = join(dm, "startSilent");
  expect(message(dm)).toBeDefined();
  expect(rings()).toEqual([]);
  leave(quiet);
  const normal = join(dm, "start");
  expect(rings()).toMatchObject([{ d: { ongoing_rings: { [U.nova.id]: {} } } }]);
  leave(normal);
  s.relationships = s.relationships.filter((r) => r.user_id !== U.nova.id);
  leave(join(dm, "start"));
  const group = s.channels.get(DMS.weekend.id);
  if (!group) throw new Error("Missing group");
  s.channels.set("88", { ...group, id: "88", application_id: "89" });
  leave(join("88", "start"));
  expect(rings()).toHaveLength(1);
});

test("a mock region override belongs only to the joined private call", async () => {
  const { DMS, s, calls, join, leave, message } = await open("stage=connected");
  const { request } = await import("./index");
  const id = DMS.nova.id;
  const choose = (region: string, channel = id) => request("PATCH", `/channels/${channel}/call`, null, { region }).status;
  expect(request("GET", "/voice/regions", null, null).body).toContainEqual({ id: "singapore", name: "Singapore" });
  expect(choose("singapore")).toBe(403);
  const connection = join(id, "start");
  const call = () => calls().cached_calls.find((c) => c.channel_id === id);
  expect(choose("unknown")).toBe(400);
  expect(choose("rotterdam")).toBe(204);
  expect(call()?.region_updated).toBeUndefined();
  expect(choose("singapore")).toBe(204);
  expect(call()).toMatchObject({ region: "singapore", region_updated: true });
  leave(connection);
  const next = join(id, "start");
  expect(call()?.region).toBe("rotterdam");
  expect(call()?.region_updated).toBeUndefined();
  leave(next);
  const group = s.channels.get(DMS.weekend.id);
  assert(group);
  join(group.id, "join", message(group.id));
  expect(choose("frankfurt", group.id)).toBe(204);
  group.application_id = "123";
  expect(choose("us-east", group.id)).toBe(403);
});

test("starting a DM creates a distinct live call message and leaving alone ends it", async () => {
  const { DMS, s, ME, events, message, join, leave } = await open();
  const dm = DMS.nova.id;
  expect(() => join(dm, "join")).toThrow();
  expect(() => join(dm, "start", "1")).toThrow();
  const id = join(dm, "start");
  const created = s.messages.get(dm)?.at(-1);
  expect(created).toMatchObject({ id: message(dm), type: 3, call: { participants: [ME.id], ended_timestamp: null } });
  expect(events).toContainEqual(expect.objectContaining({ t: "CALL_CREATE", d: expect.objectContaining({ message_id: created?.id }) }));
  leave(id);
  expect(created?.call?.ended_timestamp).toEqual(expect.any(String));
  expect(message(dm)).toBeUndefined();
  expect(events.at(-1)).toMatchObject({ t: "CALL_DELETE", d: { channel_id: dm } });
  const next = join(dm, "start");
  expect(message(dm)).not.toBe(created?.id);
  leave(next);
});

test("blocked, ignored, bot and request DMs cannot start calls, while groups require a callable peer", async () => {
  const { DMS, U, s, message, join, exchange } = await open();
  for (const channel of [DMS.pingu, DMS.cleo, DMS.vex]) expect(() => join(channel.id, "start")).toThrow();
  const nova = s.relationships.find((r) => r.user_id === U.nova.id);
  assert.isDefined(nova);
  nova.user_ignored = true;
  expect(() => join(DMS.nova.id, "start")).toThrow();
  nova.user_ignored = false;
  nova.type = 2;
  expect(() => join(DMS.nova.id, "start")).toThrow();
  const group = DMS.weekend;
  group.recipient_ids = [nova.user_id, U.lena.id];
  const id = join(group.id, "join", message(group.id));
  group.recipient_ids = [nova.user_id];
  expect(() => exchange(id)).toThrow();
});

test("securing stays pending and failure releases local membership", async () => {
  const secure = await open("voice=securing");
  const id = secure.join(secure.lounge.ch.vc_general, "join");
  expect(secure.exchange(id)).toMatchObject({ phase: "securing", canShare: false });
  expect(secure.share(id, 1)).toMatchObject({ phase: "ended" });
  expect(secure.exchange(id)).toMatchObject({ phase: "securing" });
  secure.leave(id);
  const failed = await open("voice=failed");
  const outgoing = failed.join(failed.DMS.nova.id, "start");
  expect(() => failed.exchange(outgoing)).toThrow();
  expect(failed.self()).toBeUndefined();
  expect(failed.message(failed.DMS.nova.id)).toBeUndefined();
});
