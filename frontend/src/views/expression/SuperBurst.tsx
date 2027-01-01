import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLottie } from "@/views/party/lottie";
import { loadBurst, type BurstArt } from "./burstArt";
import "./superBurst.css";

const idle = () => undefined;

interface EffectProps {
  art: BurstArt;
  size: number;
  onStart(): void;
  onEnd(): void;
}

function BurstEffect({ art, size, onStart, onEnd }: EffectProps) {
  const width = size * 7.5;
  async function load() {
    const data = await loadBurst(art);
    onStart();
    return data;
  }
  return <div ref={useLottie(load, undefined, idle, onEnd)} style={{ width, height: width, transform: `translateY(${(width + size) / 2}px)` }} />;
}

export function SuperBurst({ target, ...effect }: EffectProps & { target: HTMLElement }) {
  const [center, setCenter] = useState<{ x: number; y: number }>();
  useLayoutEffect(() => {
    const { left, top, width, height } = target.getBoundingClientRect();
    setCenter({ x: left + width / 2, y: top + height / 2 });
  }, [target]);
  const { size } = effect;
  return center && createPortal(<div className="superBurst" aria-hidden style={{ left: center.x, top: center.y, width: size, height: size }}>
    <BurstEffect {...effect} />
  </div>, target.ownerDocument.body);
}
