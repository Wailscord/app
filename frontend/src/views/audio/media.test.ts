import { afterEach, expect, it, vi } from "vitest";
import { cameraAvailability, capture, deviceOptions, monitorLevel, setInputProfile, useAudio } from "./media";

function device(deviceId: string, label: string, kind: MediaDeviceKind = "audioinput"): MediaDeviceInfo {
  return { deviceId, kind, label, groupId: "", toJSON() { return { deviceId, kind, label }; } };
}

afterEach(() => {
  useAudio.setState(useAudio.getInitialState());
  vi.unstubAllGlobals();
});

it("does not offer hidden devices or silently substitute a missing microphone", () => {
  const list = [device("", ""), device("default", "System mic"), device("a", "Headset"), device("b", "Screen", "videoinput")];
  expect(deviceOptions(list, "audioinput", "gone", "Default")).toEqual([
    { value: "", label: "System mic" }, { value: "a", label: "Headset" },
    { value: "gone", label: "Saved device not listed", disabled: true },
  ]);
});

it("offers video only for cameras and a picker for distinct identifiable inputs", () => {
  const list = [device("mic", "Microphone")];
  expect(cameraAvailability(list, "").available).toBe(false);
  list.push(device("", "", "videoinput"));
  expect(cameraAvailability(list, "front")).toEqual({ available: true, multiple: false, missing: false });
  list.push(device("default", "Default", "videoinput"), device("front", "Laptop", "videoinput"));
  expect(cameraAvailability(list, "front").multiple).toBe(false);
  expect(cameraAvailability(list, "usb").missing).toBe(true);
  list.push(device("usb", "External", "videoinput"));
  expect(cameraAvailability(list, "usb")).toEqual({ available: true, multiple: true, missing: false });
});

class Track extends EventTarget {
  readyState = "live";
  stop() { this.readyState = "ended"; }
}

it("shows loopback silence at two seconds and returns to a dB meter on the first input", () => {
  let tick = () => {};
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => { tick = fn; return 3; });
  const cancel = vi.fn();
  vi.stubGlobal("cancelAnimationFrame", cancel);
  let sample = 0;
  const analyser = { fftSize: 0, getFloatTimeDomainData: (array: Float32Array) => array.fill(sample) };
  const context = { currentTime: 0, createAnalyser: () => analyser };
  const gain = { context, connect: vi.fn(), disconnect: vi.fn() };
  const meter = { value: 0 } as HTMLMeterElement;
  const active = new AbortController();
  const status = vi.fn();
  monitorLevel(gain as unknown as GainNode, meter, active.signal, status);
  context.currentTime = 1.99;
  tick();
  expect(status).not.toHaveBeenCalled();
  context.currentTime = 2;
  tick();
  tick();
  expect(status.mock.calls).toEqual([[false]]);
  expect(meter.value).toBe(0);
  sample = 0.01;
  tick();
  expect(meter.value).toBeCloseTo(0.6);
  expect(status.mock.calls).toEqual([[false], [true]]);
  active.abort();
  expect(meter.value).toBe(0);
  expect(cancel).toHaveBeenCalledWith(3);
  expect(gain.disconnect).toHaveBeenCalledWith(analyser);
});

it("stops every track if a permission request finishes after cancellation", async () => {
  const tracks = [new Track(), new Track()];
  const controller = new AbortController();
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => ({ getTracks: () => tracks }) } });
  const pending = capture("video", controller.signal, () => controller.abort());
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(tracks.map((t) => t.readyState)).toEqual(["ended", "ended"]);
});

it("uses only the selected input and releases the rest of the stream on disconnect", async () => {
  const tracks = [new Track(), new Track()];
  const controller = new AbortController();
  const getUserMedia = vi.fn(async () => ({ getTracks: () => tracks }));
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  useAudio.setState({ audioinput: "headset" });
  await capture("audio", controller.signal, () => controller.abort());
  expect(getUserMedia).toHaveBeenCalledWith({ audio: { deviceId: { exact: "headset" } } });
  tracks[0].dispatchEvent(new Event("ended"));
  expect(tracks[1].readyState).toBe("ended");
});

it("limits processing to supported microphone constraints and keeps camera choice independent", async () => {
  const controller = new AbortController();
  const getUserMedia = vi.fn(async () => ({ getTracks: () => [new Track()] }));
  const support = { voiceIsolation: true, noiseSuppression: true };
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia, getSupportedConstraints: () => support } });
  useAudio.setState({ audioinput: "mic", videoinput: "cam" });
  setInputProfile("isolation");
  const stop = () => controller.abort();
  await capture("audio", controller.signal, stop);
  expect(getUserMedia).toHaveBeenLastCalledWith({ audio: {
    deviceId: { exact: "mic" }, voiceIsolation: true, noiseSuppression: false,
  } });
  await capture("video", controller.signal, stop);
  expect(getUserMedia).toHaveBeenLastCalledWith({ video: { deviceId: { exact: "cam" } } });
  support.voiceIsolation = false;
  await capture("audio", controller.signal, stop);
  expect(getUserMedia).toHaveBeenLastCalledWith({ audio: { deviceId: { exact: "mic" }, noiseSuppression: true } });
  stop();
});

it("does not enable isolation on a runtime with neither isolation nor suppression", () => {
  vi.stubGlobal("navigator", { mediaDevices: { getSupportedConstraints: () => ({ echoCancellation: true }) } });
  setInputProfile("isolation");
  expect(useAudio.getState().inputProfile).toBe("custom");
});

it("releases the remaining tracks if one device already ended when access was granted", async () => {
  const tracks = [new Track(), new Track()];
  tracks[1].stop();
  const controller = new AbortController();
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => ({ getTracks: () => tracks }) } });
  await expect(capture("audio", controller.signal, () => controller.abort())).rejects.toMatchObject({ name: "NotReadableError" });
  expect(tracks[0].readyState).toBe("ended");
});
