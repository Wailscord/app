import type { AnimationItem } from "lottie-web/build/player/lottie_light_canvas";
import { useEffect, useEffectEvent, useRef } from "react";

export type LottieArt = () => Promise<{ default: unknown }>;

export function useLottie(art: LottieArt, segments: readonly (readonly [from: number, to: number])[] | undefined, onSegment: (index: number) => void, onEnd: () => void) {
  const container = useRef<HTMLDivElement>(null);
  const started = useEffectEvent(onSegment);
  const ended = useEffectEvent(onEnd);
  const load = useEffectEvent(art);
  const ranges = useEffectEvent(() => segments);
  useEffect(() => {
    const node = container.current;
    if (!node) return;
    let animation: AnimationItem | undefined;
    let cancelled = false, index = 0;
    const next = () => {
      const list = ranges();
      if (!list || index >= list.length) return ended();
      started(index);
      animation?.playSegments([...list[index++]] as [number, number], true);
    };
    async function start(target: HTMLElement) {
      const [data, { default: player }] = await Promise.all([load(), import("lottie-web/build/player/lottie_light_canvas")]);
      if (cancelled) return;
      animation = player.loadAnimation({
        container: target, animationData: structuredClone(data.default), renderer: "canvas", loop: false, autoplay: !ranges(),
        rendererSettings: { dpr: Math.min(2, window.devicePixelRatio || 1) },
      });
      animation.addEventListener("complete", next);
      if (ranges()) animation.addEventListener("DOMLoaded", next);
    }
    void start(node).catch(() => { if (!cancelled) ended(); });
    return () => { cancelled = true; animation?.destroy(); };
  }, []);
  return container;
}
