import { create } from "zustand";
import type { VoicePeer } from "@/platform/types";
import { isKeyVerified, useVoiceVerification } from "@/stores/voiceVerification";
import { useLiveVoice, voicePeers } from "./liveVoice";

export const usePeerKeys = create<{ id?: string; peers: Record<string, VoicePeer> }>(() => ({ peers: {} }));

export async function refreshPeerKeys() {
  const id = useLiveVoice.getState().stats?.verificationId;
  if (!id) return;
  const peers = await voicePeers(id);
  if (peers && useLiveVoice.getState().stats?.verificationId === id) usePeerKeys.setState({ id, peers });
}

useLiveVoice.subscribe(({ stats }, previous) => {
  const id = stats?.verificationId;
  if (id === previous.stats?.verificationId) return;
  if (!id) usePeerKeys.setState({ id: undefined, peers: {} });
  else void refreshPeerKeys().catch(() => usePeerKeys.setState({ id: undefined, peers: {} }));
});

export function useVerifiedPeer(user: string) {
  const key = usePeerKeys((s) => s.peers[user]?.key);
  return useVoiceVerification(() => isKeyVerified(user, key));
}
