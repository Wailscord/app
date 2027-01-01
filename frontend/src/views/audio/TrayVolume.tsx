import type { VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { defaultStreamVolume, setParticipantVolume, toggleParticipantMute, useParticipantAudio } from "@/stores/participantAudio";
import { useCurrentUser } from "@/stores/user";
import { volumePercent } from "@/utils/volume";
import { VolumeControl } from "./VolumeControl";

export function TrayVolume({ focus, stream }: { focus: VoiceState; stream: boolean }) {
  const account = useCurrentUser()?.id;
  const audio = useParticipantAudio((s) => (stream ? s.streams : s.users).get(focus.user_id));
  if (!account || account === focus.user_id) return null;
  const kind = stream ? "stream" : undefined;
  const muted = !!audio?.muted;
  const volume = Math.round(volumePercent(audio?.volume ?? (stream ? defaultStreamVolume : 100)));
  const toggle = () => toggleParticipantMute(account, focus.user_id, kind);
  return <VolumeControl className="trayVolume" buttonClassName="trayEdge" value={volume} max={200} muted={muted}
    label={t(stream ? "pEAl4b" : "m7TNdF")} onToggle={toggle} onChange={(value) => {
      if (value && muted) toggle();
      setParticipantVolume(account, focus.user_id, value, kind);
    }} />;
}
