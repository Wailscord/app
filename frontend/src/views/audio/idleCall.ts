import { applyHooks, onHookChange } from "@/extensions/hooks";
import { t } from "@/i18n";
import { getChannel, isPrivateChannel } from "@/stores/channel";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { getUserExperimentBucket } from "@/stores/experiments";
import { sendClyde } from "@/stores/sendFailures";
import { getVoiceStatesForChannel, useVoiceStateStore } from "@/stores/voiceState";
import { murmurhash3 } from "@/utils/murmurhash";
import { leaveVoice, useLiveVoice } from "./liveVoice";

const LIMIT_MINUTES = 3;
const limitFor = (channelId: string) => applyHooks("call.aloneLimit", LIMIT_MINUTES, { channelId });
const mayStay = murmurhash3("2026-10-camp-in-dm");

function aloneIn() {
  const { call } = useLiveVoice.getState();
  const channel = call?.phase === "connected" ? getChannel(call.channelId) : undefined;
  if (!channel || !isPrivateChannel(channel) || getUserExperimentBucket(mayStay) === 1) return;
  if ((channel.recipient_ids ?? channel.recipients ?? []).length > 1 || getVoiceStatesForChannel(channel.id).length > 1) return;
  for (const { instance } of useEmbeddedActivitiesStore.getState().connected.values()) {
    if (instance.location.channel_id === channel.id) return;
  }
  const minutes = limitFor(channel.id);
  return minutes > 0 && Number.isFinite(minutes) ? { id: channel.id, minutes } : undefined;
}

export function watchIdleCall() {
  let waiting: { id: string; minutes: number; since: number; timer: ReturnType<typeof setTimeout> } | undefined;
  function stop() {
    clearTimeout(waiting?.timer);
    waiting = undefined;
  }
  function check() {
    const alone = aloneIn();
    if (alone?.id === waiting?.id && alone?.minutes === waiting?.minutes) return;
    const since = waiting && waiting.id === alone?.id ? waiting.since : Date.now();
    stop();
    if (!alone) return;
    const { id, minutes } = alone;
    waiting = { id, minutes, since, timer: setTimeout(() => {
      stop();
      sendClyde(id, t("XYof5G", { number: minutes }));
      leaveVoice();
    }, Math.max(0, since + minutes * 60_000 - Date.now())) };
  }
  const off = [useLiveVoice, useVoiceStateStore, useEmbeddedActivitiesStore].map((store) => store.subscribe(check));
  off.push(onHookChange(check));
  return () => {
    for (const unsubscribe of off) unsubscribe();
    stop();
  };
}
