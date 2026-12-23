import type { VoiceState } from "@/discord/types";
import { playSound } from "@/stores/notifications";
import { isBlockedOrIgnored } from "@/stores/relationship";
import { useScreenShare } from "./shareScreen";
import { useWatching } from "./watchStream";

function audience(channelId: string, self: string) {
  const local = useScreenShare.getState();
  const { streams } = useWatching.getState();
  const sharing = local.channelId === channelId && (local.phase === "connected" || local.phase === "connecting" || local.phase === "securing");
  const source = sharing ? local : streams.length === 1 && streams[0].channelId === channelId ? streams[0] : undefined;
  if (source?.phase !== "connected") return;
  const viewers = source.viewers;
  const count = viewers ? viewers.size - Number(viewers.has(self)) : 0;
  return { key: "watch" in source ? source.watch : self, count };
}

export function roomSounds(channelId: string, self: string) {
  let previous = audience(channelId, self);
  let broadcasts = new Set<string>();
  let watching = useWatching.getState().streams;
  let peers: number | undefined;
  let spare = new Set<string>();
  return {
    viewers() {
      const current = audience(channelId, self);
      if (current && previous && current.key === previous.key && previous.count <= 25 && current.count !== previous.count) {
        playSound(current.count > previous.count ? "stream_user_joined" : "stream_user_left");
      }
      previous = current;
      watching = useWatching.getState().streams;
    },
    roster(states: readonly VoiceState[], silent: boolean) {
      const next = spare;
      next.clear();
      let started = false, ended = false;
      for (const state of states) {
        if (!state.self_stream || isBlockedOrIgnored(state.user_id)) continue;
        next.add(state.user_id);
        if (!broadcasts.has(state.user_id)) started = true;
      }
      for (const id of broadcasts) {
        if (!next.has(id) && (id === self || watching.some(w => w.ownerId === id))) ended = true;
      }
      const count = states.length - 1;
      if (peers == null) playSound("user_join");
      else if (!silent) {
        if (started) playSound("stream_started");
        else if (ended) playSound("stream_ended");
        else if (peers <= 25 && count !== peers) playSound(count > peers ? "user_join" : "user_leave");
      }
      spare = broadcasts;
      broadcasts = next;
      peers = count;
      return count;
    },
  };
}
