import { useUserStore } from "@/stores/user";
import { useVoiceDraft } from "../composer/voiceDraft";
import { pictureConnection, useLiveVoice } from "./liveVoice";
import { inputProcessing, useAudio } from "./media";
import { useScreenShare } from "./shareScreen";

export function recordingVoice({ draft }: ReturnType<typeof useVoiceDraft.getState>) {
  return draft?.phase === "requesting" || draft?.phase === "recording";
}

export function isolateMicTest(signal: AbortSignal, cancel: () => void) {
  const { currentUserId, authSession } = useUserStore.getState();
  const { call } = useLiveVoice.getState();
  const connection = call && pictureConnection(call.channelId);
  if (!currentUserId || (call && !connection) || recordingVoice(useVoiceDraft.getState())) {
    throw new Error("Finish the current voice action before testing your microphone.");
  }
  if (useScreenShare.getState().sound === "on") throw new Error("Mute your stream audio before testing your microphone.");
  const initial = useAudio.getState();
  const temporary = !!call && !initial.deafened;
  if (temporary) useAudio.setState({ deafened: true });
  const preview = new AbortController();
  const sameLogin = () => {
    const user = useUserStore.getState();
    return user.currentUserId === currentUserId && user.authSession === authSession;
  };
  const off = [
    useUserStore.subscribe(() => { if (!sameLogin()) cancel(); }),
    useLiveVoice.subscribe(({ call: next }) => {
      if (call ? connection !== pictureConnection(call.channelId) : next) cancel();
    }),
    useVoiceDraft.subscribe(state => { if (recordingVoice(state)) cancel(); }),
    useScreenShare.subscribe(state => { if (state.sound === "on") cancel(); }),
    useAudio.subscribe((next, prev) => {
      if (next.deafened !== prev.deafened || next.muted !== prev.muted || next.audioinput !== prev.audioinput ||
          next.audiooutput !== prev.audiooutput || inputProcessing(next) !== inputProcessing(prev)) cancel();
    }),
  ];
  signal.addEventListener("abort", () => {
    for (const unsubscribe of off) unsubscribe();
    preview.abort();
    if (!temporary || !sameLogin() || !useAudio.getState().deafened) return;
    const next = useLiveVoice.getState().call;
    if (!next || connection === pictureConnection(next.channelId)) useAudio.setState({ deafened: false });
  }, { once: true });
  return preview.signal;
}
