import type { VoiceState } from "@/discord/types";
import type { MessageKey } from "@/i18n";
import { HeadphonesDenyIcon, HeadphonesSlashIcon, MicrophoneDenyIcon, MicrophoneSlashIcon } from "@/icons";

interface VoiceStatus {
  icon: typeof HeadphonesDenyIcon;
  label: MessageKey;
  server?: boolean;
}

export function voiceStatusOf(state: VoiceState, muted: boolean): VoiceStatus | undefined {
  if (state.deaf) return { icon: HeadphonesDenyIcon, label: "btxSdB", server: true };
  if (state.self_deaf) return { icon: HeadphonesSlashIcon, label: "NjmiOL" };
  if (state.mute) return { icon: MicrophoneDenyIcon, label: "uLddbQ", server: true };
  if (muted) return { icon: MicrophoneDenyIcon, label: "9F+xJU" };
  if (state.self_mute) return { icon: MicrophoneSlashIcon, label: "tjtv3P" };
}
