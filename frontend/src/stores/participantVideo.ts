import type { VoiceState } from "@/discord/types";
import { applyHooks, onHookChange } from "@/extensions/hooks";
import { defineStore, readJSON, touch, writeJSON } from "./core";
import { on } from "./dispatcher";
import type { ReadyPayload } from "./normalize";
import { isBlockedOrIgnored } from "./relationship";
import { getCurrentUserId } from "./user";

export const useParticipantVideo = defineStore(() => ({
  v: 0, account: "", hidden: new Set<string>(), shown: new Set<string>(), videosOnly: new Set<string>(), skipConfirmation: false,
  pausePreviewWhenUnfocused: true,
}));

const key = (account: string) => `wailscord-video:${account}`;

on<ReadyPayload>("READY", ({ user }) => {
  const saved = readJSON<Record<string, unknown> | null>(key(user.id), null);
  useParticipantVideo.setState({
    account: user.id,
    hidden: new Set<string>(Array.isArray(saved?.hidden) ? saved.hidden : []),
    shown: new Set<string>(),
    videosOnly: new Set<string>(Array.isArray(saved?.videosOnly) ? saved.videosOnly : []),
    skipConfirmation: saved?.skipConfirmation === true,
    pausePreviewWhenUnfocused: saved?.pausePreviewWhenUnfocused !== false,
  });
  touch(useParticipantVideo);
});

function save() {
  const { account, hidden, videosOnly, skipConfirmation, pausePreviewWhenUnfocused } = useParticipantVideo.getState();
  touch(useParticipantVideo);
  writeJSON(key(account), { hidden: [...hidden], videosOnly: [...videosOnly], skipConfirmation, pausePreviewWhenUnfocused });
}

export function setCameraHidden(account: string, user: string, hidden: boolean, skipConfirmation = false) {
  const state = useParticipantVideo.getState();
  if (account !== state.account || account !== getCurrentUserId()) return;
  if (hidden) state.hidden.add(user);
  else state.hidden.delete(user);
  if (hidden) state.shown.delete(user);
  else state.shown.add(user);
  if (user === account && hidden && skipConfirmation) state.skipConfirmation = true;
  save();
}

export function setSharePreference(account: string, key: "skipConfirmation" | "pausePreviewWhenUnfocused", enabled: boolean) {
  const state = useParticipantVideo.getState();
  if (account !== state.account || account !== getCurrentUserId() || state[key] === enabled) return;
  state[key] = enabled;
  save();
}

export function setVideosOnly(account: string, channel: string, only: boolean) {
  const state = useParticipantVideo.getState();
  if (account !== state.account || account !== getCurrentUserId()) return;
  if (only) state.videosOnly.add(channel);
  else state.videosOnly.delete(channel);
  save();
}

export function resetCameraVisibility(account: string) {
  const state = useParticipantVideo.getState();
  if (account !== state.account || account !== getCurrentUserId() || !state.hidden.size && !state.shown.size) return;
  state.hidden.clear();
  state.shown.clear();
  save();
}

export function cameraOff(user: string) {
  const { hidden, shown, account } = useParticipantVideo.getState();
  return hidden.has(user) || user !== account && !shown.has(user) && !applyHooks("call.showCamera", true, { userId: user });
}

export function cameraHidden(user: string) {
  return cameraOff(user) || isBlockedOrIgnored(user);
}

onHookChange(() => touch(useParticipantVideo));

export function videoParticipants(channel: string, states: VoiceState[]) {
  if (!useParticipantVideo.getState().videosOnly.has(channel)) return states;
  return states.filter((v) => v.self_stream ? !isBlockedOrIgnored(v.user_id) : v.self_video && !cameraHidden(v.user_id));
}
