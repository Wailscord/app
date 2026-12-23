import { ChannelType, type Channel } from "@/discord/types";
import { getVoiceSessionId, useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { getChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { voiceAppEnabled } from "@/stores/channelActivity";
import { defineStore, readJSON, writeJSON } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { getGuildExperimentBucket, useExperimentStore } from "@/stores/experiments";
import { isJoinedGuild, useGuildStore } from "@/stores/guild";
import type { ReadyPayload } from "@/stores/normalize";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { murmurhash3 } from "@/utils/murmurhash";
import { canJoinCall, voiceEntryAllowed, voiceVerification } from "../calls";

const experiment = murmurhash3("2026-06_guild_rooms");

export function livingRoomBucket(guild: string) {
  const bucket = getGuildExperimentBucket(guild, experiment);
  return bucket >= 1 && bucket <= 5 && isJoinedGuild(guild) ? bucket : 0;
}

export function useLivingRooms(visible = true) {
  const select = () => {
    if (visible) for (const id of useGuildStore.getState().guilds.keys()) if (livingRoomBucket(id)) return true;
    return false;
  };
  useExperimentStore(select);
  return useGuildStore(select);
}

export function roomTreatment(id: string) {
  const channel = getChannel(id);
  const guild = channel?.guild_id;
  if (!guild || channel.type !== ChannelType.GUILD_VOICE) return 0;
  const bucket = livingRoomBucket(guild);
  return bucket && getVoiceSessionId() && useUserStore.getState().authSession && !(channel.application_id && voiceAppEnabled(channel)) &&
    canJoinCall(channel) && voiceEntryAllowed(guild) && !voiceVerification(channel) ? bucket : 0;
}

export function useRoomTreatment(channel: Channel) {
  const select = () => roomTreatment(channel.id);
  useVoiceSessionId();
  useExperimentStore(select);
  useUserStore(select);
  return useAccess(select);
}

export const useRoomView = defineStore(() => ({ v: 0, account: "", grid: false, remember: false }));
const key = (account: string) => `wailscord-living-room:${account}`;

on<ReadyPayload>("READY", ({ user }) => {
  const saved = readJSON<{ remember?: boolean; grid?: boolean } | null>(key(user.id), null);
  const remember = saved?.remember === true;
  useRoomView.setState({ account: user.id, remember, grid: remember && saved?.grid === true });
});

export function changeRoomView(account: string, update: { grid: boolean } | { remember: boolean }) {
  const state = useRoomView.getState();
  if (!account || state.account !== account || getCurrentUserId() !== account) return;
  useRoomView.setState(update);
  const { grid, remember } = useRoomView.getState();
  if (remember || "remember" in update) writeJSON(key(account), { remember, grid: remember && grid });
}
