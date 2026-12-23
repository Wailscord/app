import { afterEach, expect, it, vi } from "vitest";
import { useAudio } from "./media";
import { startRecording, voiceRecordingFormat, type VoiceRecording } from "./recording";

class Track extends EventTarget {
  readyState = "live";
  stop() { this.readyState = "ended"; }
}

function setup(supported = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/mp4"]) {
  vi.useFakeTimers();
  const controller = new AbortController();
  const onStop = vi.fn<(result: VoiceRecording | Error) => void>();
  const mic = new Track();
  const output = new Track();
  const getUserMedia = vi.fn(async () => ({ getTracks: () => [mic] }));
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia, getSupportedConstraints: () => ({ echoCancellation: true }) } });
  vi.spyOn(useAudio, "getState").mockReturnValue({ ...useAudio.getState(), inputProfile: "studio", audioinput: "headset", inputVolume: 50 });
  const close = vi.fn(async () => {});
  const connect = (node: unknown) => node;
  const input = { gain: { value: 1 }, connect };
  const destination = { stream: { getTracks: () => [output] }, channelCount: 2 };
  const level = {
    connect, amplitude: 0,
    getFloatTimeDomainData(samples: Float32Array) { samples.fill(this.amplitude * input.gain.value); },
  };
  vi.stubGlobal("AudioContext", class {
    close = close;
    async resume() {}
    createGain() { return input; }
    createAnalyser() { return level; }
    createMediaStreamDestination() { return destination; }
    createMediaStreamSource() { return { connect }; }
  });

  const start = vi.fn();
  let recorder: Recorder;
  class Recorder {
    static isTypeSupported(type: string) { return supported.includes(type); }
    state = "inactive";
    ondataavailable?: (event: { data: Blob }) => void;
    onstop?: () => void;
    onerror?: () => void;
    constructor(stream: MediaStream, readonly options: MediaRecorderOptions) { recorder = this; }
    start() { start(); this.state = "recording"; }
    stop() { this.state = "inactive"; }
    flush(...parts: string[]) {
      for (const part of parts) this.ondataavailable?.({ data: new Blob([part]) });
      this.onstop?.();
    }
  }
  vi.stubGlobal("MediaRecorder", Recorder);
  return {
    begin: () => startRecording(controller.signal, onStop), controller, onStop, mic, output, close, level,
    start, getUserMedia, destination, get recorder() { return recorder; },
    result() {
      expect(onStop).toHaveBeenCalledOnce();
      const [result] = onStop.mock.calls[0];
      if (result instanceof Error) throw result;
      return result;
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("can gate the attachment menu without asking for microphone access", () => {
  const supported = setup(["audio/mp4"]);
  expect(voiceRecordingFormat()).toBe("audio/mp4");
  expect(supported.getUserMedia).not.toHaveBeenCalled();
  const unavailable = setup([]);
  expect(voiceRecordingFormat()).toBeUndefined();
  expect(unavailable.getUserMedia).not.toHaveBeenCalled();
});

it("combines the final chunks, measuring duration at stop rather than at delivery", async () => {
  const r = setup();
  const stop = await r.begin();
  expect(r.getUserMedia).toHaveBeenCalledWith({ audio: { deviceId: { exact: "headset" }, echoCancellation: false } });
  expect(r.destination.channelCount).toBe(1);
  expect(r.recorder.options).toMatchObject({ mimeType: "audio/ogg;codecs=opus", audioBitsPerSecond: 32000 });
  r.level.amplitude = -1;
  vi.advanceTimersByTime(100);
  r.level.amplitude = 0;
  vi.advanceTimersByTime(199);
  stop();
  expect(r.mic.readyState).toBe("ended");
  expect(r.output.readyState).toBe("ended");
  vi.advanceTimersByTime(500);
  stop();
  r.recorder.flush("first", "", "last");
  const { file, duration_secs, waveform } = r.result();
  expect(file.name).toBe("voice-message.ogg");
  expect(file.type).toBe("audio/ogg");
  expect(await file.text()).toBe("firstlast");
  expect(duration_secs).toBeCloseTo(0.299);
  expect(atob(waveform)).toBe("\xf0\xf0\x00\x00\x00\x00");
  expect(r.close).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it.each([["audio/webm;codecs=opus", "audio/webm", "webm"], ["audio/mp4", "audio/mp4", "m4a"]])(
  "finalizes a short recording on disconnect using %s", async (format, type, extension) => {
    const r = setup([format]);
    await r.begin();
    r.level.amplitude = 1;
    vi.advanceTimersByTime(50);
    r.mic.dispatchEvent(new Event("ended"));
    expect(r.recorder.state).toBe("inactive");
    r.recorder.flush("audio");
    const result = r.result();
    expect(result.file.type).toBe(type);
    expect(result.file.name).toBe(`voice-message.${extension}`);
    expect(atob(result.waveform)).toBe("\xf0");
  },
);

it("stops before the 20 minute ceiling and averages samples across the entire note", async () => {
  const r = setup();
  await r.begin();
  r.level.amplitude = 1;
  vi.advanceTimersByTime(48 * 49);
  r.level.amplitude = 0;
  vi.advanceTimersByTime(1_199_499 - 48 * 49 - 48 * 98);
  r.level.amplitude = -0.5;
  vi.advanceTimersByTime(48 * 98);
  expect(r.recorder.state).toBe("recording");
  vi.advanceTimersByTime(1);
  expect(r.recorder.state).toBe("inactive");
  r.recorder.flush("audio");
  const result = r.result();
  expect(result.duration_secs).toBe(1199.5);
  expect(atob(result.waveform)).toBe(`\x78${"\x00".repeat(254)}\xe0`);
});

it("releases a microphone granted after cancellation", async () => {
  const r = setup();
  const pending = r.begin();
  r.controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(r.mic.readyState).toBe("ended");
  expect(r.close).toHaveBeenCalledOnce();
  expect(r.onStop).not.toHaveBeenCalled();
});

it.each([true, false])("discards even the final asynchronous delivery (stop first: %s)", async (stopFirst) => {
  const r = setup();
  const stop = await r.begin();
  vi.advanceTimersByTime(500);
  if (stopFirst) stop();
  r.controller.abort();
  expect(r.recorder.state).toBe("inactive");
  expect(r.mic.readyState).toBe("ended");
  expect(r.output.readyState).toBe("ended");
  expect(r.close).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
  r.recorder.flush("discard");
  expect(r.onStop).not.toHaveBeenCalled();
});

it("cleans up both streams when the encoder cannot start", async () => {
  const r = setup();
  r.start.mockImplementation(() => { throw new Error("Encoder unavailable"); });
  await expect(r.begin()).rejects.toThrow("Encoder unavailable");
  expect(r.mic.readyState).toBe("ended");
  expect(r.output.readyState).toBe("ended");
  expect(r.close).toHaveBeenCalledOnce();
  expect(r.onStop).not.toHaveBeenCalled();
});

it("reports encoder errors once, without returning partial audio", async () => {
  const r = setup();
  await r.begin();
  vi.advanceTimersByTime(500);
  r.recorder.onerror?.();
  r.recorder.flush("partial");
  expect(r.onStop).toHaveBeenCalledExactlyOnceWith(expect.any(Error));
  expect(r.mic.readyState).toBe("ended");
  expect(r.output.readyState).toBe("ended");
  expect(r.close).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
