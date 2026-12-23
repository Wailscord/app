import { useEffect } from "react";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { DiscordService } from "@/platform/native";
import { Permissions } from "@/utils/permissions";
import { getChannel } from "../channel";
import { channelBarrier, useAccess } from "../channelAccess";
import { defineStore, touch, type Versioned } from "../core";
import { on } from "../dispatcher";
import { getEmojis, getGuild, getGuilds } from "../guild";
import { getMember } from "../member";
import type { ReadyPayload } from "../normalize";
import { can } from "../permission";
import { getCurrentUser } from "../user";
import { getVoiceState, useVoiceStateStore } from "../voiceState";
import { DiscordAPIError, requestInSession } from "./messages";

export const VOICE_STATUS_LIMIT = 500;

interface VoiceInfoState extends Versioned {
  sessionId?: string;
  requests: Map<string, Promise<void>> | null;
}

const useVoiceInfo = defineStore<VoiceInfoState>(() => ({ v: 0, requests: null }));

on<ReadyPayload>("READY", ({ session_id }) => {
  useVoiceInfo.getState().sessionId = session_id;
  useVoiceInfo.getState().requests = new Map();
  touch(useVoiceInfo);
});
on("CONNECTION_CLOSED", () => {
  useVoiceInfo.getState().requests = null;
  touch(useVoiceInfo);
});
on("RESUMED", () => {
  useVoiceInfo.getState().requests = new Map();
  touch(useVoiceInfo);
});
on<{ id: string }>(["GUILD_CREATE", "GUILD_DELETE"], ({ id }) => {
  useVoiceInfo.getState().requests?.delete(id);
});

export function getVoiceSessionId() {
  const { requests, sessionId } = useVoiceInfo.getState();
  return requests ? sessionId : undefined;
}

export const useVoiceSessionId = () => useVoiceInfo(getVoiceSessionId);

export function getLocalVoiceState(guildId: string | null | undefined) {
  const sessionId = getVoiceSessionId();
  const me = getCurrentUser();
  if (!sessionId || !me) return;
  const state = getVoiceState(guildId, me.id);
  if (state?.session_id === sessionId) return state;
}

function visibleVoiceChannel(id: string) {
  const channel = getChannel(id);
  if (channel?.type === ChannelType.GUILD_VOICE && channel.guild_id && !channelBarrier(channel, channel.guild_id)) return channel;
}

export function requestVoiceInfo(channelId: string) {
  const { requests } = useVoiceInfo.getState();
  const guildId = visibleVoiceChannel(channelId)?.guild_id;
  if (!requests || !guildId || requests.has(guildId)) return;
  const request = DiscordService.gatewaySend(43, { guild_id: guildId, fields: ["status", "voice_start_time"] });
  requests.set(guildId, request);
  void request.catch((error: unknown) => {
    if (useVoiceInfo.getState().requests !== requests || requests.get(guildId) !== request) return;
    requests.delete(guildId);
    console.error("[voice] Could not request channel information", error);
  });
}

export function useVoiceStatusChannel(id: string) {
  const channel = useAccess(() => visibleVoiceChannel(id));
  const requests = useVoiceInfo((s) => s.requests);
  useEffect(() => {
    if (channel && requests) requestVoiceInfo(channel.id);
  }, [channel, requests]);
  return channel;
}

function voiceStatusAction(channel: Channel | undefined): "set" | "clear" | undefined {
  const sessionId = getVoiceSessionId();
  const me = getCurrentUser();
  if (!me || !sessionId || !channel) return;
  const voice = getVoiceState(channel.guild_id, me.id);
  if (voice?.channel_id === channel.id && voice.session_id === sessionId) {
    if (can(Permissions.CONNECT | Permissions.SET_VOICE_CHANNEL_STATUS, channel)) return "set";
  } else if (channel.status && can(Permissions.MANAGE_CHANNELS, getGuild(channel.guild_id)) && can(Permissions.MANAGE_CHANNELS, channel)) {
    return "clear";
  }
}

export function useVoiceStatusAction(id: string) {
  const select = () => voiceStatusAction(visibleVoiceChannel(id));
  useVoiceInfo(select);
  useVoiceStateStore(select);
  return useAccess(select);
}

function canUseEmoji(channel: Channel, id: string) {
  const me = getCurrentUser();
  if (!me) return false;
  for (const guild of getGuilds()) {
    const emoji = getEmojis(guild.id).find((item) => item.id === id);
    if (!emoji) continue;
    if (emoji.available === false) return false;
    const external = guild.id !== channel.guild_id;
    if ((external || emoji.animated) && !me.premium_type) return false;
    if (external && !can(Permissions.USE_EXTERNAL_EMOJIS, channel)) return false;
    const member = getMember(guild.id, me.id);
    return !emoji.roles?.length || emoji.roles.some((role) => member?.roles.includes(role));
  }
  return false;
}

export async function updateVoiceStatus(id: string, change: { action: "set"; status: string } | { action: "clear" }) {
  const channel = visibleVoiceChannel(id);
  if (!channel || voiceStatusAction(channel) !== change.action) throw new Error(t("RW4lJz"));
  const status = change.action === "clear" ? "" : change.status;
  if (status.length > VOICE_STATUS_LIMIT) throw new Error(t("l8rYLt"));
  if (/[\r\n]/.test(status)) throw new Error(t("4l5wd2"));
  for (const match of status.matchAll(/<a?:[\w+-]+:(\d+)>/g)) {
    if (!canUseEmoji(channel, match[1])) throw new Error(t("a0FPOb"));
  }
  const response = await requestInSession("PUT", `/channels/${id}/voice-status`, { status });
  if (response.status !== 204) throw new DiscordAPIError(response.status, response.body);
}
