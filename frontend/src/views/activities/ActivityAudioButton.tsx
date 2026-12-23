import { Button } from "@/components/common";
import { t } from "@/i18n";
import { VoiceNormalIcon, VoiceXIcon } from "@/icons";

export function ActivityAudioButton({ audible, muted, onChange }: { audible: boolean; muted: boolean; onChange(muted: boolean): void }) {
  if (!audible && !muted) return null;
  const label = t(muted ? "w7c5Vj" : "+fnDnf");
  return <Button variant="overlay-secondary" size="small" icon={muted ? VoiceXIcon : VoiceNormalIcon} aria-label={label} title={label}
    onMouseDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); onChange(!muted); }} />;
}
