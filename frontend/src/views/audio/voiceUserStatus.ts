import { useEffect, useState } from "react";
import type { VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { useExperimentBucket } from "@/stores/experiments";
import { useParticipantAudio } from "@/stores/participantAudio";
import { getCurrentUserId } from "@/stores/user";
import { useLiveVoice, useSessionMuted } from "./liveVoice";
import { usePeerKeys } from "./voicePeerKeys";

function useLostPeer(channelId: string | null | undefined, user: string) {
  const inCall = useLiveVoice((s) => s.call?.channelId === channelId && user !== getCurrentUserId());
  const present = usePeerKeys((s) => inCall && !!s.peers[user]);
  const absent = usePeerKeys((s) => inCall && !!s.id && !s.peers[user]);
  const [seen, setSeen] = useState(false);
  const [lost, setLost] = useState(false);
  if (present && !seen) setSeen(true);
  if (!inCall && seen) setSeen(false);
  useEffect(() => {
    if (!absent) return setLost(false);
    const timer = setTimeout(() => setLost(true), 250);
    return () => clearTimeout(timer);
  }, [absent]);
  return seen && lost;
}

export function useVoiceUserStatus(state: VoiceState) {
  const muted = useSessionMuted(state);
  const local = useParticipantAudio((s) => s.users.get(state.user_id));
  const shown = useExperimentBucket("2026-09-voice-connect-feedback") === 2;
  const connecting = useLiveVoice((s) => shown && state.user_id === getCurrentUserId() &&
    s.call?.channelId === state.channel_id && s.call.phase !== "connected");
  const lost = useLostPeer(state.channel_id, state.user_id);
  const microphone = local?.muted ? "Q8Uzof" : state.mute ? "uLddbQ" : muted ? "tjtv3P" : undefined;
  const headphones = state.deaf ? "btxSdB" : state.self_deaf ? "NjmiOL" : undefined;
  const status = connecting ? "7LkwqE" : headphones ?? microphone ?? (local?.soundboardMuted ? "9bJYWN" : undefined);
  return { lost, denied: !!local?.muted || state.mute, soundboard: !!local?.soundboardMuted, headphones: headphones && t(headphones), microphone: microphone && t(microphone), status: status && t(status) };
}
