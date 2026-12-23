import { afterAll, beforeAll, expect, it, vi } from "vitest";

interface Packet {
  samples: Float32Array;
  start: number;
}

class Processor {
  port = {
    postMessage: vi.fn<(packet: Packet) => void>(),
    onmessage: vi.fn<(event: { data: string | { autoThreshold: boolean; threshold: number } | { resetDetection: number } }) => void>(),
  };
}

type Worklet = Processor & { process(input: Float32Array[][]): boolean };
let VoiceInput: new (options: AudioWorkletNodeOptions) => Worklet;
type Mixer = {
  port: { onmessage(event: { data: "stop" | number | null }): void };
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
};
let StreamAttenuation: new (options: AudioWorkletNodeOptions) => Mixer;

beforeAll(async () => {
  const register = (id: string, processor: unknown) => {
    if (id === "voice-input") VoiceInput = processor as typeof VoiceInput;
    if (id === "stream-attenuation") StreamAttenuation = processor as typeof StreamAttenuation;
  };
  vi.stubGlobal("AudioWorkletProcessor", Processor);
  vi.stubGlobal("registerProcessor", register);
  vi.stubGlobal("sampleRate", 48_000);
  const modules = import.meta.glob("./voiceWorklet.js");
  await modules["./voiceWorklet.js"]();
});

afterAll(() => vi.unstubAllGlobals());

function mix(strength: number | null) {
  const mixer = new StreamAttenuation({ processorOptions: { strength } });
  const quantum = 128;
  const stereo = [new Float32Array(quantum).fill(.25), new Float32Array(quantum).fill(-.5)];
  const voice = new Float32Array(quantum);
  const out = [new Float32Array(quantum), new Float32Array(quantum)];
  function render(level: number, blocks = 1) {
    voice.fill(level);
    for (let i = 0; i < blocks; i++) mixer.process([stereo, [voice]], [out]);
    return out.map(channel => channel[quantum - 1]);
  }
  return { mixer, render };
}

it("never mixes voice into the stream output and bypasses attenuation when disabled or quiet", () => {
  const { mixer, render } = mix(null);
  expect(render(1)).toEqual([.25, -.5]);
  mixer.port.onmessage({ data: 100 });
  expect(render(.005)).toEqual([.25, -.5]);
  const muted = new Float32Array(128);
  mixer.process([[], [new Float32Array(128).fill(1)]], [[muted, new Float32Array(128)]]);
  expect(muted.every(sample => sample === 0)).toBe(true);
  mixer.port.onmessage({ data: "stop" });
  expect(mixer.process([], [])).toBe(false);
});

it("uses the sidechain threshold and dB slope, preserving stereo balance through attack and release", () => {
  const { mixer, render } = mix(0);
  expect(render(.04)).toEqual([.25, -.5]);
  mixer.port.onmessage({ data: 100 });
  const first = render(.1)[0];
  const [left, right] = render(.1, 80);
  expect(first).toBeLessThan(.25);
  expect(first).toBeGreaterThan(left);
  expect(left).toBeCloseTo(.25 * 10 ** (-14 / 15), 6);
  expect(right).toBeCloseTo(-2 * left, 6);
  const release = render(0)[0];
  expect(release).toBeGreaterThan(left);
  expect(release).toBeLessThan(.25);
  expect(render(0, 1000)).toEqual([.25, -.5]);
  mixer.port.onmessage({ data: 50 });
  const medium = render(.1, 80)[0];
  expect(medium).toBeGreaterThan(left);
  expect(medium).toBeLessThan(.25);
  mixer.port.onmessage({ data: null });
  expect(render(.1)).toEqual([.25, -.5]);
});

function capture({ pushToTalk = false, autoThreshold = true, threshold = -60 } = {}) {
  const input = new VoiceInput({ processorOptions: { pushToTalk, autoThreshold, threshold } });
  const { port } = input;
  let frame = 0;
  function process(pcm: Float32Array, acknowledge = true) {
    vi.stubGlobal("currentFrame", frame);
    frame += pcm.length;
    const count = port.postMessage.mock.calls.length;
    const active = input.process([[pcm]]);
    if (acknowledge && count < port.postMessage.mock.calls.length) port.onmessage({ data: "ready" });
    return active;
  }
  return { process, port };
}

it("reports 5 s of digital silence once, clears after 1.5 s of quiet input, and rearms on reconnect", () => {
  const input = new VoiceInput({ processorOptions: { detectInput: true, autoThreshold: false, threshold: -30 } });
  const pcm = new Float32Array(960);
  const feed = (frames: number, level = 0) => {
    pcm.fill(level);
    for (let i = 0; i < frames; i++) input.process([[pcm]]);
  };
  feed(249);
  feed(1, .0001);
  feed(249);
  expect(input.port.postMessage).not.toHaveBeenCalled();
  feed(1);
  expect(input.port.postMessage).toHaveBeenCalledWith({ detected: false, generation: 0 });
  feed(250);
  feed(74, .0001);
  expect(input.port.postMessage).toHaveBeenCalledOnce();
  feed(1, .0001);
  expect(input.port.postMessage).toHaveBeenLastCalledWith({ detected: true, generation: 0 });
  feed(250);
  expect(input.port.postMessage).toHaveBeenCalledTimes(2);
  input.port.onmessage({ data: { resetDetection: 3 } });
  feed(250);
  expect(input.port.postMessage).toHaveBeenLastCalledWith({ detected: false, generation: 3 });
});

it.each([{ stereo: true }, { pushToTalk: true }])("excludes ungated audio from silence warnings (%j)", options => {
  vi.stubGlobal("currentFrame", 0);
  const input = new VoiceInput({ processorOptions: { ...options, detectInput: true } });
  const pcm = new Float32Array(960);
  for (let i = 0; i < 250; i++) input.process([[pcm]]);
  expect(input.port.postMessage.mock.calls.map(([packet]) => packet.samples.length)).toEqual(Array(3).fill(options.stereo ? 1920 : 960));
});

