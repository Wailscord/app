import { useEffect, useRef, useState, type ReactNode } from "react";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { animateEmoji, useUserSetting } from "@/stores/userSettings";
import { imageColors, useGlow } from "./expressionColors";
import { SuperBurst } from "./SuperBurst";

const SIZE = 1600 / 39;

interface Props {
  messageId: string;
  name: string;
  image: string;
  still: string;
  children: ReactNode;
}

export function BurstPreview({ messageId, name, image, still, children }: Props) {
  const reduced = useReducedMotion();
  const enabled = useUserSetting(animateEmoji) && !reduced;
  const color = useGlow({ src: still, load: imageColors })?.[0];
  const graphic = useRef<HTMLSpanElement>(null);
  const [stage, setStage] = useState<"idle" | "loading" | "playing">("idle");
  useEffect(() => {
    if (!enabled || !color) return;
    const timer = setTimeout(() => setStage("loading"), 200);
    return () => clearTimeout(timer);
  }, [enabled, color]);
  const target = graphic.current;
  return <>
    <span ref={graphic} className="burstPreview" data-hidden={enabled && stage === "playing"}>{children}</span>
    {enabled && color && target && stage !== "idle" && <SuperBurst target={target} size={SIZE} art={{ seed: messageId + name, image, color }}
      onStart={() => setStage("playing")} onEnd={() => setStage("idle")} />}
  </>;
}
