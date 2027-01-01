import { memo, useEffect, useState } from "react";
import { Text, Field, useFieldIds } from "@/components/common";
import { PlayIcon, StopIcon } from "@/icons";
import { t } from "@/i18n";
import { useSoundPreview } from "@/views/audio/soundPreview";
import type { SoundClip } from "./soundClip";

const Waveform = memo(function Waveform({ bars }: { bars: Float32Array }) {
  return <svg viewBox={`0 0 ${bars.length * 2} 60`} preserveAspectRatio="none" aria-hidden>
    <path stroke="currentColor" d={Array.from(bars, (level, i) => {
      const half = Math.max(1, level * 29);
      return `M${i * 2 + 1} ${30 - half}v${2 * half}`;
    }).join("")} />
  </svg>;
});

export interface Selection { start: number; end: number }

interface TrimmerProps {
  clip: SoundClip;
  selection: Selection;
  volume: number;
  disabled: boolean;
  change?(range: Selection): void;
}

export function SoundTrimmer({ clip, selection, volume, disabled, change }: TrimmerProps) {
  const ids = useFieldIds();
  const { start, end } = selection;
  const { duration, bars, buffer } = clip;
  const { toggle, playing, stop, error } = useSoundPreview();
  const [cursor, setCursor] = useState(start);
  useEffect(() => { if (disabled) stop(); }, [disabled, stop]);
  const seek = (position: number) => {
    stop();
    setCursor(Math.max(start, Math.min(end, position)));
  };
  const move = (side: "start" | "end", ms: number) => {
    const range = side === "start" ? { start: Math.min(ms, end - 1), end } : { start, end: Math.max(ms, start + 1) };
    stop();
    setCursor(range.start);
    change?.(range);
  };
  const percent = (ms: number) => `${100 * ms / duration}%`;
  const seconds = (ms: number) => `${(ms / 1000).toFixed(2)}s`;
  const play = () => toggle({ id: "preview", volume, buffer, start: cursor >= end ? start : cursor, end, progress: setCursor });
  return <Field ids={ids} label={t("CCRKNz")}>
    <div className="soundPreviewPlayer">
      <div className="soundTransport">
        <button type="button" className="wc-focus-ring" disabled={disabled} onClick={play} aria-label={t(playing ? "hHBkuG" : "RscU7I")}>
          {playing ? <StopIcon size="xs" /> : <PlayIcon size="xs" />}
        </button>
        <Text tag="span" tabularNumbers variant="body-xs/normal" color={end - start > 5000 ? "text-feedback-warning" : "text-feedback-positive"}>{seconds(end - start)}</Text>
      </div>
      <div className="soundWave" dir="ltr">
        <Waveform bars={bars} />
        <div className="soundRegion" style={{ left: percent(start), right: percent(duration - end) }} />
        <input type="range" className="soundCursor" min={0} max={duration} value={Math.round(cursor)} disabled={disabled}
          aria-label={t("CCRKNz")} aria-valuetext={seconds(cursor)} onChange={(e) => seek(e.currentTarget.valueAsNumber)} />
        {change && (["start", "end"] as const).map((side) => <input key={side} type="range" className={`soundHandle soundHandle-${side}`}
          aria-label={t(side === "start" ? "6dGmCD" : "j2RuXF")} value={selection[side]} aria-valuetext={seconds(selection[side])}
          title={seconds(selection[side])} min={0} max={duration} disabled={disabled}
          onChange={(e) => move(side, e.currentTarget.valueAsNumber)} />)}
      </div>
    </div>
    {end - start > 5000 && <Text variant="body-sm/normal" color="text-feedback-warning" role="status">Select up to 5 seconds.</Text>}
    {error && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{error}</Text>}
  </Field>;
}
