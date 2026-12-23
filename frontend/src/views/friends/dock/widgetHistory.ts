import { useEffect } from "react";
import { getRoute, onRouteChange, type Route } from "@/router";
import { getChannel, getCurrentUserId, useUserStore, useVoiceStateStore } from "@/stores";
import { getLocalVoiceState } from "@/stores/actions/voiceStatus";
import { defineStore, readJSON, writeJSON } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { snowflake } from "@/utils/snowflake";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { guildRoomAllowed, type ChannelTab } from "./widgetChannelAccess";
import { useMessageProjection } from "./widgetRoomMessages";

const key = (account: string) => `RecentVoiceChannelStore:${account}`;
const limit = 10;
export const useRoomHistory = defineStore(() => ({ v: 0, messages: [] as string[], voice: [] as string[] }));

function restore(value: unknown): string[] {
  const ids: string[] = [];
  if (Array.isArray(value)) for (const id of value) {
    if (snowflake(id) && !ids.includes(id)) ids.push(id);
    if (ids.length === limit) break;
  }
  return ids;
}

on("LOGOUT", () => {
  const account = getCurrentUserId();
  if (account) globalThis.localStorage?.removeItem(key(account));
});

export function useWidgetHistory() {
  useMessageProjection();
  const account = useUserStore(state => state.currentUserId);
  const auth = useUserStore(state => state.authSession);
  useEffect(() => {
    if (!account || !auth) return;
    const saved = readJSON<{ textChannelHistory?: unknown; voiceChannelHistory?: unknown } | null>(key(account), null);
    useRoomHistory.setState({ messages: restore(saved?.textChannelHistory), voice: restore(saved?.voiceChannelHistory) });
    function remember(tab: ChannelTab, id: string, guildId: string) {
      const history = useRoomHistory.getState();
      if (history[tab][0] === id || getCurrentUserId() !== account || !account || useUserStore.getState().authSession !== auth ||
        hidePersonalInformation(useStreamerMode.getState())) return;
      const channel = getChannel(id);
      if (!channel || channel.guild_id !== guildId || !guildRoomAllowed(channel, tab)) return;
      const next = history[tab].filter(previous => previous !== id);
      next.unshift(id);
      if (next.length > limit) next.length = limit;
      useRoomHistory.setState({ [tab]: next });
      const { messages, voice } = useRoomHistory.getState();
      writeJSON(key(account), { textChannelHistory: messages, voiceChannelHistory: voice });
    }
    function selected(route: Route) {
      if (route.name === "channel" && route.guildId && route.channelId) remember("messages", route.threadId ?? route.channelId, route.guildId);
    }
    function connected() {
      const { call } = useLiveVoice.getState();
      if (call?.phase !== "connected") return;
      const guildId = getChannel(call.channelId)?.guild_id;
      if (guildId && getLocalVoiceState(guildId)?.channel_id === call.channelId) remember("voice", call.channelId, guildId);
    }
    selected(getRoute());
    connected();
    const removeRoute = onRouteChange(selected);
    const removeCall = useLiveVoice.subscribe(connected);
    const removeVoice = useVoiceStateStore.subscribe(connected);
    return () => { removeRoute(); removeCall(); removeVoice(); };
  }, [account, auth]);
}
