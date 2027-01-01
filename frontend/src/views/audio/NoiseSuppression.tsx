import { useRef, useState } from "react";
import { Popout, Switch, Text, Tooltip, useFocusLock } from "@/components/common";
import { t } from "@/i18n";
import { WaveformIcon, WaveformSlashIcon } from "@/icons";
import { useDevices } from "./Devices";
import { inputProcessing, microphoneSupport, useAudio } from "./media";
import { MicTest } from "./Previews";

function NoisePanel() {
  const panel = useRef<HTMLDivElement>(null);
  useFocusLock(panel);
  const inventory = useDevices();
  const profile = useAudio((s) => s.inputProfile);
  const processing = useAudio((s) => s.processing);
  const active = useAudio((s) => inputProcessing(s).noiseSuppression);
  const locked = profile !== "custom";
  const reason = t("/tqmfM", { enabled: String(active), inputProfile: profile === "studio" ? "STUDIO" : "VOICE_ISOLATION" });
  return <div ref={panel} className="noisePanel" role="dialog" tabIndex={-1} aria-label={t("WGWHv/")}>
    <Tooltip text={locked ? reason : null} position="right" labelChild={false}>
      <label className="noiseToggle">
        <Text tag="span" variant="body-md/medium" color="text-strong">{t("WGWHv/")}</Text>
        <Switch checked={active} disabled={locked} aria-label={t("WGWHv/")} aria-describedby="noise-info"
          onChange={(noiseSuppression) => useAudio.setState({ processing: { ...processing, noiseSuppression } })} />
      </label>
    </Tooltip>
    <Text id="noise-info" variant="body-sm/normal">Hides sounds such as typing and fans while you speak.</Text>
    <MicTest compact refresh={inventory.refresh} />
  </div>;
}

export function NoiseSuppression() {
  const active = useAudio((s) => inputProcessing(s).noiseSuppression);
  const [open, setOpen] = useState(false);
  if (!microphoneSupport().noiseSuppression) return null;
  const Icon = active ? WaveformIcon : WaveformSlashIcon;
  return <Popout position="top" shouldShow={open} onRequestOpen={() => setOpen(true)} onRequestClose={() => setOpen(false)} renderPopout={() => <NoisePanel />}>
    <NoiseButton icon={Icon} open={open} />
  </Popout>;
}

function NoiseButton({ icon: Icon, open, ...props }: { icon: typeof WaveformIcon; open: boolean }) {
  return <Tooltip text={t("WGWHv/")} shouldShow={!open}>
    <button type="button" className="pbtn_button pbtn_enabled voiceNoise wc-focus-ring" aria-label={t("WGWHv/")} aria-haspopup="dialog" {...props}>
      <Icon size="refresh_sm" />
    </button>
  </Tooltip>;
}
