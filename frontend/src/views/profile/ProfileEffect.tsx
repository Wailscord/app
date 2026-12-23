import { memo, useMemo, useState, useSyncExternalStore } from "react";
import { useDeadline } from "@/components/common/useDeadline";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { ShopItem } from "@/stores/actions/shop";
import { effectFrame, effectLayers, effectPlayback, effectSource, type EffectLayer } from "./profileEffectTimeline";
import { useProfileArt } from "./useProfileArt";
import "./profileEffect.css";

function subscribeFocus(change: () => void) {
  const controller = new AbortController();
  const { signal } = controller;
  window.addEventListener("focus", change, { signal });
  window.addEventListener("blur", change, { signal });
  document.addEventListener("visibilitychange", change, { signal });
  return () => controller.abort();
}

function hasFocus() {
  return !document.hidden && document.hasFocus();
}

function Still({ item }: { item: ShopItem }) {
  const [failed, setFailed] = useState<string[]>();
  const reduced = effectSource(item.reducedMotionSrc);
  const src = reduced && !failed?.includes(reduced) ? reduced : effectSource(item.staticFrameSrc);
  if (!src || failed?.includes(src)) return null;
  return <img key={src} src={src} alt="" aria-hidden onError={() => setFailed((urls) => [...(urls ?? []), src])} />;
}

function restart(image: HTMLImageElement | null) {
  if (image) image.src = image.src;
}

const Animation = memo(function Animation({ layers }: { layers: readonly EffectLayer[] }) {
  const [origin] = useState(() => Date.now() + 500);
  const now = Date.now();
  const { visible, next } = effectFrame(layers, now - origin);
  useDeadline(Math.max(now + 1000 / 24, origin + next));
  return visible.map(({ key, layer }) => <img key={key} src={layer.src} alt="" aria-hidden
    ref={layer.loop && layer.loopDelay ? restart : undefined} style={{ top: layer.y, left: layer.x }} />);
});

export function ProfileEffect({ item, hovering, autoPlay = true, dimOnHover = true }: {
  item: ShopItem; hovering: boolean; autoPlay?: boolean; dimOnHover?: boolean;
}) {
  const focused = useSyncExternalStore(subscribeFocus, hasFocus, () => false);
  const reduced = useReducedMotion();
  const [random] = useState(Math.random);
  const mode = effectPlayback(item, focused, reduced, autoPlay, hovering);
  const layers = useMemo(() => mode === "animate" ? effectLayers(item.effects, random) : [], [mode, item.effects, random]);
  const sources = useMemo(() => layers.map((layer) => layer.src), [layers]);
  const images = useProfileArt(sources);
  const ready = useMemo(() => images && layers.filter((layer) => images.has(layer.src)), [images, layers]);
  if (mode === "hidden" || (layers.length && !ready)) return null;
  const label = typeof item.accessibilityLabel === "string" ? item.accessibilityLabel : undefined;
  return <div className={hovering && dimOnHover ? "profileEffects hovered" : "profileEffects"}
    role="img" aria-label={label} aria-hidden={!label}>
    <div className="profileEffectsInner">
      {ready?.length ? <Animation layers={ready} /> : <Still item={item} />}
    </div>
  </div>;
}
