import { describe, expect, it } from "vitest";
import type { SoundboardSound } from "@/discord/types";
import { wheelHit, wheelSounds } from "./wheelSounds";

function sound(guild_id: string, sound_id: string, available = true): SoundboardSound {
  return { guild_id, sound_id, name: sound_id, volume: .5, available };
}

describe("held soundboard", () => {
  it("puts favorites first across servers without reordering their catalogs", () => {
    const home = [sound("100", "1000000000000000001"), sound("100", "9"), sound("100", "1000000000000000000")];
    const other = [sound("200", "7"), sound("200", "6", false), sound("200", "8")];
    const defaults = [sound("0", "3"), sound("0", "5")];
    const favorites = new Set(["5", "6", "7", "9", "1000000000000000000", "1000000000000000001"]);
    const list = wheelSounds([{ id: "100", title: "Local", sounds: home }, { id: "200", title: "External", sounds: other },
      { id: "0", title: "Defaults", sounds: defaults }], favorites);
    expect(list.map((s) => s.sound_id)).toEqual(["9", "1000000000000000000", "1000000000000000001", "7", "5", "8", "3"]);
    expect(home.map((s) => s.sound_id)).toEqual(["1000000000000000001", "9", "1000000000000000000"]);
  });

  it("cancels near the center and projects short direction gestures onto the eight unequal tiles", () => {
    expect(wheelHit(0, 0)).toBe(-1);
    expect(wheelHit(32, 0)).toBe(-1);
    expect(wheelHit(-22, 23)).toBe(-1);
    for (const [x, y, slot] of [[0, -33, 0], [60, -64, 1], [800, 0, 2], [60, 31, 3], [0, 100, 4],
      [-80, 57, 5], [-80, 0, 6], [-41, -41, 7], [47, -93, 0], [50, -93, 1], [100, 40, 3]]) {
      expect(wheelHit(x, y), `${x}, ${y}`).toBe(slot);
    }
  });
});
