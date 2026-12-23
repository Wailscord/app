import { beforeEach, expect, test } from "vitest";
import { emit } from "./dispatcher";
import { getDiscoverableVoiceState, getVoiceState, getVoiceStatesForChannel, useVoiceStateStore } from "./voiceState";

const user = { id: "me" };
const voice = (user_id: string, channel_id: string | null) => ({ user_id, channel_id });
const participants = (id: string) => getVoiceStatesForChannel(id).map((v) => v.user_id);

beforeEach(() => {
  emit("READY", { user, guilds: [{ id: "g", voice_states: [voice("a", "one"), voice("b", "one")] }] });
});

test("supplemental guilds replace only supplied lists, including empty lists", () => {
  emit("READY_SUPPLEMENTAL", { guilds: [{ id: "g" }] });
  expect(participants("one")).toEqual(["a", "b"]);
  emit("READY_SUPPLEMENTAL", { guilds: [{ id: "g", voice_states: [voice("c", "one")] }] });
  expect(participants("one")).toEqual(["c"]);
  expect(getVoiceState("g", "c")?.guild_id).toBe("g");
  emit("READY_SUPPLEMENTAL", { guilds: [{ id: "g", voice_states: [] }] });
  expect(participants("one")).toEqual([]);
});

test("guild recreation without participants invalidates a cached channel", () => {
  expect(participants("one")).toEqual(["a", "b"]);
  emit("GUILD_CREATE", { id: "g", voice_states: [] });
  expect(participants("one")).toEqual([]);
});

test("batch moves and disconnects followed by passive updates respect guild scope", () => {
  emit("VOICE_STATE_UPDATE_BATCH", { voice_states: [
    { ...voice("a", "two"), guild_id: "g" }, { ...voice("b", null), guild_id: "g" }, voice("a", "dm"),
  ] });
  expect(participants("one")).toEqual([]);
  expect(participants("two")).toEqual(["a"]);
  emit("PASSIVE_UPDATE_V2", {
    guild_id: "g", updated_voice_states: [voice("b", "two")], removed_voice_states: ["a"],
  });
  expect(participants("two")).toEqual(["b"]);
  expect(getVoiceState("g", "b")?.guild_id).toBe("g");
  expect(getVoiceState(null, "a")?.channel_id).toBe("dm");
});

test("a private voice session is not advertised, including after a visible session is revoked", () => {
  expect(getDiscoverableVoiceState("a")?.channel_id).toBe("one");
  emit("VOICE_STATE_UPDATE", { ...voice("a", "one"), guild_id: "g", discoverable: false, self_stream: true });
  expect(getDiscoverableVoiceState("a")).toBeUndefined();
  emit("CALL_CREATE", { channel_id: "dm", voice_states: [voice("a", "dm")] });
  expect(getDiscoverableVoiceState("a")?.channel_id).toBe("dm");
  emit("CALL_DELETE", { channel_id: "dm" });
  expect(getDiscoverableVoiceState("a")).toBeUndefined();
});

test("call deletion leaves moved users, other calls and guild states intact", () => {
  emit("CALL_CREATE", { channel_id: "dm", voice_states: [voice("a", "dm"), voice("b", "dm")] });
  expect(participants("dm")).toEqual(["a", "b"]);
  emit("VOICE_STATE_UPDATE", voice("b", "other"));
  emit("CALL_DELETE", { channel_id: "dm" });
  expect(participants("dm")).toEqual([]);
  expect(participants("other")).toEqual(["b"]);
  expect(participants("one")).toEqual(["a", "b"]);
});

const call = (id: string) => useVoiceStateStore.getState().calls.get(id);

test("only the current user's ring status survives a partial update", () => {
  emit("CALL_CREATE", { channel_id: "dm", message_id: "first", region: "london", ongoing_rings: { me: "a", other: { token: "private" } } });
  expect(call("dm")).toEqual({ channel_id: "dm", message_id: "first", region: "london", incoming: true });
  emit("CALL_UPDATE", { channel_id: "dm", region: "rotterdam", ongoing_rings: null, ringing: [] });
  expect(call("dm")).toMatchObject({ region: "rotterdam", incoming: true });
  emit("CALL_UPDATE", { channel_id: "dm", ongoing_rings: { me: null }, ringing: ["me"] });
  expect(call("dm")?.incoming).toBe(false);
  emit("CALL_UPDATE", { channel_id: "dm", ringing: ["me"] });
  emit("CALL_UPDATE", { channel_id: "dm", ongoing_rings: {}, ringing: ["me"] });
  expect(call("dm")?.incoming).toBe(false);
  emit("CALL_UPDATE", { channel_id: "dm", ringing: ["me"], region: null });
  expect(call("dm")).toMatchObject({ region: null, message_id: "first", incoming: true });
  emit("CALL_DELETE", { channel_id: "dm", unavailable: true });
  expect(call("dm")).toMatchObject({ message_id: "first", unavailable: true, incoming: false });
  emit("CALL_CREATE", { channel_id: "dm", message_id: "second" });
  expect(call("dm")).toEqual({ channel_id: "dm", message_id: "second", incoming: false });
});

