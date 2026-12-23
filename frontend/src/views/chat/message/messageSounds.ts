import type { SoundboardSound } from "@/discord/types";
import { api } from "@/stores/actions/messages";
import { getGuild, isUnavailable } from "@/stores/guild";
import type { ClientMessage } from "@/stores/message";
import { soundId } from "@/stores/soundboard";
import { snowflake } from "@/utils/snowflake";
import { canInsertSoundmoji, getSoundmoji } from "@/views/expression/soundmoji";
import { readEmojiSource, type EmojiSource } from "../emojiSource";

export function messageSound(sounds: unknown, guildId: string, id: string): SoundboardSound | undefined {
  if (!Array.isArray(sounds) || !snowflake(id) || (guildId !== "0" && !snowflake(guildId))) return;
  const sound = sounds.find((item) => soundId(item?.sound_id) === id);
  if (!sound || (sound.guild_id ?? "0") !== guildId || typeof sound.name !== "string" || !sound.name.trim()) return;
  const volume = sound.volume ?? 1;
  if (!Number.isFinite(volume) || volume < 0 || volume > 1) return;
  return { sound_id: id, guild_id: guildId, name: sound.name, volume, emoji_id: soundId(sound.emoji_id),
    emoji_name: typeof sound.emoji_name === "string" ? sound.emoji_name : undefined };
}

export function pendingSound(message: ClientMessage, account: string, guildId: string, id: string) {
  const pending = message.pendingSend;
  if ((message.state !== "SENDING" && message.state !== "SEND_FAILED") || message.author.id !== account || !pending ||
      pending.nonce !== message.id || pending.content !== message.content || message.message_reference?.type === 1) return;
  const sound = getSoundmoji(guildId, id);
  if (sound && canInsertSoundmoji(message.channel_id, sound)) return sound;
}

export type SoundGuild = Extract<EmojiSource, { type: "GUILD" }>;

export async function lookupSoundGuild(sound: SoundboardSound, signal: AbortSignal, current: () => boolean): Promise<SoundGuild | null> {
  const { guild_id: guildId, sound_id: id } = sound;
  const active = () => !signal.aborted && current() && !getGuild(guildId) && !isUnavailable(guildId);
  if (!snowflake(guildId) || !snowflake(id) || !active()) return null;
  const guild = await api<unknown>("GET", `/soundboard-sounds/${id}/guild/${guildId}`, undefined, undefined, undefined, signal);
  if (!active()) return null;
  const source = readEmojiSource({ type: "GUILD", guild });
  return source?.type === "GUILD" && source.id === guildId && source.discoverable ? source : null;
}
