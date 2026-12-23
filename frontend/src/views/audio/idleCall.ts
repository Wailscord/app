import { t } from "@/i18n";
import { getChannel, isPrivateChannel } from "@/stores/channel";
import { useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { getUserExperimentBucket } from "@/stores/experiments";
import { sendClyde } from "@/stores/sendFailures";
import { getVoiceStatesForChannel, useVoiceStateStore } from "@/stores/voiceState";
import { murmurhash3 } from "@/utils/murmurhash";
import { leaveVoice, useLiveVoice } from "./liveVoice";

const LIMIT_MINUTES = 3;
const mayStay = murmurhash3("2026-10-camp-in-dm");

function aloneIn() {
  const { call } = useLiveVoice.getState();
  const channel = call?.phase === "connected" ? getChannel(call.channelId) : undefined;
  if (!channel || !isPrivateChannel(channel) || getUserExperimentBucket(mayStay) === 1) return;
  if ((channel.recipient_ids ?? channel.recipients ?? []).length > 1 || getVoiceStatesForChannel(channel.id).length > 1) return;
  for (const { instance } of useEmbeddedActivitiesStore.getState().connected.values()) {
    if (instance.location.channel_id === channel.id) return;
  }
  return channel.id;
}

export function watchIdleCall() {
  let waiting: { id: string; timer: ReturnType<typeof setTimeout> } | undefined;
  function stop() {
    clearTimeout(waiting?.timer);
    waiting = undefined;
  }
  function check() {
    const id = aloneIn();
    if (id === waiting?.id) return;
    stop();
    if (!id) return;
    waiting = { id, timer: setTimeout(() => {
      stop();
      sendClyde(id, t("XYof5G", { number: LIMIT_MINUTES }));
      leaveVoice();
    }, LIMIT_MINUTES * 60_000) };
  }
  const off = [useLiveVoice, useVoiceStateStore, useEmbeddedActivitiesStore].map((store) => store.subscribe(check));
  return () => {
    for (const unsubscribe of off) unsubscribe();
    stop();
  };
}
