import { useEffect, useState } from "react";
import { AppService } from "@/platform/native";
import { coveredByPush, isSoundDisabled, OUTGOING_RING_SOUND, RING_SOUND, soundURL, useNotificationSettingsStore, type AlertSound } from "@/stores/notifications";
import type { IncomingRing } from "@/stores/voiceState";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { useAudio } from "./media";

let attention = Promise.resolve();

function setAttention(accountId: string, channelId: string, messageId: string | null) {
  attention = attention.then(() => AppService.setCallAttention(accountId, channelId, messageId))
    .catch((error: unknown) => console.error("[calls] Could not update Dock attention", error));
}

export const playRing = (sound: typeof RING_SOUND | typeof OUTGOING_RING_SOUND) => loopSound(sound).stop;

export function loopSound(sound: AlertSound, volume = 1) {
  const audio = new Audio(soundURL(sound));
  audio.loop = true;
  audio.volume = volume;
  let stopped = false;
  function play() {
    window.removeEventListener("pointerdown", play);
    window.removeEventListener("keydown", play);
    void audio.play().catch((error: unknown) => {
      if (stopped) return;
      if (error instanceof DOMException && error.name === "NotAllowedError") {
        window.addEventListener("pointerdown", play, { once: true });
        window.addEventListener("keydown", play, { once: true });
      } else console.warn("[calls] Could not play the ringtone", error);
    });
  }
  play();
  return { audio, stop() {
    stopped = true;
    window.removeEventListener("pointerdown", play);
    window.removeEventListener("keydown", play);
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  } };
}

export function RingAlerts({ ring }: { ring: IncomingRing }) {
  const settings = useNotificationSettingsStore((s) => s.settings);
  const stream = useStreamerMode();
  const deafened = useAudio((s) => s.deafened);
  const [covered] = useState(coveredByPush);
  const sound = !covered && !deafened && !isSoundDisabled(RING_SOUND);
  const flash = settings.desktopType !== "NEVER" && settings.taskbarFlash && !(stream.enabled && stream.disableNotifications);
  useEffect(() => {
    if (sound) return playRing(RING_SOUND);
  }, [sound]);
  useEffect(() => {
    if (!flash) return;
    setAttention(ring.accountId, ring.channelId, ring.messageId);
    return () => setAttention(ring.accountId, "0", null);
  }, [flash, ring]);
  return null;
}
