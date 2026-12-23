import { create } from "zustand";
import { persist } from "zustand/middleware";
import { canRouteOutput, useAudio } from "./media";

interface Preferences {
  neverShowModal: boolean;
  ignoredDevices: Record<string, boolean>;
}

export const useDeviceSuggestions = create<Preferences>()(persist<Preferences>(() => ({
  neverShowModal: false, ignoredDevices: {},
}), { name: "ConnectedDeviceStore" }));

export function setDeviceSuggestions(enabled: boolean) {
  useDeviceSuggestions.setState({ neverShowModal: !enabled });
}

const kinds = ["audioinput", "audiooutput"] as const;
type Kind = typeof kinds[number];
export type SwitchMode = Kind | "both";
type Device = { name: string } & Partial<Record<Kind, string>>;
export interface DeviceOffer {
  devices: Device[];
  dismiss(): void;
  ignore(device: Device): void;
  select(device: Device, mode: SwitchMode): Promise<void>;
}

function endpoints(list: MediaDeviceInfo[], kind: Kind, supported: boolean) {
  const devices = new Map<string, string>();
  let first: MediaDeviceInfo | undefined;
  let alias: MediaDeviceInfo | undefined;
  let masked = false;
  if (supported) for (const device of list) {
    if (device.kind !== kind || device.deviceId === "communications") continue;
    if (!device.label.trim() || !device.deviceId) { masked = true; continue; }
    if (device.deviceId === "default") { alias = device; continue; }
    first ??= device;
    devices.set(device.label, device.deviceId);
  }
  const system = alias?.groupId || alias?.label || first?.deviceId;
  const selected = useAudio.getState()[kind];
  let current = first?.label;
  if (selected) current = list.find(d => d.kind === kind && d.deviceId === selected)?.label;
  else if (alias) {
    const group = alias.groupId;
    const endpoint = group && list.find(d => d.kind === kind && d.groupId === group && devices.get(d.label) === d.deviceId);
    current = endpoint ? endpoint.label : alias.label.replace(/^Default - /, "");
  }
  return { devices, system, current, masked };
}

type DeviceEvents = EventTarget & Pick<MediaDevices, "getUserMedia" | "enumerateDevices">;
function inventory(media: DeviceEvents, list: MediaDeviceInfo[]) {
  return {
    audioinput: endpoints(list, "audioinput", !!media.getUserMedia),
    audiooutput: endpoints(list, "audiooutput", canRouteOutput()),
  };
}
type Inventory = ReturnType<typeof inventory>;

function changed(before: Inventory, after: Inventory, pending: Device[]) {
  let reset = false;
  const selected = useAudio.getState();
  for (const kind of kinds) {
    const old = before[kind], next = after[kind];
    if (old.masked !== next.masked || (!selected[kind] && old.system && old.system !== next.system)) return [];
    for (const [name, id] of old.devices) if (next.devices.get(name) !== id) reset = true;
  }
  const result = reset ? [] : pending.slice();
  for (const kind of kinds) {
    for (const [name, id] of after[kind].devices) {
      if (before[kind].devices.has(name)) continue;
      if (name.includes("DisplayPort") || name === after.audioinput.current || name === after.audiooutput.current) return [];
      const index = result.findIndex(d => d.name === name);
      if (index < 0) result.push({ name, [kind]: id });
      else result[index] = { ...result[index], [kind]: id };
    }
  }
  return result;
}

export function watchDeviceSuggestions(media: DeviceEvents, inline: boolean, active: () => boolean,
  show: (offer?: DeviceOffer) => void) {
  let previous: Inventory | undefined;
  let pending: Device[] = [];
  let offer: DeviceOffer | undefined;
  let revision = 0;
  let closed = false;
  const live = () => !closed && !useDeviceSuggestions.getState().neverShowModal && active();

  function clear() {
    pending = [];
    if (!offer) return;
    offer = undefined;
    show();
  }

  function publish(devices: Device[]) {
    if (devices.length === pending.length && devices.every((d, i) => d === pending[i])) return;
    pending = devices;
    const { ignoredDevices } = useDeviceSuggestions.getState();
    const choices = (inline ? devices : devices.slice(0, 1)).filter(d => !Object.hasOwn(ignoredDevices, d.name));
    if (!choices.length) { clear(); return; }
    const next: DeviceOffer = {
      devices: choices,
      dismiss() { if (offer === next) clear(); },
      ignore(device) {
        if (offer !== next || !live() || !choices.includes(device)) return;
        clear();
        useDeviceSuggestions.setState({ ignoredDevices: { ...ignoredDevices, [device.name]: true } });
      },
      async select(device, mode) {
        if (offer !== next || !live() || !choices.includes(device)) return;
        const confirmed = await refresh();
        if (confirmed !== revision || offer !== next || !live()) return;
        clear();
        const ids: Partial<Record<Kind, string>> = {};
        for (const kind of kinds) {
          if (mode !== "both" && mode !== kind) continue;
          if (!device[kind]) return;
          ids[kind] = device[kind];
        }
        useAudio.setState(ids);
      },
    };
    offer = next;
    show(offer);
  }

  async function refresh() {
    const request = ++revision;
    let list: MediaDeviceInfo[];
    try { list = await media.enumerateDevices(); }
    catch {
      if (request === revision && !closed) { previous = undefined; clear(); }
      return;
    }
    if (request !== revision || !live()) return;
    const current = inventory(media, list);
    if (previous) publish(changed(previous, current, pending));
    previous = current;
    return request;
  }

  const off = useAudio.subscribe((next, old) => {
    if (next.audioinput !== old.audioinput || next.audiooutput !== old.audiooutput) clear();
  });
  media.addEventListener("devicechange", refresh);
  void refresh();
  return () => {
    closed = true;
    off();
    media.removeEventListener("devicechange", refresh);
  };
}

export function watchDeviceSwitch(media: DeviceEvents, show: (kind: Kind, name: string) => void) {
  let previous: Inventory | undefined;
  let revision = 0;
  let choice = useAudio.getState();
  async function refresh() {
    const request = ++revision;
    const list = await media.enumerateDevices().catch(() => undefined);
    if (request !== revision) return;
    const before = previous, chosen = choice;
    previous = list && inventory(media, list);
    choice = useAudio.getState();
    if (!before || !previous) return;
    for (const kind of kinds) {
      const old = before[kind], next = previous[kind];
      if (chosen[kind] === choice[kind] && !old.masked && !next.masked && old.current && next.current && old.current !== next.current) show(kind, next.current);
    }
  }
  const off = useAudio.subscribe((next, old) => {
    if (kinds.some((kind) => next[kind] !== old[kind])) void refresh();
  });
  media.addEventListener("devicechange", refresh);
  void refresh();
  return () => {
    revision++;
    off();
    media.removeEventListener("devicechange", refresh);
  };
}
