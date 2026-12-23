import { subscribeLocale, t } from "@/i18n";
import { drawsWindowButtons } from "@/platform/phone";
import { AppService, NativeEvents, type CallTray } from "@/platform/native";
import { useVoiceStateStore } from "@/stores/voiceState";
import { getLocalVoiceState } from "@/stores/actions/voiceStatus";
import { getChannel } from "@/stores/channel";
import { getCurrentUserId } from "@/stores/user";
import { openSettings } from "@/views/settings/store";
import { conversationName } from "@/views/search/resolver";
import { leaveVoice, toggleVoiceMute, useLiveVoice } from "./liveVoice";
import { toggleDeafen, useAudio } from "./media";
import { isSpeaking, watchSpeakers } from "./speaking";

const APP = { appName: "Discord" };

export function callTray(): CallTray | null {
  const { call } = useLiveVoice.getState(), me = getCurrentUserId();
  if (!call || !me) return null;
  const channel = getChannel(call.channelId);
  const state = getLocalVoiceState(channel?.guild_id), { muted, deafened } = useAudio.getState();
  const mute = state?.suppress ? { label: t("FJSZVM"), checked: true, enabled: false } : state?.mute ? { label: t("uLddbQ"), checked: true, enabled: false }
    : { label: t("w4m945"), checked: muted || deafened, enabled: true };
  const deafen = state?.deaf ? { label: t("btxSdB"), checked: true, enabled: false } : { label: t("wjcRFX"), checked: deafened, enabled: true };
  return { icon: deafen.checked ? "deafened" : mute.checked ? "muted" : isSpeaking(me) ? "speaking" : "connected", mute, deafen,
    open: t("zjuWNH", APP), settings: t("JO5lXN").replace("&&", "&"), quit: t("VuK9sC", APP), disconnect: t("6vrfgt"), channel: channel ? conversationName(channel) : "Wailscord" };
}

function installTrayLabels() {
  if (!drawsWindowButtons) return () => undefined;
  const label = () => { void AppService.setTrayLabels(t("zjuWNH", APP), t("VuK9sC", APP)).catch(() => undefined); };
  label();
  return subscribeLocale(label);
}

export function installCallTray() {
  let last = "null";
  const update = () => {
    const tray = callTray(), next = JSON.stringify(tray);
    if (next === last) return;
    last = next;
    void AppService.setCallTray(tray).catch(() => undefined);
  };
  const stop = [useLiveVoice.subscribe(update), useAudio.subscribe(update), useVoiceStateStore.subscribe(update), watchSpeakers(update),
    NativeEvents.onCallTray((action) => {
      if (action === "mute") toggleVoiceMute();
      else if (action === "deafen") toggleDeafen();
      else if (action === "disconnect") leaveVoice();
      else openSettings("voice-video");
    }), installTrayLabels()];
  update();
  return () => {
    for (const end of stop) end();
    if (last !== "null") void AppService.setCallTray(null).catch(() => undefined);
  };
}
