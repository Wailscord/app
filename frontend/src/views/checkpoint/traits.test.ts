import { expect, test } from "vitest";
import { allowedTrait, blockedTrait, initialCharacter, suggestedTrait, validCharacter } from "./traits";
import type { Stats } from "./types";

function stats(): Stats {
  return {
    voice: { total_voice_minutes: 20, total_voice_minutes_percentile: 0 },
    messages: { num_messages_sent: 100, num_messages_sent_percentile: 79.99 },
    guilds: { guilds: [{ guild: { id: "1", name: "Server" }, num_messages_sent: 10, num_voice_minutes: 0,
      num_days_interacted: 10, num_days_interacted_percentile: 70 }] },
    emojis: { emojis: [], num_emojis_sent: 50, num_emojis_sent_percentile: 80 },
    games: { games: [], total_games_played: 4, total_games_played_percentile: 94.99,
      total_days_played: 100, total_days_played_percentile: 95 },
    users: [], power: { power_level: 1 },
  };
}

test("only complete canonical characters may be sent back, including explicit empty slots", () => {
  const initial = initialCharacter();
  expect(validCharacter(initial)).toBe(true);
  expect(blockedTrait(initial, null, false, null)).toBeUndefined();
  expect(validCharacter({ ...initial, base: 15, face: 15, outfit: 70, shoes: 14, wearable: 14, hat: 14, aura: 14 })).toBe(true);
  for (const patch of [{ base: 0 }, { face: 0 }, { hat: -1 }, { outfit: 71 }, { shoes: 15 }, { wearable: 2.5 },
    { face: "1" }, { base: Infinity }, { aura: null }, { extra: 1 }]) {
    expect(validCharacter({ ...initial, ...patch })).toBe(false);
  }
  const { outfit, ...partial } = initial;
  expect(validCharacter(partial)).toBe(false);
  expect(validCharacter(Object.assign(Object.create({ outfit }), partial))).toBe(false);
  expect(allowedTrait("outfit", 71, null, true, { ...initial, outfit: 71 })).toBe(false);
});

test("each trait uses its own percentile, including zero and the exact rank thresholds", () => {
  const s = stats();
  expect(allowedTrait("face", 6, s, false, null)).toBe(true);
  expect(allowedTrait("face", 6, null, true, null)).toBe(false);
  expect(allowedTrait("outfit", 19, s, false, null)).toBe(false);
  expect(allowedTrait("hat", 1, s, false, null)).toBe(true);
  expect(allowedTrait("shoes", 10, s, false, null)).toBe(true);
  expect(allowedTrait("wearable", 11, s, false, null)).toBe(false);
  expect(allowedTrait("aura", 12, s, false, null)).toBe(true);
  s.guilds.guilds = [];
  expect(allowedTrait("hat", 6, s, false, null)).toBe(false);
  s.messages.num_messages_sent_percentile = 80;
  expect(allowedTrait("outfit", 19, s, false, null)).toBe(true);
});

test("a saved Nitro colorway stays wearable without granting its family or other slots", () => {
  const saved = { ...initialCharacter(), outfit: 66, hat: 10 };
  expect(blockedTrait(saved, null, false, saved)).toBeUndefined();
  expect(allowedTrait("outfit", 13, null, false, saved)).toBe(false);
  expect(allowedTrait("outfit", 65, null, false, saved)).toBe(false);
  expect(allowedTrait("outfit", 65, null, true, saved)).toBe(true);
  expect(allowedTrait("hat", 11, null, true, saved)).toBe(false);
  expect(blockedTrait({ ...saved, shoes: 13, face: 15 }, null, false, saved)).toBe("shoes");
  expect(blockedTrait({ ...saved, shoes: 13, face: 15 }, null, true, saved)).toBeUndefined();
});

test("first visits suggest the highest earned rank, excluding Nitro and recolors", () => {
  const s = stats();
  expect([7, 8]).toContain(suggestedTrait("outfit", s, true, null));
  expect([11, 12]).toContain(suggestedTrait("aura", s, true, null));
  expect([2, 3, 5, 8]).toContain(suggestedTrait("hat", null, false, null));
});
