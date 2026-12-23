import { afterEach, expect, it, vi } from "vitest";
import { setDeviceSuggestions, useDeviceSuggestions, watchDeviceSuggestions, watchDeviceSwitch, type DeviceOffer } from "./deviceSuggestions";
import { useAudio } from "./media";

function endpoint(deviceId: string, label: string, kind: MediaDeviceKind = "audioinput", groupId = deviceId) {
  return { deviceId, kind, label, groupId, toJSON: () => ({ deviceId, kind, label, groupId }) };
}
const builtin = [endpoint("mic", "Mic"), endpoint("speaker", "Speaker", "audiooutput")];
const headset = [endpoint("usb", "USB"), endpoint("phones", "USB", "audiooutput")];
const dock = endpoint("dock", "Dock", "audiooutput");

const dispose: Array<() => void> = [];
afterEach(() => {
  for (const stop of dispose.splice(0)) stop();
  useAudio.setState(useAudio.getInitialState());
  useDeviceSuggestions.setState(useDeviceSuggestions.getInitialState());
  vi.unstubAllGlobals();
});

async function watch(inline = true, initial = builtin, output = true) {
  vi.stubGlobal("AudioContext", output ? class { setSinkId() {} } : undefined);
  let connected = true;
  let list = initial;
  let offer: DeviceOffer | undefined;
  const enumerate = vi.fn(async () => list);
  const media = Object.assign(new EventTarget(), { enumerateDevices: enumerate, getUserMedia: vi.fn() });
  const stop = watchDeviceSuggestions(media, inline, () => connected, next => { offer = next; });
  dispose.push(stop);
  await Promise.resolve();
  return {
    stop, enumerate, media, get offer() { return offer; },
    disconnect() { connected = false; },
    async update(devices: MediaDeviceInfo[]) {
      list = devices;
      media.dispatchEvent(new Event("devicechange"));
      await Promise.resolve();
      return offer;
    },
  };
}

it.each(["both", "audioinput", "audiooutput"] as const)("changes only the approved %s route and never starts a muted mic", async mode => {
  useAudio.setState({ muted: true, deafened: true });
  const r = await watch();
  expect(r.offer).toBeUndefined();
  const offer = await r.update([...builtin, ...headset]);
  if (!offer) throw Error("No headset prompt");
  expect(offer.devices).toEqual([{ name: "USB", audioinput: "usb", audiooutput: "phones" }]);
  expect(useAudio.getState()).toMatchObject({ audioinput: "", audiooutput: "" });
  const changes = vi.fn();
  dispose.push(useAudio.subscribe(changes));
  await offer.select(offer.devices[0], mode);
  expect(r.offer).toBeUndefined();
  expect(changes).toHaveBeenCalledTimes(1);
  expect(useAudio.getState()).toMatchObject({ muted: true, deafened: true,
    audioinput: mode === "audiooutput" ? "" : "usb", audiooutput: mode === "audioinput" ? "" : "phones" });
  expect(r.media.getUserMedia).not.toHaveBeenCalled();
});

it("combines additions, not existing devices that share the same name", async () => {
  const r = await watch();
  const mic = await r.update([...builtin, headset[0]]);
  mic?.dismiss();
  expect((await r.update([...builtin, dock, ...headset]))?.devices).toEqual([
    { name: "Dock", audiooutput: "dock" }, { name: "USB", audiooutput: "phones" },
  ]);
  expect(await r.update([...builtin, ...headset])).toBeUndefined();
  expect(await r.update([...builtin, ...headset, endpoint("hdmi", "DisplayPort 1", "audiooutput"), dock])).toBeUndefined();
});

it("filters ignored names across calls and handles identical names safely, even on the prototype", async () => {
  const unusual = endpoint("usb", "__proto__");
  const r = await watch(false);
  const modal = await r.update([...builtin, unusual, dock]);
  if (!modal) throw Error("No microphone prompt");
  expect(modal.devices).toEqual([{ name: "__proto__", audioinput: "usb" }]);
  modal.ignore(modal.devices[0]);
  r.stop();
  const next = await watch(false);
  expect(await next.update([...builtin, unusual, dock])).toBeUndefined();
  next.stop();
  const banner = await watch();
  expect((await banner.update([...builtin, unusual, dock]))?.devices).toEqual([{ name: "Dock", audiooutput: "dock" }]);
});

it("suppresses a permission reveal, unsupported outputs, hidden or aliased devices and system default changes", async () => {
  const r = await watch(true, [endpoint("", "")], false);
  expect(await r.update(builtin)).toBeUndefined();
  expect(await r.update([...builtin, dock, endpoint("communications", "Office")])).toBeUndefined();
  expect(await r.update([endpoint("default", "Default - USB", "audioinput", "usb"), ...builtin, ...headset])).toBeUndefined();
  expect(r.media.getUserMedia).not.toHaveBeenCalled();
});

it("ignores an already selected label but still offers a different device when both defaults are pinned", async () => {
  useAudio.setState({ audioinput: "mic", audiooutput: "speaker" });
  const r = await watch();
  expect(await r.update([...builtin, endpoint("mic2", "Speaker")])).toBeUndefined();
  expect((await r.update([...headset, ...builtin]))?.devices).toEqual([{ name: "USB", audioinput: "usb", audiooutput: "phones" }]);
});

it.each(["disabled", "dismissed", "unplugged", "replaced", "manual", "disconnected", "unmounted", "outdated", "failed"])("rejects a %s switch between approval and enumeration", async reason => {
  const r = await watch();
  const list = [...builtin, ...headset];
  const offer = await r.update(list);
  if (!offer) throw Error("No headset prompt");
  r.enumerate.mockImplementationOnce(async () => {
    await Promise.resolve();
    if (reason === "failed") throw new Error("unavailable");
    return list;
  });
  const applied = offer.select(offer.devices[0], "both");
  switch (reason) {
    case "disabled": setDeviceSuggestions(false); break;
    case "dismissed": offer.dismiss(); break;
    case "manual": useAudio.setState({ audiooutput: "speaker" }); break;
    case "disconnected": r.disconnect(); break;
    case "unmounted": r.stop(); break;
    case "outdated": await r.update(list); break;
    case "unplugged": list.pop(); break;
    case "replaced": list[2] = endpoint("other", "USB"); break;
  }
  await applied;
  expect(useAudio.getState()).toMatchObject({ audioinput: "", audiooutput: reason === "manual" ? "speaker" : "" });
});

it("names a device that took over, but not one that was chosen", async () => {
  vi.stubGlobal("AudioContext", class { setSinkId() {} });
  let list = [...builtin];
  const media = Object.assign(new EventTarget(), { enumerateDevices: async () => list, getUserMedia: vi.fn() });
  const show = vi.fn();
  dispose.push(watchDeviceSwitch(media, show));
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  await settle();
  const change = async (devices: MediaDeviceInfo[]) => {
    list = devices;
    media.dispatchEvent(new Event("devicechange"));
    await settle();
  };
  await change([...headset, ...builtin]);
  expect(show.mock.calls).toEqual([["audioinput", "USB"], ["audiooutput", "USB"]]);
  show.mockClear();
  useAudio.setState({ audioinput: "mic" });
  await change([...headset, ...builtin]);
  await change([...headset, builtin[0]]);
  expect(show).not.toHaveBeenCalled();
});
