import { useSpotifyPlayer, stopSpotify } from "@/stores/spotifyPlayer";
import { getCurrentUserId } from "@/stores/user";
import { useLiveVoice } from "./liveVoice";
import { isSpeaking, watchSpeakers } from "./speaking";

const TRANSMITTING = 30_000, PAUSE = 100;

export function pauseSpotifyInCalls() {
  let sending: ReturnType<typeof setTimeout> | undefined, silence: ReturnType<typeof setTimeout> | undefined;
  const stop = () => { clearTimeout(sending); clearTimeout(silence); sending = silence = undefined; };
  function check() {
    const me = getCurrentUserId();
    if (me && useLiveVoice.getState().call && useSpotifyPlayer.getState().trackId && isSpeaking(me)) {
      clearTimeout(silence);
      silence = undefined;
      sending ??= setTimeout(() => { stop(); void stopSpotify(true).catch(() => undefined); }, TRANSMITTING);
    } else if (sending) silence ??= setTimeout(stop, PAUSE);
  }
  const unsubscribe = [watchSpeakers(check), useLiveVoice.subscribe(check), useSpotifyPlayer.subscribe(check)];
  return () => { stop(); for (const end of unsubscribe) end(); };
}
