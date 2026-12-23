import { isSelfActivity, type EmbeddedActivityInstance } from "@/discord/embeddedActivities";
import { ChannelType } from "@/discord/types";
import { assignedFrame, useMainActivityStore } from "@/stores/actions/mainActivity";
import { getLocalVoiceState } from "@/stores/actions/voiceStatus";
import { getApplication, isProjectApplication } from "@/stores/applications";
import { getChannel } from "@/stores/channel";
import { channelBarrier } from "@/stores/channelAccess";
import { visibleInstance } from "@/stores/channelActivity";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { playSound } from "@/stores/notifications";
import { getRolePreview } from "@/stores/rolePreview";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { useVoiceStateStore } from "@/stores/voiceState";
import { useLiveVoice } from "./liveVoice";

function participants(instance: EmbeddedActivityInstance) {
  const users = new Set<string>();
  for (const participant of instance.participants) users.add(participant.user_id);
  return users.size;
}

function snapshot() {
  const { instances, accountId, sessionId, epoch } = useEmbeddedActivitiesStore.getState();
  if (!accountId || accountId !== getCurrentUserId() || !sessionId) return;
  const { call } = useLiveVoice.getState();
  const channel = call && getChannel(call.channelId);
  const voice = channel && getLocalVoiceState(channel.guild_id)?.channel_id === channel.id &&
    !getRolePreview(channel.guild_id) && !channelBarrier(channel, channel.guild_id ?? null) ? channel : undefined;
  const { launch, ready, room } = useMainActivityStore.getState();
  const running = ready && launch?.accountId === accountId && launch.epoch === epoch && launch.sessionId === sessionId;
  const joined = running && room ? getChannel(room.channelId) : undefined;
  const shared = joined && joined.id !== voice?.id && joined.type !== ChannelType.GUILD_SPACE &&
    !getRolePreview(joined.guild_id) && !channelBarrier(joined, joined.guild_id ?? null) ? joined : undefined;
  const standalone = running && !room && !assignedFrame(launch.destination);
  const app = standalone && getApplication(launch.applicationId);
  const frame = standalone && !(app && isProjectApplication(app));
  let available = 0, inVoice = 0, inRoom = 0;
  if (voice || shared) for (const instance of instances.values()) {
    if (voice && visibleInstance(voice, instance)) {
      available++;
      if (isSelfActivity(instance, accountId, sessionId)) inVoice = participants(instance);
    } else if (shared && room && launch && instance.application_id === launch.applicationId &&
      instance.composite_instance_id === room.instanceId && visibleInstance(shared, instance) &&
      isSelfActivity(instance, accountId, sessionId)) inRoom = participants(instance);
  }
  return { epoch, accountId, sessionId, voice: voice?.id, available, inVoice, inRoom, frame };
}

function change(before: number, after: number) {
  if (before && !after) return "activity_end";
  if (before > after) return "activity_user_left";
  if (after > before && after > 1) return "activity_user_join";
}

export function watchActivitySounds() {
  let previous = snapshot();
  function update() {
    const before = previous;
    const after = snapshot();
    previous = after;
    if (!before || !after || before.accountId !== after.accountId || before.epoch !== after.epoch || before.sessionId !== after.sessionId) return;
    const sameRoom = !!after.voice && before.voice === after.voice;
    const call = sameRoom && (change(before.inVoice, after.inVoice) ?? (before.available < after.available ? "activity_launch" : undefined));
    const app = change(before.inRoom, after.inRoom) ?? (!before.inRoom && after.inRoom ? "activity_launch" : undefined);
    const sound = call || app;
    if (sound) playSound(sound);
    else if (before.frame !== after.frame) playSound(after.frame ? "activity_launch" : "activity_end");
  }
  const off = [useEmbeddedActivitiesStore.subscribe(update), useMainActivityStore.subscribe(update),
    useVoiceStateStore.subscribe(() => {
      const call = useLiveVoice.getState().call;
      if (call && previous?.voice !== call.channelId) previous = snapshot();
    }),
    useUserStore.subscribe((next, prev) => { if (next.authSession !== prev.authSession) previous = undefined; }),
    useLiveVoice.subscribe((next, prev) => { if (next.call?.channelId !== prev.call?.channelId) previous = snapshot(); })];
  return () => { for (const unsubscribe of off) unsubscribe(); };
}