it("interleaves screen sound across quanta on a 48 kHz clock without a speech gate", () => {
  const input = new VoiceInput({ processorOptions: { stereo: true } });
  const left = new Float32Array(1920);
  const right = new Float32Array(1920);
  left[960] = 0.125;
  right[960] = -0.5;
  right[1919] = 0.25;
  for (let start = 0; start < left.length; start += 128) {
    vi.stubGlobal("currentFrame", start);
    input.process([[left.subarray(start, start + 128), right.subarray(start, start + 128)]]);
  }
  const frames = input.port.postMessage.mock.calls.map(([packet]) => packet);
  expect(frames.map((p) => p.start)).toEqual([0, 960]);
  expect(frames[0].samples).toEqual(new Float32Array(1920));
  const stereo = new Float32Array(1920);
  stereo.set([0.125, -0.5]);
  stereo[1919] = 0.25;
  expect(frames[1].samples).toEqual(stereo);
});

it("frames across render quanta and holds 200 ms of quiet word endings", () => {
  const { process, port } = capture();
  const pcm = new Float32Array(14 * 960);
  pcm.fill(0.1, 960, 1920);
  for (let start = 0; start < pcm.length; start += 128) process(pcm.subarray(start, start + 128));
  const frames = port.postMessage.mock.calls.map(([packet]) => packet);
  expect(frames.map((p) => p.start)).toEqual(Array.from({ length: 11 }, (_, i) => (i + 1) * 960));
  expect(frames[0].samples).toEqual(pcm.slice(960, 1920));
  expect(frames.at(-1)?.samples).toEqual(new Float32Array(960));
});

it.each([-100, -60, -40, 0])("opens on RMS, not individual peaks, at %i dB", (threshold) => {
  const { process, port } = capture({ autoThreshold: false, threshold });
  const amplitude = 10 ** (threshold / 20);
  const pcm = new Float32Array(960).fill(amplitude * 0.99);
  pcm[0] = amplitude;
  process(pcm);
  expect(port.postMessage).not.toHaveBeenCalled();

  pcm.fill(amplitude, 0, 480);
  pcm.fill(-amplitude, 480);
  process(pcm);
  expect(port.postMessage.mock.calls[0][0].samples).toEqual(pcm);
});

it("learns steady room noise, passes speech immediately and recovers in a quiet room", () => {
  const { process, port } = capture({ threshold: 0 });
  const noise = new Float32Array(960).fill(0.005);
  for (let i = 0; i < 100; i++) process(noise);
  port.postMessage.mockClear();
  process(noise);
  expect(port.postMessage).not.toHaveBeenCalled();

  const speech = new Float32Array(960).fill(0.05);
  process(speech);
  expect(port.postMessage.mock.calls[0][0].samples).toEqual(speech);

  const silence = new Float32Array(960);
  for (let i = 0; i < 50; i++) process(silence);
  port.postMessage.mockClear();
  const soft = new Float32Array(960).fill(0.002);
  process(soft);
  expect(port.postMessage.mock.calls[0][0].samples).toEqual(soft);
});

it("changing sensitivity drops the partial frame and speech tail without lifting backpressure", () => {
  const { process, port } = capture({ autoThreshold: false, threshold: -50 });
  const soft = new Float32Array(960).fill(0.01);
  process(soft, false);
  process(soft.subarray(0, 480), false);
  port.onmessage({ data: { autoThreshold: false, threshold: -30 } });
  process(soft, false);
  expect(port.postMessage).toHaveBeenCalledOnce();
  const loud = new Float32Array(960).fill(0.1);
  for (let i = 0; i < 3; i++) process(loud, false);
  expect(port.postMessage.mock.calls.map(([packet]) => packet.start)).toEqual([0, 2400, 3360]);
});

it("sends silence and faint input while push-to-talk is held", () => {
  const { process, port } = capture({ pushToTalk: true, autoThreshold: false, threshold: 0 });
  const silence = new Float32Array(960);
  const quiet = new Float32Array(960).fill(0.000001);
  process(silence);
  process(quiet);
  expect(port.postMessage.mock.calls.map(([packet]) => packet.samples)).toEqual([silence, quiet]);
});

it.each([false, true])("drops stale frames and stops mid-frame (pushToTalk: %s)", (pushToTalk) => {
  const { process, port } = capture({ pushToTalk });
  const voice = new Float32Array(960).fill(0.1);
  for (let i = 0; i < 10; i++) process(voice, false);
  expect(port.postMessage).toHaveBeenCalledTimes(3);
  port.onmessage({ data: "ready" });
  process(voice);
  expect(port.postMessage.mock.calls[3][0].start).toBe(10 * 960);

  process(voice.subarray(0, 128));
  port.onmessage({ data: "stop" });
  expect(process(voice)).toBe(false);
  expect(port.postMessage).toHaveBeenCalledTimes(4);
});

it("reports speech while muted without handing out a sample", () => {
  const input = new VoiceInput({ processorOptions: { listen: true, pushToTalk: false, autoThreshold: false, threshold: -40 } });
  const speak = (level: number, frames: number) => {
    for (let i = 0; i < frames; i++) input.process([[new Float32Array(960).fill(level)]]);
  };
  speak(.001, 50);
  speak(.5, 9);
  speak(0, 1);
  expect(input.port.postMessage).not.toHaveBeenCalled();
  speak(.5, 20);
  expect(input.port.postMessage.mock.calls).toEqual([[{ voiced: true }], [{ voiced: true }]]);
});
