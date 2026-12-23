import { create } from "zustand";
import { readJSON, writeJSON } from "@/stores/core";
import { getCurrentUserId } from "@/stores/user";

const rates = [0.75, 1, 1.5, 2];
const key = "MediaPlaybackStore:voice";
const initial = readJSON(key, 1);
export const useVoiceRate = create(() => rates.includes(initial) ? initial : 1);

export function cycleVoiceRate() {
  const next = rates[(rates.indexOf(useVoiceRate.getState()) + 1) % rates.length];
  useVoiceRate.setState(next);
  writeJSON(key, next);
}

export function voiceHistory(id: string | undefined, duration: number) {
  const account = getCurrentUserId();
  if (!id || !account || !(duration > 0)) return;
  const key = `MediaPlaybackStore:voice:${account}`;
  const read = () => readJSON<[string, number][]>(key, []);
  const resumable = (position: number) => position > 0.5 && position < duration * 0.95;
  const start = read().find(row => row[0] === id)?.[1] ?? 0;
  let saved = start;
  return {
    initial: resumable(start) ? start : 0,
    save(position: number) {
      const next = resumable(position) ? position : 0;
      if (next === saved || getCurrentUserId() !== account) return;
      saved = next;
      const entries = read().filter(row => row[0] !== id);
      if (next) entries.unshift([id, next]);
      writeJSON(key, entries.slice(0, 25));
    },
  };
}
