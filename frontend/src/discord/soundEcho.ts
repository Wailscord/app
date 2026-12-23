import type { SoundboardSound } from "./types";
import { snowflake } from "@/utils/snowflake";

export const echoLifetime = 7500;
export const echoLimit = 64;
export const echoRollout = "2026-09-soundboard-echo";

export function namedEffect(data: Record<string, unknown>) {
  const { sound_id: id, name, sound_volume: volume = 1, author_id: author } = data;
  const source = data.source_guild_id ?? "0";
  const soundId = typeof id === "number" && Number.isSafeInteger(id) ? String(id) : id;
  if (!snowflake(soundId) || source !== "0" && !snowflake(source) || author != null && !snowflake(author) ||
      typeof name !== "string" || !name.trim() || name.length > 128 ||
      typeof volume !== "number" || !Number.isFinite(volume) || volume < 0 || volume > 1) return;
  const sound: SoundboardSound = { sound_id: soundId, guild_id: source, name, volume, available: true };
  return sound;
}
