import type { VoiceState } from "@/discord/types";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { getVoiceSessionId } from "./actions/voiceStatus";
import { getChannel } from "./channel";
import { defineStore, readJSON, touch, writeJSON } from "./core";
import { on } from "./dispatcher";
import { getCurrentUserId } from "./user";

interface SavedCall { account: string; channelId: string }
const savedCall = "lastVoiceChannel";

export const useVoiceReconnect = defineStore(() => ({
  v: 0, remote: undefined as string | undefined, last: undefined as string | undefined,
}));

let closing = false;
let starting = true;
let recent: string | undefined;

export function forgetVoiceReconnect() {
  const state = useVoiceReconnect.getState();
  if (!state.remote && !state.last) return;
  state.remote = state.last = undefined;
  touch(useVoiceReconnect);
}

function save(call: SavedCall | null) {
  if (!closing) writeJSON(savedCall, call);
}

useLiveVoice.subscribe(({ call }, previous) => {
  const channelId = call?.channelId;
  if (channelId === previous.call?.channelId) return;
  const account = getCurrentUserId();
  if (channelId && account) {
    recent = channelId;
    save({ account, channelId });
    forgetVoiceReconnect();
    return;
  }
  save(null);
  queueMicrotask(() => { if (!useLiveVoice.getState().call) recent = undefined; });
});

function checkRemote({ user_id, guild_id, channel_id, session_id }: VoiceState) {
  if (!recent || user_id !== getCurrentUserId() || session_id === getVoiceSessionId()) return;
  const channel = getChannel(recent);
  if (!channel || (channel.guild_id ?? null) !== (guild_id ?? null) || !channel_id) return;
  useVoiceReconnect.getState().remote = recent;
  touch(useVoiceReconnect);
}

on<VoiceState>("VOICE_STATE_UPDATE", checkRemote);
on<{ voice_states?: VoiceState[] }>("VOICE_STATE_UPDATE_BATCH", ({ voice_states }) => {
  for (const state of voice_states ?? []) checkRemote(state);
});
on(["CONNECTION_CLOSED", "LOGOUT"], forgetVoiceReconnect);
on("READY", () => {
  const saved = starting ? readJSON<SavedCall | null>(savedCall, null) : null;
  starting = false;
  useVoiceReconnect.setState({ remote: undefined, last: saved?.account === getCurrentUserId() ? saved?.channelId : undefined });
});
if (typeof window !== "undefined") window.addEventListener("pagehide", () => { closing = true; }, { capture: true });
