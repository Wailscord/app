import { create } from "zustand";
import { ChannelType } from "@/discord/types";
import { getChannel } from "@/stores/channel";
import { readJSON, writeJSON } from "@/stores/core";
import { getStage, stageRole, useStageStore } from "@/stores/stage";
import { getVoiceStatesForChannel, useVoiceStateStore } from "@/stores/voiceState";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { useAudio } from "@/views/audio/media";
import { loopSound } from "@/views/audio/RingAlerts";

const key = "wailscord-stage-music";

export const useStageMusic = create(() => ({ muted: readJSON<unknown>(key, false) === true, play: false }));

export function muteStageMusic(muted: boolean) {
  writeJSON(key, muted);
  useStageMusic.setState({ muted, play: false });
}

function quiet(channelId: string) {
  return !getVoiceStatesForChannel(channelId).some((state) => stageRole(state) === "speaker" && !state.self_mute && !state.mute);
}

export function useWaitingMusic(channelId: string, connected: boolean) {
  const live = useStageStore(() => !!getStage(channelId));
  const silent = useVoiceStateStore(() => quiet(channelId));
  return connected && !live && silent;
}

export function watchStageMusic() {
  let music: ReturnType<typeof loopSound> | undefined;
  function update() {
    const { call } = useLiveVoice.getState();
    const { muted, play } = useStageMusic.getState();
    const room = call?.phase === "connected" && getChannel(call.channelId)?.type === ChannelType.GUILD_STAGE_VOICE ? call.channelId : undefined;
    const wanted = !!room && !useAudio.getState().deafened && (play || !muted && !getStage(room) && quiet(room));
    if (wanted) {
      const volume = Math.min(1, useAudio.getState().outputVolume / 400);
      music ??= loopSound("stage_waiting", volume);
      music.audio.volume = volume;
    } else {
      music?.stop();
      music = undefined;
    }
  }
  const off = [
    useLiveVoice.subscribe(({ call }, prev) => {
      if (call?.channelId !== prev.call?.channelId) useStageMusic.setState({ play: false });
      if (call !== prev.call) update();
    }),
    useStageMusic.subscribe(update), useAudio.subscribe(update), useStageStore.subscribe(update), useVoiceStateStore.subscribe(update),
  ];
  return () => {
    for (const unsubscribe of off) unsubscribe();
    music?.stop();
  };
}
