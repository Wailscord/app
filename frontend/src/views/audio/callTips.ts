import { useEffect } from "react";
import { create } from "zustand";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { watchDeviceSwitch } from "./deviceSuggestions";
import { pictureConnection, useLiveVoice } from "./liveVoice";
import { useMutedSpeech } from "./mutedSpeech";

const SWITCH_TIME = 5000, MUTED_TIME = 2500, MUTED_PAUSE = 120_000;

interface Tips {
  audioinput?: string;
  audiooutput?: string;
  muted?: boolean;
}

export const useCallTips = create<Tips>(() => ({}));

export function dismissSwitch(kind: "audioinput" | "audiooutput") { useCallTips.setState({ [kind]: undefined }); }

export function useWatchCallTips() {
  const channelId = useLiveVoice((s) => s.call?.phase === "connected" ? s.call.channelId : undefined);
  const connection = channelId && pictureConnection(channelId);
  useEffect(() => {
    if (!connection) return;
    const timers = new Map<keyof Tips, number>();
    function show(key: keyof Tips, value: Tips[typeof key], time: number) {
      window.clearTimeout(timers.get(key));
      useCallTips.setState({ [key]: value });
      timers.set(key, window.setTimeout(() => useCallTips.setState({ [key]: undefined }), time));
    }
    const stopDevices = navigator.mediaDevices && watchDeviceSwitch(navigator.mediaDevices, (kind, name) => {
      if (!hidePersonalInformation(useStreamerMode.getState())) show(kind, name, SWITCH_TIME);
    });
    let last = -Infinity;
    const stopSpeech = useMutedSpeech.subscribe(({ at }) => {
      const tips = useCallTips.getState();
      if (at - last < MUTED_PAUSE || document.hidden || tips.audioinput || tips.audiooutput) return;
      last = at;
      show("muted", true, MUTED_TIME);
    });
    return () => {
      stopDevices?.();
      stopSpeech();
      for (const timer of timers.values()) window.clearTimeout(timer);
      useCallTips.setState({}, true);
    };
  }, [connection]);
}
