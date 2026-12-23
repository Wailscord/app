import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, RelationshipType } from "@/discord/types";
import { dispatch, emit } from "@/stores/dispatcher";
import { mergeSettingsLocal } from "@/stores/userSettings";
import { volumeSetting } from "@/utils/volume";
import { useAudio } from "./media";
import { createVoiceEffects } from "./voiceEffects";

vi.mock("@/extensions/registry", () => ({ showToast: vi.fn() }));
vi.mock("@/platform/native", () => ({ proxied: (url: string) => url }));

const sound = { name: "Quack", sound_id: "2", volume: 0.6, guild_id: "30" };
const effect = { channel_id: "10", user_id: "2", sound_id: 3 };
let sequence = 0;
function receive(fields: Record<string, unknown> = {}, s = ++sequence) {
  dispatch({ t: "VOICE_CHANNEL_EFFECT_SEND", s, d: { ...effect, ...fields } });
}

class Output {
  gain = { gain: { value: 1 }, connect: vi.fn() };
  source = { start: vi.fn(), connect: vi.fn(), onended: undefined as (() => void) | undefined };
  close = vi.fn();
  setSinkId = vi.fn();
  constructor() { outputs.push(this); }
  async resume() {}
  createGain() { return this.gain; }
  createBufferSource() { return this.source; }
}

let call: AbortController;
const outputs: Output[] = [];
const download = vi.fn(async (_url: string, _init: { signal: AbortSignal }) => ({
  ok: true, blob: async () => ({ arrayBuffer: async () => new ArrayBuffer(1) }),
}));
const decode = vi.fn(async () => ({ duration: 1, numberOfChannels: 1 }));

beforeEach(() => {
  call = new AbortController();
  vi.useFakeTimers();
  vi.stubGlobal("navigator", { mediaDevices: new EventTarget() });
  vi.stubGlobal("fetch", download);
  vi.stubGlobal("AudioContext", Output);
  vi.stubGlobal("OfflineAudioContext", class { decodeAudioData = decode; });
  emit("VOICE_STATE_UPDATE", { channel_id: "10", user_id: "2" });
});

