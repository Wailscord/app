import { t } from "@/i18n";
import { MicrophoneDenyIcon, MicrophoneIcon, MicrophoneSlashIcon } from "@/icons";
import { getLocalVoiceState } from "@/stores/actions/voiceStatus";
import { getChannel } from "@/stores/channel";
import { useVoiceStateStore } from "@/stores/voiceState";
import { openAlert } from "@/views/menus/alert";
import { TrayAudioMenu } from "./DeviceMenu";
import { toggleVoiceMute, useLiveVoice, type LiveCall } from "./liveVoice";
import { useAudio } from "./media";
import { TrayButton } from "./TrayButton";

export function TrayAudio({ call }: { call: LiveCall }) {
  const muted = useAudio((s) => s.deafened || (call.stageMuted ?? s.muted));
  const held = useLiveVoice((s) => s.muteHeld);
  const voice = useVoiceStateStore(() => getLocalVoiceState(getChannel(call.channelId)?.guild_id));
  const local = voice?.channel_id === call.channelId ? voice : undefined;
  const refusal = local?.suppress || !call.canSpeak ? { title: t("FJSZVM"), body: t("etJjgW") } :
    local?.mute ? { title: t("+JQCa/"), body: t("hsNm7d") } : undefined;
  const label = refusal?.title ?? t(held && !muted ? "hSCRqd" : muted ? "NHJxcg" : "sWmtI6");
  const red = muted || !!held || !!refusal;
  return <TrayButton icon={refusal ? MicrophoneDenyIcon : red ? MicrophoneSlashIcon : MicrophoneIcon} label={label} color={red ? "red" : undefined}
    aria-pressed={muted} aria-keyshortcuts="Meta+Shift+M Control+Shift+M" onClick={() => refusal ? openAlert(refusal) : toggleVoiceMute()}
    menu={{ label: t("+ybWO4"), color: red ? "red" : undefined, spacing: 8, render: (close) => <TrayAudioMenu close={close} /> }} />;
}
