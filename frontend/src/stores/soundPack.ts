import { create } from "zustand";
import { murmurhash3 } from "@/utils/murmurhash";
import { readJSON, writeJSON } from "./core";
import { getUserExperimentBucket, useExperimentStore } from "./experiments";
import type { SOUND_FILES } from "./notifications";

const experiment = "2026-11-holiday-ringtone";
const assignment = murmurhash3(experiment);
const start = 1_797_267_600_000, end = 1_799_082_000_000;
const storage = "SoundpackStore";
const winter: Partial<typeof SOUND_FILES> = {
  call_calling: "a07935fe464c324c.mp3",
  call_ringing: "a4e89378c6268428.mp3",
  deafen: "70fe5e248588bb13.mp3",
  disconnect: "600991ad4560f288.mp3",
  mute: "81034fa14558e50f.mp3",
  undeafen: "5b518eba0a73ec4a.mp3",
  unmute: "b2c49178b1a4e3d9.mp3",
  user_join: "b766ee70384a56ce.mp3",
  user_leave: "cf2c36fde50eb05d.mp3",
};

export const useSoundPack = create(() => ({ available: false, enabled: false }));

export function setWinterSounds(enabled: boolean) {
  if (!useSoundPack.getState().available) return;
  writeJSON(storage, { soundpack: enabled ? "winter_holiday" : "classic", lastSoundpackExperimentId: experiment });
  useSoundPack.setState({ enabled });
}

export function seasonalSound(name: keyof typeof SOUND_FILES) {
  return useSoundPack.getState().enabled ? winter[name] : undefined;
}

export function watchSoundPack() {
  let assignments: ReturnType<typeof useExperimentStore.getState>["user"] | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function update() {
    clearTimeout(timer);
    const now = Date.now();
    const { loaded, user } = useExperimentStore.getState();
    assignments = user;
    const assigned = loaded && getUserExperimentBucket(assignment) === 1;
    const available = assigned && now >= start && now <= end;
    if (assigned && now <= end) timer = setTimeout(update, Math.min(2_147_483_647, (now < start ? start : end + 1) - now));
    const saved = readJSON<{ soundpack?: string; lastSoundpackExperimentId?: string }>(storage, {});
    const active = saved.soundpack === "winter_holiday";
    const enabled = available && (active || saved.lastSoundpackExperimentId !== experiment);
    if (loaded && enabled !== active) {
      writeJSON(storage, { soundpack: enabled ? "winter_holiday" : "classic", lastSoundpackExperimentId: enabled ? experiment : null });
    }
    const current = useSoundPack.getState();
    if (current.available !== available || current.enabled !== enabled) useSoundPack.setState({ available, enabled });
  }
  update();
  const off = useExperimentStore.subscribe(next => {
    if (next.user !== assignments) update();
  });
  return () => {
    clearTimeout(timer);
    off();
  };
}
