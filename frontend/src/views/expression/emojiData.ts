import emojisRaw from "@/markdown/emoji/emojis.json?raw";
import meta from "./data/emojiMeta.json";
import type { Emoji } from "@/discord/types";
import type { EmojiPack, PackEmoji } from "@/stores/emojiPacks";
import { getEmojis, getGuilds } from "@/stores";
import { useUserSettingsStore, type ProtoJSON } from "@/stores/userSettings";
import { frecencyValue, type FrecencyEntry } from "@/utils/frecency";

export type UnicodeCategory = "people" | "nature" | "food" | "activity" | "travel" | "objects" | "symbols" | "flags";

export type PickerEmoji =
  | { type: "unicode"; index: number; names: string[]; surrogates: string }
  | { type: "custom"; id: string; name: string; animated: boolean; guildId: string; available: boolean; packId?: string; displayName?: string };

const SKIN_TONES = ["\u{1F3FB}", "\u{1F3FC}", "\u{1F3FD}", "\u{1F3FE}", "\u{1F3FF}"];

let all: [string[], string][] | null = null;
function list(): [string[], string][] {
  all ??= JSON.parse(emojisRaw) as [string[], string][];
  return all;
}

function unicodeAt(index: number): PickerEmoji {
  const [names, surrogates] = list()[index];
  return { type: "unicode", index, names, surrogates };
}

export const UNICODE_CATEGORIES = meta.categories.map(([id]) => id as UnicodeCategory);

const byCategory = new Map<UnicodeCategory, PickerEmoji[]>();
export function categoryEmojis(category: UnicodeCategory): PickerEmoji[] {
  let hit = byCategory.get(category);
  if (hit != null) return hit;
  const entry = meta.categories.find(([id]) => id === category);
  hit = [];
  if (entry != null) for (let i = Number(entry[1]); i < Number(entry[2]); i++) hit.push(unicodeAt(i));
  byCategory.set(category, hit);
  return hit;
}

const diversity: Record<string, number[]> = meta.diversity;
const multi = new Set(meta.multi);

const baseIndex = new Map<number, number>();

export function favoriteKey(emoji: PickerEmoji): string {
  if (emoji.type === "custom") return emoji.id;
  if (baseIndex.size === 0) {
    for (const [parent, variants] of Object.entries(diversity)) {
      for (const variant of variants) baseIndex.set(variant, Number(parent));
    }
  }
  return list()[baseIndex.get(emoji.index) ?? emoji.index][0][0];
}

export function favoriteKeys(keys: string[]): Set<string> {
  const favorites = new Set<string>();
  for (const key of keys) {
    const unicode = unicodeByFirstName(key);
    favorites.add(unicode == null ? key : favoriteKey(unicode));
  }
  return favorites;
}

export function resolveEmojis(keys: Iterable<string>, custom: Map<string, PickerEmoji>): PickerEmoji[] {
  const emojis: PickerEmoji[] = [];
  for (const key of keys) {
    const emoji = custom.get(key) ?? unicodeByFirstName(key);
    if (emoji != null) emojis.push(emoji);
  }
  return emojis;
}

export function toneIndex(surrogate: string): number {
  return SKIN_TONES.indexOf(surrogate) + 1;
}

export const DIVERSITY_SURROGATES = ["", ...SKIN_TONES];

export function withTone(emoji: PickerEmoji, tone: number): PickerEmoji {
  if (emoji.type !== "unicode" || tone === 0) return emoji;
  const children = diversity[emoji.index];
  if (children == null) return emoji;
  const child = multi.has(emoji.index) ? children[(tone - 1) * 5 + (tone - 1)] : children[tone - 1];
  return child == null ? emoji : unicodeAt(child);
}

export function emojiName(emoji: PickerEmoji): string {
  return emoji.type === "unicode" ? emoji.names[0] : emoji.displayName ?? emoji.name;
}

export function frecencyKey(emoji: PickerEmoji): string {
  return emoji.type === "unicode" ? emoji.names[0] : emoji.id;
}

export function customEmoji(e: Emoji, guildId: string): PickerEmoji {
  return { type: "custom", id: e.id ?? "", name: e.name ?? "", animated: e.animated === true, guildId, available: e.available !== false };
}

export function packEmoji(item: PackEmoji, packId: string): Extract<PickerEmoji, { type: "custom" }> {
  return { type: "custom", guildId: "", packId, id: item.id, name: item.name, animated: item.animated === true, available: item.available === true };
}

