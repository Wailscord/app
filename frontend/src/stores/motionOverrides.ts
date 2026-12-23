import { readJSON, writeJSON } from "./core";

export type MotionSetting = "gifAutoPlay" | "animateEmoji" | "animateStickers";

const key = "UserSettingsOverridesStore";
const values = { gifAutoPlay: false, animateEmoji: false, animateStickers: 1 } as const;
let covered: MotionSetting[] = readJSON<MotionSetting[]>(key, []);
let gameActive = false;

function save(next: MotionSetting[]) {
  covered = next;
  writeJSON(key, next);
}

export function isMotionOverridden(name: MotionSetting): boolean {
  return covered.includes(name);
}

export function motionOverride<K extends MotionSetting>(name: K): (typeof values)[K] | undefined {
  return gameActive || isMotionOverridden(name) ? values[name] : undefined;
}

export function setGameActive(on: boolean): boolean {
  const changed = on !== gameActive;
  gameActive = on;
  return changed;
}
export const pausedByGame = (name: MotionSetting) => gameActive && !isMotionOverridden(name);

export function coverMotionSettings(on: boolean): void {
  save(on ? ["gifAutoPlay", "animateEmoji", "animateStickers"] : []);
}

export function uncoverMotionSetting(name: MotionSetting): boolean {
  if (!isMotionOverridden(name)) return false;
  save(covered.filter((other) => other !== name));
  return true;
}
