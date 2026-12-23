import { surrogateToName } from "@/markdown/emoji";
import { snowflake } from "@/utils/snowflake";
import { hasNitroPerk } from "./nitroPerk";
import type { User } from "./types";

export const typingExperiment = "2026-12-custom-typing-indicator-desktop";
export const extraTypingPresets = "2026-11-cti-new-presets";
export const canStyleTyping = (user: User | undefined) => hasNitroPerk(user, 34);

export type TypingEmoji = { unicode_emoji: string } | { custom_emoji_id: string; animated?: boolean };
export interface TypingStyle { emojis: TypingEmoji[]; animation: number; typing_suggestion: number }
export const defaultTypingStyle: TypingStyle = { emojis: [], animation: 0, typing_suggestion: 0 };

function slot(value: unknown): TypingEmoji | undefined {
  if (!value || typeof value !== "object") return;
  if ("custom_emoji_id" in value) {
    if (!snowflake(value.custom_emoji_id) || "unicode_emoji" in value) return;
    return { custom_emoji_id: value.custom_emoji_id, animated: "animated" in value && value.animated === true };
  }
  if ("unicode_emoji" in value && typeof value.unicode_emoji === "string" && surrogateToName(value.unicode_emoji)) {
    return { unicode_emoji: value.unicode_emoji };
  }
}

export function readTypingStyle(raw: unknown): TypingStyle | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = raw as Partial<TypingStyle>;
  const emojis: TypingEmoji[] = [];
  if (Array.isArray(value.emojis) && value.emojis.length === 3) {
    for (const rawSlot of value.emojis) {
      const emoji = slot(rawSlot);
      if (!emoji) { emojis.length = 0; break; }
      emojis.push(emoji);
    }
  }
  const { animation = 0, typing_suggestion: suggestion = 0 } = value;
  const text = Number.isInteger(suggestion) && suggestion >= 0 && suggestion <= 12 ? suggestion : 0;
  if (!emojis.length && !text) return null;
  return { emojis, typing_suggestion: text,
    animation: emojis.length && Number.isInteger(animation) && animation >= 0 && animation <= 3 ? animation : 0 };
}

export function typingStyleBody(value: TypingStyle | null): TypingStyle | null {
  if (value === null) return null;
  const parsed = readTypingStyle(value) ?? defaultTypingStyle;
  if (!Array.isArray(value.emojis) || parsed.emojis.length !== value.emojis.length || parsed.animation !== value.animation ||
    parsed.typing_suggestion !== value.typing_suggestion) throw new Error("Invalid typing indicator style.");
  if (parsed === defaultTypingStyle) return null;
  const emojis = parsed.emojis.map((item) => "custom_emoji_id" in item ? { custom_emoji_id: item.custom_emoji_id } : item);
  return { ...parsed, emojis };
}

export function sameTypingStyle(left: TypingStyle | null, right: TypingStyle | null): boolean {
  const a = left ?? defaultTypingStyle, b = right ?? defaultTypingStyle;
  return a.typing_suggestion === b.typing_suggestion && a.animation === b.animation && a.emojis.length === b.emojis.length &&
    a.emojis.every((item, index) => {
      const other = b.emojis[index];
      return "unicode_emoji" in item ? "unicode_emoji" in other && item.unicode_emoji === other.unicode_emoji :
        "custom_emoji_id" in other && item.custom_emoji_id === other.custom_emoji_id;
    });
}