export function includePacks(out: Map<string, PickerEmoji>, packs?: readonly EmojiPack[]) {
  if (!packs?.length) return out;
  const names = new Map<string, number>();
  for (const item of out.values()) if (item.type === "custom") names.set(item.name, (names.get(item.name) ?? 0) + 1);
  for (const pack of packs) if (pack.available) {
    for (const item of pack.emojis) {
      if (!item.available || out.has(item.id)) continue;
      const entry = packEmoji(item, pack.id);
      const n = names.get(item.name) ?? 0;
      if (n) entry.displayName = `${item.name}~${n}`;
      names.set(item.name, n + 1);
      out.set(item.id, entry);
    }
  }
  return out;
}

export function customEmojiById(packs?: readonly EmojiPack[]): Map<string, PickerEmoji> {
  const out = new Map<string, PickerEmoji>();
  for (const g of getGuilds()) for (const e of getEmojis(g.id)) if (e.id != null) out.set(e.id, customEmoji(e, g.id));
  return includePacks(out, packs);
}

const unicodeByName = new Map<string, number>();
export function unicodeByFirstName(name: string): PickerEmoji | undefined {
  if (unicodeByName.size === 0) list().forEach(([names], i) => names.forEach((n) => unicodeByName.has(n) || unicodeByName.set(n, i)));
  const i = unicodeByName.get(name);
  return i == null ? undefined : unicodeAt(i);
}

export function allUnicode(): PickerEmoji[] {
  return UNICODE_CATEGORIES.flatMap((c) => categoryEmojis(c));
}

export function emojiFrecency(): Record<string, FrecencyEntry> {
  const f = useUserSettingsStore.getState().frecency.emojiFrecency;
  const emojis = typeof f === "object" && f != null ? (f as ProtoJSON).emojis : undefined;
  return typeof emojis === "object" && emojis != null ? (emojis as Record<string, FrecencyEntry>) : {};
}

export function frequentlyUsed(history: Record<string, FrecencyEntry>, custom: Map<string, PickerEmoji>, now = Date.now()): PickerEmoji[] {
  return Object.entries(history)
    .map(([key, entry]) => ({ emoji: custom.get(key) ?? unicodeByFirstName(key), value: frecencyValue(entry, now) }))
    .filter((x): x is { emoji: PickerEmoji; value: number } => x.emoji != null && x.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 42)
    .map((x) => x.emoji);
}

const escape = (s: string) => s.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function searchEmojis(query: string, candidates: PickerEmoji[], scoreOf: (key: string) => number | null, limit = 0): PickerEmoji[] {
  const q = query.toLowerCase().replaceAll(/[ _]/g, "");
  const match = new RegExp(escape(q), "i");
  const found = candidates.filter((e) =>
    e.type === "unicode" ? e.names.some((n) => match.test(n.replaceAll("_", ""))) : match.test(emojiName(e).replaceAll("_", "")),
  );
  const lower = query.toLowerCase();
  const prefix = new RegExp(`^${escape(lower)}`, "i");
  const word = new RegExp(`(^|_|[A-Z])${escape(lower)}s?([A-Z]|_|$)`);
  const rank = (e: PickerEmoji) => {
    const name = emojiName(e);
    const n = name.toLowerCase();
    let r = 1 + (n === lower ? 4 : 0) + (word.test(n) || word.test(name) ? 2 : 0) + (prefix.test(name) ? 1 : 0);
    const score = scoreOf(frecencyKey(e));
    if (score != null) r *= Math.max(1, score / 100);
    return r;
  };
  const ranked = found.map((e) => ({ e, r: rank(e), n: emojiName(e) })).sort((a, b) => b.r - a.r || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0));
  const out = ranked.map((x) => x.e);
  return limit > 0 ? out.slice(0, limit) : out;
}

export function quickReactions(limit = 3, packs?: readonly EmojiPack[]): PickerEmoji[] {
  const used = frequentlyUsed(emojiFrecency(), customEmojiById(packs));
  const defaults = ["thumbsup", "heart", "joy", "open_mouth", "cry", "pray"].map(unicodeByFirstName).filter((e) => e != null);
  const keys = new Set(used.map(frecencyKey));
  return [...used, ...defaults.filter((e) => !keys.has(frecencyKey(e)))].slice(0, limit);
}
