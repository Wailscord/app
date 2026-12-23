import { create } from "zustand";
import type { Channel, VoiceState } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { supportsCallWindows } from "@/platform/native";
import { getLocalVoiceState, useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { stageAgeRestricted } from "@/stores/actions/stage";
import { getChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { on } from "@/stores/dispatcher";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { getRolePreview } from "@/stores/rolePreview";
import { stageRole, stageSession, useStageStore } from "@/stores/stage";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { getVoiceState, useVoiceStateStore } from "@/stores/voiceState";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { canJoinCall } from "../calls";
import { voiceAppEnabled } from "@/stores/channelActivity";
import { pictureConnection, streamConnection, useLiveVoice } from "../liveVoice";
import { useScreenShare } from "../shareScreen";
import { watchStream } from "../watchStream";
import { matchesTile, windowKey, type DetachedTarget } from "./target";
import { openSurface, type Surface } from "./surface";

export interface DetachedCall extends DetachedTarget {
  connection: string;
  local: string;
  key: string;
  surface: Surface;
}

export const useDetached = create<DetachedCall[]>(() => []);

function approved(channelId: string) {
  const { call, peerWarning } = useLiveVoice.getState();
  const channel = getChannel(channelId);
  if (!channel || peerWarning || !call || !pictureConnection(channelId) || !useUserStore.getState().authSession ||
    channel.application_id && voiceAppEnabled(channel) ||
    !supportsCallWindows() || getRolePreview(channel.guild_id) || hidePersonalInformation(useStreamerMode.getState()) ||
    !canJoinCall(channel) || call.stageId && (stageSession(channelId) !== call.stageId || stageAgeRestricted())) return;
  const local = getLocalVoiceState(channel.guild_id);
  if (local?.channel_id === channelId && local.session_id) return local.session_id;
}

export function useWindowAccess(channelId: string) {
  const select = () => approved(channelId);
  useLiveVoice(select);
  useVoiceSessionId();
  useVoiceStateStore(select);
  useRelationshipStore(select);
  useStreamerMode(select);
  useStageStore(select);
  useDataRestrictions(select);
  return useAccess(select);
}

export function participant(channel: Channel, target: DetachedTarget) {
  const { tile } = target;
  if (!tile || target.channelId !== channel.id || isBlockedOrIgnored(tile.user_id)) return;
  const state = getVoiceState(channel.guild_id, tile.user_id);
  if (state?.channel_id !== channel.id || !matchesTile(tile, state)) return;
  if (useLiveVoice.getState().call?.stageId && stageRole(state) !== "speaker") return;
  const self = getCurrentUserId() === tile.user_id;
  if (self) {
    if (getLocalVoiceState(channel.guild_id) !== state) return;
    const screen = useScreenShare.getState();
    if (tile.stream && (screen.channelId !== channel.id || !screen.share)) return;
  } else if (!canJoinCall(channel, tile.user_id)) return;
  return state;
}

export function tileTarget(channelId: string, state: VoiceState, stream = false): DetachedTarget {
  return { channelId, tile: { user_id: state.user_id, session_id: state.session_id, stream } };
}

export function detachCall(target: DetachedTarget) {
  const { channelId, tile } = target;
  const local = approved(channelId);
  const channel = getChannel(channelId);
  const connection = streamConnection(channelId);
  if (!channel || !local || !connection) return;
  const state = participant(channel, target);
  if (tile && !state) return;
  const key = windowKey(target);
  const previous = useDetached.getState().find(item => item.key === key);
  if (previous) {
    if (previous.connection === connection.id && previous.local === local && previous.tile?.session_id === tile?.session_id) return previous.surface.focus();
    previous.surface.close();
  }
  const share = tile?.stream && tile.user_id === getCurrentUserId() ? useScreenShare.getState().share : undefined;
  if (tile?.stream && !share && typeof VideoDecoder === "undefined") return;
  let off: (() => void) | undefined;
  const surface = openSurface(key, () => {
    off?.();
    if (surface) connection.signal.removeEventListener("abort", surface.close);
    useDetached.setState(items => items.filter(item => item.surface !== surface), true);
  });
  if (!surface) return showToast(t("2DP8cR"), { kind: "error" });
  if (connection.signal.aborted || pictureConnection(channelId) !== connection.id || approved(channelId) !== local) return surface.close();
  connection.signal.addEventListener("abort", surface.close, { once: true });
  if (share) off = useScreenShare.subscribe(next => {
    if (next.share !== share) surface.close();
  });
  useDetached.setState(items => [...items, { ...target, key, surface, local, connection: connection.id }], true);
  if (tile?.stream && state && !share) watchStream(channel.id, state, true);
}

function closeAll() {
  for (const item of useDetached.getState()) item.surface.close();
}

on(["LOGOUT", "READY", "CONNECTION_CLOSED"], closeAll);

on<{ voice_states?: VoiceState[] }>("VOICE_STATE_UPDATE_BATCH", ({ voice_states }) => {
  if (!voice_states) return;
  for (const item of useDetached.getState()) {
    const { channelId, tile } = item;
    const channel = getChannel(channelId);
    if (!channel || !tile) continue;
    for (const state of voice_states) {
      if (state.user_id !== tile.user_id || (state.guild_id ?? null) !== (channel.guild_id ?? null)) continue;
      if (state.channel_id !== channelId || !matchesTile(tile, state) || useLiveVoice.getState().call?.stageId && stageRole(state) !== "speaker") {
        item.surface.close();
        break;
      }
    }
  }
});
