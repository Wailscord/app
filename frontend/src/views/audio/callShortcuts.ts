import { useEffect, useEffectEvent } from "react";
import { ChannelType, type Channel } from "@/discord/types";
import { channelPath, getRoute, navigate } from "@/router";
import { switchToOpenChannelTab } from "@/router/channelTabs";
import { getChannel } from "@/stores/channel";
import { useUIState } from "@/views/uiState";
import { callURL } from "./calls";
import { useLiveVoice } from "./liveVoice";

type Shortcut = "toggleCamera" | "toggleScreen" | "disconnectVoice" | "soundboard" | "soundboardHold" | "toggleVoiceChat";
type Control = Shortcut | "openVoiceChat";
const controls = new Set<(action: Control) => boolean>();

export function useCallControl(action: Control, run: () => void | false) {
  const receive = useEffectEvent(run);
  useEffect(() => {
    const listener = (key: Control) => action === key && receive() !== false;
    controls.add(listener);
    return () => { controls.delete(listener); };
  }, [action]);
}

function dispatchControl(action: Control) {
  for (const handle of controls) if (handle(action)) return true;
  return false;
}

export function openVoiceChat(channel: Channel) {
  const route = getRoute();
  if (route.name === "channel" && route.channelId === channel.id && dispatchControl("openVoiceChat")) return;
  navigate(channelPath(channel.guild_id ?? null, channel.id));
  const ui = useUIState.getState();
  if (!ui.voiceChats[channel.id]) ui.toggleVoiceChat(channel.id);
}

export function runCallShortcut(action: Shortcut | "returnToVoice") {
  const call = useLiveVoice.getState().call;
  if (!call) return;
  if (action !== "disconnectVoice" && (call.phase !== "connected" || !callURL(call.channelId))) return;
  if (action === "returnToVoice") {
    const channel = getChannel(call.channelId);
    if (!channel) return;
    const guild = channel.guild_id ?? null;
    if (!switchToOpenChannelTab(channel.id)) navigate(channelPath(guild, channel.id));
    requestAnimationFrame(() => {
      if (useLiveVoice.getState().call?.channelId !== channel.id) return;
      const selector = guild ? `[data-channel-row="${channel.id}"]` : `.dm_link[href="${channelPath(null, channel.id)}"]`;
      document.querySelector(selector)?.scrollIntoView({ block: "nearest" });
    });
    return;
  }
  if (action === "toggleVoiceChat" && getChannel(call.channelId)?.type !== ChannelType.GUILD_VOICE) return;
  if (dispatchControl(action)) return true;
  if (action === "toggleVoiceChat") useUIState.getState().toggleVoiceChat(call.channelId);
}
