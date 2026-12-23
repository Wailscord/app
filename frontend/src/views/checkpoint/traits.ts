import { catalog, type Rarity } from "./catalog";
import type { Character, Stats, Trait } from "./types";

const traits: Trait[] = ["base", "shoes", "outfit", "face", "hat", "wearable", "aura"];
export const minimumPercentile = { common: 0, rare: 70, epic: 80, ultra: 95 };
const rank: Record<Rarity, number> = { default: 0, common: 1, rare: 2, epic: 3, ultra: 4, nitro: 5 };

export function initialCharacter(): Character {
  return { base: 1, shoes: 0, outfit: 0, face: 1, hat: 0, wearable: 0, aura: 0 };
}

function hasNone(trait: Trait): boolean {
  return trait !== "base" && trait !== "face";
}

function validId(trait: Trait, id: unknown): id is number {
  return typeof id === "number" && Number.isInteger(id) && Object.hasOwn(catalog, trait)
    && (id === 0 ? hasNone(trait) : Object.hasOwn(catalog[trait], id));
}

export function validCharacter(value: unknown): value is Character {
  if (value === null || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== traits.length) return false;
  return traits.every(trait => Object.hasOwn(value, trait) && validId(trait, (value as Partial<Character>)[trait]));
}

export function traitPercentile(trait: Trait, stats: Stats | null) {
  switch (trait) {
    case "base": return null;
    case "face": return stats?.voice.total_voice_minutes_percentile;
    case "outfit": return stats?.messages.num_messages_sent_percentile;
    case "hat": return stats?.guilds.guilds[0]?.num_days_interacted_percentile;
    case "shoes": return stats?.emojis.num_emojis_sent_percentile;
    case "wearable": return stats?.games.total_games_played_percentile;
    case "aura": return stats?.games.total_days_played_percentile;
  }
}

export function allowedTrait(trait: Trait, id: number, stats: Stats | null, hasNitro: boolean, saved: Character | null): boolean {
  if (!validId(trait, id)) return false;
  if (id === 0 || saved?.[trait] === id) return true;
  const { rarity } = catalog[trait][id];
  if (rarity === "default") return true;
  if (rarity === "nitro") return hasNitro;
  const percentile = traitPercentile(trait, stats);
  return percentile != null && percentile >= minimumPercentile[rarity] && percentile <= 100;
}

export function blockedTrait(value: Character, stats: Stats | null, hasNitro: boolean, saved: Character | null): Trait | undefined {
  return traits.find(trait => !allowedTrait(trait, value[trait], stats, hasNitro, saved));
}

export function outfitFamily(id: number): number {
  return catalog.outfit[id]?.outfit ?? id;
}

function orderedOptions(trait: Trait): number[] {
  const items = catalog[trait];
  const ids = Object.keys(items).map(Number).filter(id => items[id].outfit == null);
  ids.sort((a, b) => rank[items[a].rarity] - rank[items[b].rarity]);
  if (hasNone(trait)) ids.push(0);
  return ids;
}

export const optionIds = Object.fromEntries(traits.map(trait => [trait, orderedOptions(trait)])) as Record<Trait, number[]>;
export const colorways: Record<number, number[]> = {};
for (const key of Object.keys(catalog.outfit)) {
  const id = Number(key);
  (colorways[outfitFamily(id)] ??= []).push(id);
}

export function suggestedTrait(trait: Trait, stats: Stats | null, hasNitro: boolean, saved: Character | null): number {
  const ids = optionIds[trait];
  let chosen = 0;
  let count = 0;
  for (let i = ids.length - 1; i >= 0; i--) {
    const id = ids[i];
    if (id === 0 || catalog[trait][id].rarity === "nitro") continue;
    if (chosen && catalog[trait][id].rarity !== catalog[trait][chosen].rarity) break;
    if (!allowedTrait(trait, id, stats, hasNitro, saved)) continue;
    count++;
    if (count === 1 || Math.random() < 1 / count) chosen = id;
  }
  return chosen;
}
