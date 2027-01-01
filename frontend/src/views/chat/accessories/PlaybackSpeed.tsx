import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ContextMenu, Popout, Text, useClickOutside } from "@/components/common";
import { t } from "@/i18n";
import { useExperimentBucket } from "@/stores/experiments";

const speeds = [0.5, 0.75, 1, 1.2, 1.5, 2, 3];

function keepKeys(event: KeyboardEvent) {
  if (/^(?: |ArrowLeft|ArrowRight|\d)$/.test(event.key)) event.stopPropagation();
}

interface SpeedProps { rate: number; fullscreen: boolean; onChange(rate: number): void; onOpenChange(open: boolean): void }

export function PlaybackSpeed({ rate, fullscreen, onChange, onOpenChange }: SpeedProps) {
  const enabled = useExperimentBucket("2026-10-video-player-playback-speed") === 1;
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const show = useCallback((next: boolean) => { setOpen(next); onOpenChange(next); }, [onOpenChange]);
  const close = useCallback(() => show(false), [show]);
  const roots = useMemo(() => [root], []);
  useClickOutside(roots, close, open && fullscreen);
  if (!enabled) return null;
  const label = t("ZwPhbB");
  const menu = (done: () => void) => <div onKeyDown={keepKeys}>
    <ContextMenu inline className="playbackSpeedMenu" aria-label={label} onClose={done} items={speeds.map((speed) => (
      { type: "radio", id: String(speed), label: `${speed}x`, checked: speed === rate, action: () => { onChange(speed); done(); } }))} />
  </div>;
  return <span ref={root} className="playbackSpeedControl">
    <Popout position="top" align="right" shouldShow={open && !fullscreen} onRequestClose={close} renderPopout={({ closePopout }) => menu(closePopout)}>
      <button type="button" className="videoSpeed wc-focus-ring" data-custom={rate !== 1} aria-label={label} aria-haspopup="menu" aria-expanded={open}
        onKeyDown={keepKeys} onClick={() => show(!open)}>
        <Text tag="span" aria-hidden variant="body-sm/semibold" color="none" tabularNumbers>{rate}x</Text>
      </button>
    </Popout>
    {open && fullscreen && <div className="playbackSpeedFullscreen">{menu(close)}</div>}
  </span>;
}
