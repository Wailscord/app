import { ChannelType, type SoundboardSound } from "@/discord/types";
import { t } from "@/i18n";
import { getChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { can } from "@/stores/permission";
import { useRelationshipStore } from "@/stores/relationship";
import { canBrowseGuildSounds, getGuildSounds } from "@/stores/soundboard";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { recordSoundUse } from "@/views/expression/pickerSettings";
import { getVoiceState, useVoiceStateStore } from "@/stores/voiceState";
import { canUseSoundsEverywhere, externalSounds, getDefaultSound, useSoundLibrary } from "./soundLibrary";
import { Permissions } from "@/utils/permissions";
import { callURL, voiceEntryAllowed } from "./calls";
import { sendSoundboardEcho, sendVoiceSound, type LiveCall } from "./liveVoice";
import type { SoundEcho } from "./voiceEffectEvents";
import { useAudio } from "./media";

function allowed(call: LiveCall) {
  if (call.stageId || call.phase !== "connected" || !call.canSpeak || !call.canHear || useAudio.getState().deafened) return false;
  const me = getCurrentUserId();
  const channel = getChannel(call.channelId);
  if (!me || !channel || !callURL(call.channelId)) return false;
  const voice = getVoiceState(channel.guild_id, me);
  if (voice?.channel_id !== call.channelId || voice.mute || voice.deaf || voice.suppress || voice.self_deaf) return false;
  return !channel.guild_id || (channel.type === ChannelType.GUILD_VOICE || channel.type === ChannelType.PUBLIC_THREAD) &&
    voiceEntryAllowed(channel.guild_id) && can(Permissions.SPEAK | Permissions.USE_SOUNDBOARD, channel);
}

export function useCanSendSounds(call: LiveCall) {
  const select = () => allowed(call);
  useRelationshipStore(select);
  useAudio(select);
  useVoiceStateStore(select);
  return useAccess(select);
}

async function trackPlay(id: string, request: Promise<void>) {
  const owner = useUserStore.getState().authSession;
  await request;
  if (owner && useUserStore.getState().authSession === owner) recordSoundUse(id);
}

export function playDefaultSound(call: LiveCall, id: string) {
  const sound = getDefaultSound(id);
  if (!sound || sound.available === false || !allowed(call)) return Promise.reject(new Error(t("/a5qY0")));
  return trackPlay(id, sendVoiceSound(call, sound));
}

export function replaySound(call: LiveCall, entry: SoundEcho) {
  if (!allowed(call)) return Promise.reject(new Error(t("zl4Weq")));
  return trackPlay(entry.sound.sound_id, sendSoundboardEcho(call, entry));
}

export function useCallSounds(call: LiveCall, surface: "call" | "wheel" = "call") {
  const canSend = useCanSendSounds(call);
  const { sounds, groups, ...status } = useSoundLibrary(call.channelId, surface);
  async function send(sound: SoundboardSound) {
    const id = sound.guild_id;
    const current = id === "0" ? sounds?.default_sounds.includes(sound) || (canUseSoundsEverywhere() && sounds?.premium_sounds.includes(sound))
      : (getChannel(call.channelId)?.guild_id === id || externalSounds(call.channelId)) && canBrowseGuildSounds(id) && getGuildSounds(id)?.includes(sound);
    if (!current || !allowed(call) || sound.available === false) throw new Error(t("/a5qY0"));
    await trackPlay(sound.sound_id, sendVoiceSound(call, sound));
  }
  return { ...status, groups, canSend, send };
}
