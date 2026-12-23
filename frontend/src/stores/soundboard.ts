import type { SoundboardSound } from "@/discord/types";
import { expressionAccess } from "./actions/guildExpressions";
import { canViewGuildContent } from "./channelAccess";
import { snowflake } from "@/utils/snowflake";
import { getGuild } from "./guild";
import { getMember } from "./member";
import { afterBatch, defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { getCurrentUserId } from "./user";

export const useSoundboardStore = defineStore(() => ({ v: 0, sounds: new Map<string, SoundboardSound[]>() }));

export function getGuildSounds(guildId: string) {
  return useSoundboardStore.getState().sounds.get(guildId);
}

function publish(id: string, sounds: SoundboardSound[]) {
  useSoundboardStore.getState().sounds.set(id, sounds);
  touch(useSoundboardStore);
}

function forgetSounds(id: string) {
  if (useSoundboardStore.getState().sounds.delete(id)) touch(useSoundboardStore);
}

export function soundId(value: unknown) {
  const id = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
  return snowflake(id) ? id : undefined;
}

let pickerGuilds = new Map<string, number>();

export function canBrowseGuildSounds(id: string) {
  const member = getMember(id, getCurrentUserId());
  return !!member && !member.pending && getGuild(id)?.joined_at !== null && canViewGuildContent(id);
}

function canReadSounds(id: string) {
  return (pickerGuilds.has(id) && canBrowseGuildSounds(id)) || !!expressionAccess(id);
}

function reconcileSounds() {
  for (const id of useSoundboardStore.getState().sounds.keys()) {
    if (!canReadSounds(id)) forgetSounds(id);
  }
}

export function watchPickerSounds(ids: string[]) {
  const scope = pickerGuilds;
  for (const id of ids) scope.set(id, (scope.get(id) ?? 0) + 1);
  let watching = true;
  return () => {
    if (!watching || pickerGuilds !== scope) return;
    watching = false;
    for (const id of ids) {
      const remaining = (scope.get(id) ?? 0) - 1;
      if (remaining > 0) scope.set(id, remaining);
      else {
        scope.delete(id);
        if (!canReadSounds(id)) forgetSounds(id);
      }
    }
  };
}

on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE"], () => {
  pickerGuilds = new Map();
  useSoundboardStore.setState({ sounds: new Map() });
});
on<{ id: string }>(["GUILD_CREATE", "GUILD_DELETE"], ({ id }) => forgetSounds(id));
on<{ guild_id: string; user: { id: string } }>("GUILD_MEMBER_REMOVE", ({ guild_id, user }) => {
  if (user.id === getCurrentUserId()) forgetSounds(guild_id);
});
on([
  "USER_UPDATE", "GUILD_UPDATE", "GUILD_ROLE_CREATE", "GUILD_ROLE_UPDATE", "GUILD_ROLE_DELETE", "CURRENT_MEMBER_CHANGE",
], () => afterBatch(reconcileSounds));

interface SoundList {
  guild_id: string;
  soundboard_sounds: SoundboardSound[];
}

on<SoundList>(["SOUNDBOARD_SOUNDS", "GUILD_SOUNDBOARD_SOUNDS_UPDATE"], ({ guild_id, soundboard_sounds }) => {
  if (!canReadSounds(guild_id)) return;
  const sounds: SoundboardSound[] = [];
  for (const sound of soundboard_sounds) {
    const id = soundId(sound.sound_id);
    if (!id || (sound.guild_id && sound.guild_id !== guild_id)) continue;
    sounds.push(sound.guild_id && sound.sound_id === id ? sound : { ...sound, guild_id, sound_id: id });
  }
  publish(guild_id, sounds);
});

on<SoundboardSound>(["GUILD_SOUNDBOARD_SOUND_CREATE", "GUILD_SOUNDBOARD_SOUND_UPDATE"], (sound) => {
  const sounds = getGuildSounds(sound.guild_id);
  if (!sounds || !snowflake(sound.sound_id)) return;
  const index = sounds.findIndex((s) => s.sound_id === sound.sound_id);
  if (index < 0) {
    publish(sound.guild_id, [...sounds, sound]);
    return;
  }
  const previous = sounds[index];
  const merged = { ...previous, ...sound };
  if (sound.user_id && sound.user_id !== merged.user?.id) delete merged.user;
  publish(sound.guild_id, sounds.with(index, merged));
});

on<Pick<SoundboardSound, "guild_id" | "sound_id">>("GUILD_SOUNDBOARD_SOUND_DELETE", ({ guild_id, sound_id }) => {
  const sounds = getGuildSounds(guild_id);
  const index = sounds?.findIndex((s) => s.sound_id === sound_id);
  if (sounds && index != null && index >= 0) publish(guild_id, sounds.toSpliced(index, 1));
});
