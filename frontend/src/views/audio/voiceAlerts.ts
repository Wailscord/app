import { getLocalVoiceState } from "@/stores/actions/voiceStatus";
import { getChannel } from "@/stores/channel";
import { getGuild } from "@/stores/guild";
import { isSoundDisabled, OUTGOING_RING_SOUND, playSound, useNotificationSettingsStore } from "@/stores/notifications";
import { stageRole } from "@/stores/stage";
import { getVoiceStatesForChannel, useVoiceStateStore } from "@/stores/voiceState";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { watchStageMusic } from "@/views/stage/stageMusic";
import { watchActivitySounds } from "./activitySounds";
import { watchIdleCall } from "./idleCall";
import { useLiveVoice } from "./liveVoice";
import { useAudio } from "./media";
import { playRing } from "./RingAlerts";
import { roomSounds } from "./roomSounds";
import { useScreenShare } from "./shareScreen";
import { useWatching } from "./watchStream";

export function watchVoiceAlerts() {
  let peers: number | undefined;
  let room: ReturnType<typeof roomSounds> | undefined;
  let invited = false;
  let stopRing: (() => void) | undefined;

  function updateRing() {
    const call = useLiveVoice.getState().call;
    const ringing = call && peers === 0 && useVoiceStateStore.getState().calls.get(call.channelId)?.ringing?.length &&
      !useAudio.getState().deafened && !isSoundDisabled(OUTGOING_RING_SOUND);
    if (ringing) stopRing ??= playRing(OUTGOING_RING_SOUND);
    else if (stopRing) {
      stopRing();
      stopRing = undefined;
    }
  }

  function roster() {
    const call = useLiveVoice.getState().call;
    if (!call) return;
    const channel = getChannel(call.channelId);
    const self = channel && getLocalVoiceState(channel.guild_id);
    if (!channel || !self || self.channel_id !== call.channelId) {
      if (self && peers != null) playSound("user_moved");
      room = undefined;
      peers = undefined;
      invited = false;
    } else if (call.stageId) {
      const next = stageRole(self) === "invited";
      if (next && !invited) playSound("reconnect");
      invited = next;
    } else {
      room ??= roomSounds(channel.id, self.user_id);
      peers = room.roster(getVoiceStatesForChannel(call.channelId), getGuild(channel.guild_id)?.afk_channel_id === channel.id);
    }
    updateRing();
  }

  function viewers() {
    const call = useLiveVoice.getState().call;
    if (!room || !call || call.phase !== "connected" || call.stageId) return;
    const channel = getChannel(call.channelId);
    if (channel && getGuild(channel.guild_id)?.afk_channel_id !== channel.id) room.viewers();
  }

  const live = useLiveVoice.subscribe(({ call, camera }, prev) => {
    if (call?.channelId !== prev.call?.channelId) {
      if (prev.call?.phase === "connected" && !prev.call.stageId) playSound("disconnect");
      room = undefined;
      peers = undefined;
      invited = false;
      updateRing();
    } else if (call && (camera === "on") !== (prev.camera === "on")) {
      playSound(camera === "on" ? "camera_on" : "camera_off");
    } else if (call?.stageId && call.stageMuted !== prev.call?.stageMuted && !useAudio.getState().deafened) {
      playSound(call.stageMuted ? "mute" : "unmute");
    }
  });
  const controls = useAudio.subscribe((next, prev) => {
    if (next.deafened !== prev.deafened) {
      playSound(next.deafened ? "deafen" : "undeafen");
      updateRing();
    } else if (next.muted !== prev.muted && !useLiveVoice.getState().call?.stageId) {
      playSound(next.muted ? "mute" : "unmute");
    }
  });
  const off = [live, controls, useVoiceStateStore.subscribe(roster), useNotificationSettingsStore.subscribe(updateRing),
    useStreamerMode.subscribe(updateRing), useWatching.subscribe(viewers), useScreenShare.subscribe(viewers), watchActivitySounds(), watchStageMusic(), watchIdleCall()];
  return () => {
    for (const unsubscribe of off) unsubscribe();
    stopRing?.();
  };
}
