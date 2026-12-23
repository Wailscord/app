import { create } from "zustand";
import { NativeEvents, type CertifiedDevice } from "@/platform/native";
import { on } from "@/stores/dispatcher";
import { useLiveVoice } from "./liveVoice";
import { useAudio } from "./media";

const useCertified = create<{ programs: ReadonlyMap<string, readonly CertifiedDevice[]>; input: string }>(() => ({ programs: new Map(), input: "" }));
on("LOGOUT", () => useCertified.setState({ programs: new Map() }));

export const matchesInput = ({ id, type, model }: CertifiedDevice, label: string) =>
  type === "audioinput" && !!label && (id === label || label.includes(id) || !!model.name && label.includes(model.name));

async function readInput() {
  const { audioinput } = useAudio.getState();
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  const inputs = devices.filter(({ kind }) => kind === "audioinput");
  const chosen = audioinput ? inputs.find(({ deviceId }) => deviceId === audioinput) : inputs.find(({ deviceId }) => deviceId === "default") ?? inputs.at(0);
  useCertified.setState({ input: chosen?.label ?? "" });
}

export function watchCertifiedDevices() {
  const refresh = () => { if (useCertified.getState().programs.size) void readInput(); };
  const stop = [
    NativeEvents.onCertifiedDevices(({ applicationId, devices }) => {
      useCertified.setState(({ programs }) => ({ programs: new Map(programs).set(applicationId, devices) }));
      refresh();
    }),
    useAudio.subscribe((next, previous) => { if (next.audioinput !== previous.audioinput) refresh(); }),
    useLiveVoice.subscribe((next, previous) => { if (next.call?.channelId !== previous.call?.channelId) refresh(); }),
  ];
  navigator.mediaDevices?.addEventListener("devicechange", refresh);
  return () => {
    for (const end of stop) end();
    navigator.mediaDevices?.removeEventListener("devicechange", refresh);
  };
}

export function useHardwareMute(): CertifiedDevice | undefined {
  const { programs, input } = useCertified();
  const listening = useAudio((state) => state.hardwareMuteNotice && !state.muted && !state.deafened);
  if (!listening) return;
  return [...programs.values()].flat().find((device) => device.hardware_mute && matchesInput(device, input));
}
