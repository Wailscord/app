import { entrancePreference } from "@/discord/entrancePreference";
import { hasNitroPerk } from "@/discord/nitroPerk";
import { ChannelType, type Channel, type SoundboardSound } from "@/discord/types";
import { t } from "@/i18n";
import { DiscordService } from "@/platform/native";
import { updateUserSettings } from "@/stores/actions/misc";
import { getLocalVoiceState, getVoiceSessionId } from "@/stores/actions/voiceStatus";
import { getChannel } from "@/stores/channel";
import { isJoinedGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { can } from "@/stores/permission";
import { getRolePreview } from "@/stores/rolePreview";
import { canBrowseGuildSounds, watchPickerSounds } from "@/stores/soundboard";
import { getCurrentUser, useUserStore } from "@/stores/user";
import { setting, useUserSetting } from "@/stores/userSettings";
import { Permissions } from "@/utils/permissions";
import { canJoinCall, voiceEntryAllowed, voiceVerification } from "./calls";
import { useAudio } from "./media";
import { canUseSoundsEverywhere, externalSounds, getPickerSound, loadPickerSound } from "./soundLibrary";

const guildSettings = () => setting("guilds", "guilds");
const canSet = () => hasNitroPerk(getCurrentUser(), 19);
export const useCanSetEntranceSound = () => useUserStore(canSet);

export function useEntranceSound(target: string) {
  return entrancePreference(useUserSetting(guildSettings), target);
}

function sameChoice(target: string, initial: ReturnType<typeof entrancePreference>) {
  const next = entrancePreference(guildSettings(), target);
  return initial?.guildId === next?.guildId && initial?.soundId === next?.soundId && initial?.inherited === next?.inherited;
}

function canTarget(id: string) {
  return isJoinedGuild(id) && canBrowseGuildSounds(id) && !getRolePreview(id);
}

export async function setEntranceSound(target: string, sound: SoundboardSound | null, owner: object) {
  const previous = entrancePreference(guildSettings(), target);
  const source = sound?.guild_id;
  const release = source && source !== "0" ? watchPickerSounds([source]) : undefined;
  try {
    await updateUserSettings(() => {
      if (useUserStore.getState().authSession !== owner || !useLurkingStore.getState().connected || !sameChoice(target, previous) ||
          (target !== "0" && !canTarget(target))) throw new Error(t("RW4lJz"));
      if (sound) {
        if (!canSet() || sound.available === false || getPickerSound(sound.guild_id, sound.sound_id) !== sound ||
            (sound.guild_id !== "0" && sound.guild_id !== target && !canUseSoundsEverywhere())) throw new Error(t("/a5qY0"));
      } else if (!previous || previous.inherited) throw new Error(t("RW4lJz"));
      return { guilds: { guilds: { [target]: { joinSound: sound && { soundId: sound.sound_id, guildId: sound.guild_id } } } } };
    });
  } finally { release?.(); }
}

export function prepareEntrance(channel: Channel, signal: AbortSignal) {
  const guild = channel.guild_id;
  if (!guild || channel.type === ChannelType.GUILD_STAGE_VOICE) return;
  const choice = entrancePreference(guildSettings(), guild);
  const { authSession } = useUserStore.getState();
  const session = getVoiceSessionId();
  if (!choice || !canSet() || !authSession || !session) return;
  const { guildId: source, soundId } = choice;
  const valid = () => {
    if (signal.aborted || useUserStore.getState().authSession !== authSession || getVoiceSessionId() !== session ||
        useAudio.getState().deafened || !canSet() || !sameChoice(guild, choice)) return false;
    const room = getChannel(channel.id);
    if (!room || room.type !== channel.type || room.guild_id !== guild || room.parent_id !== channel.parent_id ||
        !canTarget(guild) || !voiceEntryAllowed(guild) || !canJoinCall(room) || voiceVerification(room) ||
        !can(Permissions.SPEAK | Permissions.USE_SOUNDBOARD, room)) return false;
    if (source !== "0" && (!canTarget(source) || source !== guild && !externalSounds(channel.id))) return false;
    const voice = getLocalVoiceState(guild);
    return voice?.channel_id === channel.id && !voice.self_deaf && !voice.deaf && !voice.mute && !voice.suppress && !voice.self_stream;
  };
  return async (id: string, active: () => boolean, local: (sound: SoundboardSound) => void) => {
    if (!active() || !valid()) return;
    const release = source !== "0" ? watchPickerSounds([source]) : undefined;
    try {
      const sound = await loadPickerSound(source, soundId, signal);
      if (!sound || sound.available === false || !active() || !valid() || getPickerSound(source, soundId, "saved") !== sound) return;
      await DiscordService.playEntranceSound(id, source, soundId);
      if (active() && valid()) local(sound);
    } finally { release?.(); }
  };
}
