import type { SoundboardSound } from "@/discord/types";
import { t } from "@/i18n";
import { DiscordService } from "@/platform/native";
import { emit } from "../dispatcher";
import { getGuildSounds, useSoundboardStore } from "../soundboard";
import { expressionAccess } from "./guildExpressions";
import { api } from "./messages";
import { useAccess } from "../channelAccess";

export type SoundFields = Pick<SoundboardSound, "name" | "volume" | "emoji_id" | "emoji_name">;

export function getSoundboardAccess(guildId: string) {
  const access = expressionAccess(guildId);
  if (!access) return null;
  const { guild, me } = access;
  const sounds = getGuildSounds(guildId);
  const features = guild.premium_features as { additional_sound_slots?: number } | undefined;
  const capacity = Math.max(guild.features.includes("MORE_SOUNDBOARD") ? 200 : 8, 8 + (features?.additional_sound_slots ?? 0));
  return {
    accountId: me.id, capacity, sounds,
    canUpload: access.canUpload && sounds != null && sounds.length < capacity,
    canEdit: (sound: SoundboardSound) => access.canEdit(sound.user_id ?? sound.user?.id),
  };
}

export function useGuildSound(guildId: string, id: string, accountId: string | undefined) {
  const sound = useSoundboardStore((s) => s.sounds.get(guildId))?.find((item) => item.sound_id === id);
  const editable = useAccess(() => {
    const access = getSoundboardAccess(guildId);
    if (sound && access && access.accountId === accountId) return access.canEdit(sound);
  });
  return sound && editable !== undefined ? { sound, editable } : undefined;
}

export async function requestGuildSounds(guildId: string) {
  if (!expressionAccess(guildId)) throw new Error(t("RW4lJz"));
  await DiscordService.gatewaySend(31, { guild_ids: [guildId] });
}

export function validSoundFields(fields: SoundFields) {
  return fields.name.trim().length >= 2 && fields.name.length <= 32 && fields.volume >= 0 && fields.volume <= 1 &&
    !(fields.emoji_id && fields.emoji_name);
}

function editableSound(guildId: string, id: string) {
  const access = getSoundboardAccess(guildId);
  const previous = access?.sounds?.find((s) => s.sound_id === id);
  if (!previous || !access?.canEdit(previous)) throw new Error(t("RW4lJz"));
  return previous;
}

export async function createGuildSound(guildId: string, fields: SoundFields, sound: string) {
  const access = getSoundboardAccess(guildId);
  if (!access?.canUpload) throw new Error(t("fHo+z1"));
  if (!validSoundFields(fields) || !sound.startsWith("data:audio/ogg;base64,")) throw new Error(t("Ka29xq"));
  const { name, volume, emoji_id, emoji_name } = fields;
  const saved = await api<SoundboardSound>("POST", `/guilds/${guildId}/soundboard-sounds`, {
    name, sound, volume, emoji_id: emoji_id ?? undefined, emoji_name: emoji_name ?? undefined,
  });
  if (!saved?.sound_id || saved.guild_id && saved.guild_id !== guildId) throw new Error(t("4sILBU"));
  if (getGuildSounds(guildId) !== access.sounds) return;
  emit("GUILD_SOUNDBOARD_SOUND_CREATE", { ...saved, guild_id: guildId, user_id: saved.user_id ?? saved.user?.id ?? access.accountId });
}

export async function editGuildSound(guildId: string, id: string, fields: SoundFields) {
  const previous = editableSound(guildId, id);
  if (!validSoundFields(fields)) throw new Error(t("Ka29xq"));
  const { name, volume, emoji_id, emoji_name } = fields;
  const saved = await api<SoundboardSound>("PATCH", `/guilds/${guildId}/soundboard-sounds/${id}`, {
    name, volume, emoji_id: emoji_id ?? null, emoji_name: emoji_name ?? null,
  });
  if (saved?.sound_id !== id || saved.guild_id && saved.guild_id !== guildId) throw new Error(t("4sILBU"));
  if (!getGuildSounds(guildId)?.includes(previous)) return;
  emit("GUILD_SOUNDBOARD_SOUND_UPDATE", { ...saved, guild_id: guildId, emoji_id: saved.emoji_id ?? null, emoji_name: saved.emoji_name ?? null });
}

export async function deleteGuildSound(guildId: string, id: string) {
  editableSound(guildId, id);
  await api<void>("DELETE", `/guilds/${guildId}/soundboard-sounds/${id}`);
  emit("GUILD_SOUNDBOARD_SOUND_DELETE", { guild_id: guildId, sound_id: id });
}
