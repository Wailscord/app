import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import { VoiceNormalIcon, VoiceXIcon } from "@/icons";

const PAUSE_DELAY = 400;

export function StorePreview({ video, poster, playing }: { video: string; poster?: string; playing: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [muted, setMuted] = useState(true);
  const reduced = useReducedMotion();
  const active = playing && !reduced;
  useEffect(() => {
    const element = ref.current;
    if (!active || !element) return;
    if (Number.isFinite(element.duration)) element.currentTime = 0;
    element.volume = 0.3;
    void element.play().catch(() => undefined);
    return () => { setTimeout(() => { if (!element.matches(".storeTile:hover *")) element.pause(); }, PAUSE_DELAY); };
  }, [active]);
  if (failed) return <img className="storeTileCover" src={poster} alt="" />;
  const shown = active && loaded;
  const Icon = muted ? VoiceXIcon : VoiceNormalIcon;
  return <>
    <video ref={ref} className="storeTileCover" src={video} muted={muted} loop playsInline preload="none" aria-hidden
      onLoadedMetadata={() => setLoaded(true)} onError={() => setFailed(true)} />
    <img className="storeTileCover storeTilePoster" data-hidden={shown} src={poster} alt="" />
    <button type="button" className="storeTileMute wc-focus-ring" data-shown={shown} tabIndex={shown ? 0 : -1} aria-label={t(muted ? "YqAjXy" : "w4m945")}
      onClick={(event) => { event.stopPropagation(); setMuted(!muted); }}><Icon size="custom" width={20} height={20} color="var(--white)" /></button>
  </>;
}
