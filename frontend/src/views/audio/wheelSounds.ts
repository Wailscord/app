import type { SoundboardSound } from "@/discord/types";
import { compareIds } from "@/utils/snowflake";
import type { SoundGroup } from "./soundLibrary";

export function wheelSounds(groups: SoundGroup[], favorites: ReadonlySet<string>) {
  const first: SoundboardSound[] = [], rest: SoundboardSound[] = [];
  for (const { sounds } of groups) {
    for (const sound of sounds.toSorted((a, b) => compareIds(a.sound_id, b.sound_id))) {
      if (sound.available !== false) (favorites.has(sound.sound_id) ? first : rest).push(sound);
    }
  }
  return first.length ? first.concat(rest) : rest;
}

export const wheelSize = 324;
const center = wheelSize / 2;
const width = 96, height = 52;
const near = wheelSize * .05, inset = wheelSize * .2;
const far = wheelSize - near - width;
const bottom = wheelSize - inset - height;
export const wheelSlots = [
  [center - width / 2, near], [far, inset], [wheelSize - width, center - height / 2], [far, bottom],
  [center - width / 2, wheelSize - near - height], [near, bottom], [0, center - height / 2], [near, inset],
].map(([left, top]) => ({ left, top, width, height }));

export function wheelHit(x: number, y: number) {
  if (x * x + y * y <= (wheelSize / 10) ** 2) return -1;
  for (let i = 0; i < wheelSlots.length; i++) {
    const { left, top } = wheelSlots[i];
    const x0 = left - center, y0 = top - center;
    const x1 = x0 + width, y1 = y0 + height;
    const enter = Math.max(0, (x < 0 ? x1 : x0) / x, (y < 0 ? y1 : y0) / y);
    const exit = Math.min((x < 0 ? x0 : x1) / x, (y < 0 ? y0 : y1) / y);
    if (enter <= exit) return i;
  }
  return -1;
}
