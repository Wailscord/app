import type { AnimationItem } from "lottie-web/build/player/lottie_light";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { emojiImageURL } from "@/markdown/emojiImage";
import { animateEmoji, useUserSetting } from "@/stores/userSettings";
import { emojiURL } from "@/utils/cdn";
import type { Visual } from "./voiceEffectVisuals";

interface EffectArt { assets: { p?: string }[] }

const files = import.meta.glob<EffectArt>("./effects/*.json", { import: "default" });
const loadPlayer = () => import("lottie-web/build/player/lottie_light");

export const preloadEffectPlayer = () => void loadPlayer().catch(() => undefined);

export function VoiceEffectArt({ visual: { emoji, kind, variant }, fallback }: { visual: Visual; fallback: ReactNode }) {
  const container = useRef<HTMLSpanElement>(null);
  const [failed, setFailed] = useState(false);
  const animate = useUserSetting(animateEmoji);
  const image = emoji.id ? emojiURL(emoji.id, animate && emoji.animated, 32) : emojiImageURL(emoji.name);
  const premium = kind === "premium";
  const file = `./effects/${premium ? `premium-${variant}` : "basic"}.json`;
  useEffect(() => {
    let animation: AnimationItem | undefined;
    let cancelled = false;
    async function play() {
      const [art, { default: player }] = await Promise.all([files[file](), loadPlayer()]);
      if (cancelled || !container.current) return;
      const data = structuredClone(art);
      data.assets[0].p = image;
      animation = player.loadAnimation({ container: container.current, animationData: data, renderer: "svg", loop: false,
        rendererSettings: { preserveAspectRatio: "xMidYMax slice" } });
      if (premium) animation.setSpeed(0.8);
    }
    play().catch(() => { if (!cancelled) setFailed(true); });
    return () => {
      cancelled = true;
      animation?.destroy();
    };
  }, [file, image, premium]);
  return failed || !image ? fallback : <span ref={container} className="voiceEffectArt" />;
}