afterEach(() => {
  call.abort();
  emit("LOGOUT", null);
  useAudio.setState(useAudio.getInitialState());
  outputs.length = 0;
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("only participants in this call can play a CDN sound; the sender hears one local copy", async () => {
  const effects = createVoiceEffects("10", "1", call.signal, () => true);
  receive({ channel_id: "11" });
  receive({ user_id: "4" });
  receive({ user_id: "1" });
  for (const sound_id of [undefined, 0, -1, 1.5, 2 ** 53, "18446744073709551616", "../4", ["3"]]) receive({ sound_id });
  for (const sound_volume of [NaN, -1, 0, 2, "1"]) receive({ sound_volume });
  effects.local({ ...sound, sound_id: "3?secret" });
  effects.local(sound);
  receive({ sound_url: "https://example.invalid/sound" });
  await vi.advanceTimersByTimeAsync(0);
  expect(download.mock.calls.map(([url]) => url)).toEqual([
    "https://cdn.discordapp.com/soundboard-sounds/2", "https://cdn.discordapp.com/soundboard-sounds/3",
  ]);
  expect(outputs.map((o) => o.gain.gain.value)).toEqual([0.6, 1]);
  for (const output of outputs) expect(output.source.start).toHaveBeenCalledOnce();
});

test("guild effects follow the selected speaker and live soundboard mix, not microphone mute or participant volume", async () => {
  emit("CHANNEL_CREATE", { id: "10", type: ChannelType.GUILD_VOICE, guild_id: "30" });
  emit("VOICE_STATE_UPDATE", { channel_id: "10", user_id: "2", guild_id: "30" });
  useAudio.setState({ audiooutput: "headset", outputVolume: 150, muted: true });
  mergeSettingsLocal({ voiceAndVideo: { soundboardSettings: { volume: volumeSetting(50) } },
    audioContextSettings: { user: { "2": { muted: true, volume: 0 } } } });
  createVoiceEffects("10", "1", call.signal, () => true);
  receive({ sound_id: "1234567890123456789", sound_volume: 0.8 });
  await vi.advanceTimersByTimeAsync(0);
  const [output] = outputs;
  expect(output.setSinkId).toHaveBeenCalledWith("headset");
  expect(output.source.start).toHaveBeenCalledOnce();
  expect(output.gain.gain.value).toBeCloseTo(0.4);
  useAudio.setState({ outputVolume: 25 });
  expect(output.gain.gain.value).toBeCloseTo(0.1);
  mergeSettingsLocal({ voiceAndVideo: { soundboardSettings: {} } });
  expect(output.close).toHaveBeenCalledOnce();
  receive();
  await vi.advanceTimersByTimeAsync(0);
  expect(download).toHaveBeenCalledOnce();
});

test("soundboard mute, blocking and leaving the channel stop only that participant", async () => {
  emit("VOICE_STATE_UPDATE", { channel_id: "10", user_id: "3" });
  createVoiceEffects("10", "1", call.signal, () => true);
  receive();
  receive({ user_id: "3" });
  await vi.advanceTimersByTimeAsync(0);
  mergeSettingsLocal({ audioContextSettings: { user: { "2": { volume: 100, soundboardMuted: true } } } });
  expect(outputs[0].close).toHaveBeenCalledOnce();
  expect(outputs[1].close).not.toHaveBeenCalled();
  receive();
  emit("RELATIONSHIP_ADD", { id: "3", type: RelationshipType.BLOCKED });
  expect(outputs[1].close).toHaveBeenCalledOnce();
  receive({ user_id: "3" });
  expect(download).toHaveBeenCalledTimes(2);
  mergeSettingsLocal({ audioContextSettings: { user: {} } });
  receive();
  emit("VOICE_STATE_UPDATE", { channel_id: "11", user_id: "2" });
  await vi.advanceTimersByTimeAsync(0);
  expect(outputs[2].close).toHaveBeenCalledOnce();
  expect(outputs[2].source.start).not.toHaveBeenCalled();
});

test("redelivery cannot play a second copy, but another intentional click can", async () => {
  createVoiceEffects("10", "1", call.signal, () => true);
  receive({}, 12);
  receive({}, 12);
  receive({}, 11);
  receive({}, 13);
  await vi.advanceTimersByTimeAsync(0);
  expect(outputs.map((o) => o.source.start.mock.calls.length)).toEqual([1, 1]);
});

test("a pending decode cannot play after listening stops, even without a store update", async () => {
  let listening = false;
  createVoiceEffects("10", "1", call.signal, () => listening);
  receive();
  listening = true;
  receive();
  listening = false;
  await vi.advanceTimersByTimeAsync(0);
  expect(download).toHaveBeenCalledOnce();
  expect(outputs[0].source.start).not.toHaveBeenCalled();
  expect(outputs[0].close).toHaveBeenCalledOnce();
});

test("deafen, speaker changes and disconnect discard pending effects instead of replaying them later", async () => {
  const effects = createVoiceEffects("10", "1", call.signal, () => true);
  receive();
  useAudio.setState({ deafened: true });
  effects.local(sound);
  receive();
  useAudio.setState({ deafened: false });
  receive();
  useAudio.setState({ audiooutput: "headset" });
  effects.local(sound);
  navigator.mediaDevices.dispatchEvent(new Event("devicechange"));
  receive();
  call.abort();
  effects.local(sound);
  receive();
  await vi.advanceTimersByTimeAsync(0);
  expect(download).toHaveBeenCalledTimes(4);
  for (const [, { signal }] of download.mock.calls) expect(signal.aborted).toBe(true);
  for (const output of outputs) {
    expect(output.source.start).not.toHaveBeenCalled();
    expect(output.close).toHaveBeenCalledOnce();
  }
});

test("a burst cannot queue unbounded work, and ended, failed and stalled sounds release capacity", async () => {
  createVoiceEffects("10", "1", call.signal, () => true);
  decode.mockRejectedValueOnce(new Error("invalid audio"));
  for (let i = 0; i < 50; i++) receive();
  const limit = outputs.length;
  expect(limit).toBeLessThan(50);
  await vi.advanceTimersByTimeAsync(0);
  expect(outputs[0].close).toHaveBeenCalledOnce();
  outputs[1].source.onended?.();
  expect(outputs[1].close).toHaveBeenCalledOnce();
  receive();
  receive();
  receive();
  expect(download).toHaveBeenCalledTimes(limit + 2);
  await vi.advanceTimersByTimeAsync(30_000);
  for (const output of outputs) expect(output.close).toHaveBeenCalledOnce();
  receive();
  await vi.advanceTimersByTimeAsync(0);
  expect(outputs.at(-1)?.source.start).toHaveBeenCalledOnce();
});
