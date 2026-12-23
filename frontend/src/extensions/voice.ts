import { t } from "@/i18n";
import { getChannel, isPrivateChannel } from "@/stores/channel";
import { useVoiceStateStore } from "@/stores/voiceState";
import { joinVoiceShortcut } from "@/views/audio/GuildVoiceJoin";
import { leaveVoice, privateCallRequest, toggleVoiceMute, useLiveVoice } from "@/views/audio/liveVoice";
import { toggleDeafen, useAudio } from "@/views/audio/media";
import { useScreenShare } from "@/views/audio/shareScreen";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";
import type { ExtensionContext } from "./api";

const JOIN_TIMEOUT = 10_000;

const currentCall = () => useLiveVoice.getState().call;

function joined(id: string) {
  return new Promise<void>((resolve, reject) => {
    if (currentCall()?.channelId === id) return resolve();
    const timer = setTimeout(() => {
      stop();
      reject(new Error("The user is not in the call yet. Wailscord may be asking them to confirm."));
    }, JOIN_TIMEOUT);
    const stop = useLiveVoice.subscribe(() => {
      if (currentCall()?.channelId !== id) return;
      clearTimeout(timer);
      stop();
      resolve();
    });
  });
}

async function join(id: string) {
  if (currentCall()?.channelId === id) return;
  const channel = getChannel(id);
  if (channel && isPrivateChannel(channel)) {
    const request = privateCallRequest(channel, useVoiceStateStore.getState().calls.has(id) ? "join" : "start");
    if (!request) throw new Error("This call can't be joined right now.");
    request.connect();
  } else {
    const request = voiceJoinRequest(id);
    if (!request) throw new Error("This voice channel can't be joined right now.");
    joinVoiceShortcut(request, true);
  }
  await joined(id);
}

function isMuted() {
  const audio = useAudio.getState();
  return audio.deafened || (currentCall()?.stageMuted ?? audio.muted);
}

function setMuted(muted: boolean) {
  if (isMuted() === muted) return;
  if (useAudio.getState().deafened) throw new Error("A deafened user is always muted.");
  toggleVoiceMute();
  if (isMuted() !== muted) throw new Error(t("RW4lJz"));
}

export const voice: ExtensionContext["voice"] = {
  getChannelId: () => currentCall()?.channelId,
  getStreamViewers: () => {
    const { share, viewers } = useScreenShare.getState();
    return share ? [...viewers?.keys() ?? []] : undefined;
  },
  join,
  leave: () => { leaveVoice(); },
  setMuted,
  setDeafened: (deafened) => { if (useAudio.getState().deafened !== deafened) toggleDeafen(); },
};
