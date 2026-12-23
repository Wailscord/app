import { readJSON, writeJSON } from "@/stores/core";
import { allowedTrait, initialCharacter, suggestedTrait } from "./traits";
import type { Page } from "./flow";
import type { Character, Recap, Trait } from "./types";

const options = Object.keys(initialCharacter()) as Trait[];
const progressKey = (account: string) => `Checkpoint2026Store:${account}`;

interface Progress {
  stage: string;
  selectedCharacterTraits: Partial<Character>;
}

export function resume(account: string, pages: Page[], data: Recap, nitro: boolean) {
  if (data.character) return { index: pages.findIndex(page => page.kind === "summary"), choices: data.character };
  const stored = readJSON<Progress | null>(progressKey(account), null);
  const choices: Partial<Character> = {};
  for (const trait of options) {
    const id = stored?.selectedCharacterTraits?.[trait];
    if (id != null && allowedTrait(trait, id, data.stats, nitro, null)) choices[trait] = id;
  }
  const index = pages.findIndex(p => p.kind === "introduction" && stored?.stage === "introduction" ||
    p.chapter !== undefined && p.chapter !== "summary" && p.chapter === stored?.stage);
  return { index: Math.max(0, index), choices };
}

export function enter(page: Page, choices: Partial<Character>, data: Recap, nitro: boolean): Partial<Character> {
  if (page.kind !== "edit") return choices;
  const trait = page.trait === "finalize" ? "base" : page.trait;
  if (choices[trait] != null) return choices;
  return { ...choices, [trait]: suggestedTrait(trait, data.stats, nitro, data.character) };
}

export function remember(account: string, page: Page, choices: Partial<Character>) {
  const progress: Progress = { stage: page.chapter ?? page.kind, selectedCharacterTraits: choices };
  writeJSON(progressKey(account), progress);
}