test("the assigned region stays automatic until the same call moves, including across reloads", () => {
  const first = { channel_id: "dm", message_id: "first", region: "london", region_updated: true };
  emit("CALL_CREATE", first);
  emit("CALL_UPDATE", first);
  expect(call("dm")?.region_updated).toBeUndefined();
  emit("CALL_UPDATE", { channel_id: "dm", region: "rotterdam" });
  emit("CALL_UPDATE", { channel_id: "dm", ringing: [] });
  const updated = { channel_id: "dm", message_id: "first", incoming: false, region: "rotterdam", region_updated: true };
  expect(call("dm")).toEqual({ ...updated, ringing: [] });
  emit("READY", { user, guilds: [], cached_calls: [updated] });
  emit("CALL_UPDATE", { channel_id: "dm", region: "rotterdam" });
  expect(call("dm")).toEqual(updated);
  emit("CALL_UPDATE", { channel_id: "dm", message_id: "second" });
  expect(call("dm")).toEqual({ channel_id: "dm", message_id: "second", incoming: false });
  emit("CALL_UPDATE", { channel_id: "dm", message_id: "third", region: "us-east" });
  expect(call("dm")?.region_updated).toBeUndefined();
});

test("joining on another device or replacing the call ends the old ring", () => {
  const event = { channel_id: "dm", message_id: "first", ongoing_rings: { me: {} } };
  emit("CALL_CREATE", event);
  emit("VOICE_STATE_UPDATE", voice("me", "dm"));
  emit("CALL_UPDATE", event);
  emit("VOICE_STATE_UPDATE", voice("me", null));
  expect(call("dm")?.incoming).toBe(false);
  expect(useVoiceStateStore.getState().rings).toEqual([]);
  emit("CALL_UPDATE", event);
  expect(call("dm")?.incoming).toBe(true);
  emit("CALL_UPDATE", { channel_id: "dm", message_id: "second" });
  expect(call("dm")?.incoming).toBe(false);
  expect(useVoiceStateStore.getState().rings).toEqual([]);
});

test("replacing participants or the call message does not move users back from other calls", () => {
  emit("CALL_CREATE", { channel_id: "dm", message_id: "first", voice_states: [voice("a", "dm"), voice("b", "dm")] });
  emit("VOICE_STATE_UPDATE", voice("b", "other"));
  emit("CALL_CREATE", { channel_id: "dm", message_id: "first", voice_states: [] });
  expect(participants("dm")).toEqual([]);
  emit("VOICE_STATE_UPDATE", voice("a", "dm"));
  emit("CALL_UPDATE", { channel_id: "dm", region: "london" });
  expect(participants("dm")).toEqual(["a"]);
  emit("CALL_UPDATE", { channel_id: "dm", message_id: "second" });
  expect(participants("dm")).toEqual([]);
  expect(participants("other")).toEqual(["b"]);
  emit("CHANNEL_DELETE", { id: "dm" });
  expect(call("dm")).toBeUndefined();
});

test("disconnect clears restored calls without dropping guild voice", () => {
  emit("READY", {
    user, guilds: [{ id: "g", voice_states: [voice("a", "one")] }],
    cached_calls: [{ channel_id: "dm", message_id: "first", incoming: true }],
    cached_call_voice_states: [voice("a", "dm")],
  });
  expect(call("dm")?.incoming).toBe(true);
  emit("CONNECTION_CLOSED", null);
  expect(call("dm")).toBeUndefined();
  expect(participants("dm")).toEqual([]);
  expect(participants("one")).toEqual(["a"]);
});

test("snapshot restores call participants and a fresh READY discards them", () => {
  emit("READY", { user, guilds: [], cached_call_voice_states: [{ ...voice("a", "dm"), self_mute: true }] });
  expect(participants("one")).toEqual([]);
  expect(getVoiceState(undefined, "a")?.self_mute).toBe(true);
  expect(participants("dm")).toEqual(["a"]);
  emit("READY", { user, guilds: [] });
  expect(participants("dm")).toEqual([]);
});
