import { useEffect, useEffectEvent, useRef, useState } from "react";
import { BoostGemIcon } from "@/icons";
import { Clickable } from "@/components/common";
import { Layer } from "@/components/common/layer/Layer";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import { updatePartySettings } from "@/stores/partyMode";
import { assetURL } from "@/utils";
import { openSettings } from "@/views/settings/store";
import { fireConfetti, fireConfettiFrom } from "./confetti";
import { useLottie } from "./lottie";
import "./party.css";

const CORNERS = ["topLeft", "topRight", "bottomLeft", "bottomRight"] as const;
type Corner = typeof CORNERS[number];
const SIZE = 196;
const BOOST = { count: 20, sizes: [14, 28] } as const;
const LEAF: Record<"topLeft" | "topRight", { x: number; y: number; spin: number; sprite: string }> = {
  topLeft: { x: 100, y: 144, spin: 1, sprite: "d03486255966663c.svg" },
  topRight: { x: 90, y: 144, spin: -1, sprite: "c16bfbbdeef06f25.svg" },
};
const ENTER = [0, 22] as const, CONFETTI = [23, 119] as const, PEEL = [120, 160] as const, FALL = [161, 163] as const, EXIT = [164, 200] as const;
const art = () => import("./cannon.json");

function Leaf({ corner, onClick, onEnd }: { corner: "topLeft" | "topRight"; onClick(): void; onEnd(): void }) {
  const { x, y, spin, sprite } = LEAF[corner];
  const node = useRef<HTMLButtonElement>(null);
  const ended = useEffectEvent(onEnd);
  useEffect(() => {
    const fall = node.current?.animate([{ transform: "none" }, { transform: `translateY(${innerHeight}px) rotate(${spin * 300}deg)` }], { duration: 3000, easing: "ease-in", fill: "forwards" });
    fall?.addEventListener("finish", () => ended());
    return () => fall?.cancel();
  }, [spin]);
  const mask = `url("${assetURL(sprite)}") center / contain no-repeat`;
  return <button ref={node} type="button" tabIndex={-1} className="partyLeaf" aria-label={t("AtCukI")} onClick={onClick}
    style={{ top: y, left: corner === "topLeft" ? x : `calc(100vw - ${SIZE - x}px)`, mask, WebkitMask: mask }} />;
}

function Cannon({ onDone }: { onDone(): void }) {
  const [corner] = useState<Corner>(() => CORNERS[Math.floor(Math.random() * CORNERS.length)]);
  const [falling, setFalling] = useState(false);
  const [gone, setGone] = useState(false);
  const top = corner === "topLeft" || corner === "topRight";
  const left = corner === "topLeft" || corner === "bottomLeft";
  const segments = top ? [ENTER, CONFETTI, PEEL, FALL, EXIT] : [ENTER, CONFETTI, EXIT];
  const reveal = () => {
    updatePartySettings({ settingsVisible: true });
    openSettings("party-mode");
    onDone();
  };
  const container = useLottie(art, segments, (index) => {
    if (segments[index] === FALL) setFalling(true);
    if (segments[index] !== CONFETTI) return;
    const box = container.current?.getBoundingClientRect();
    if (!box) return;
    const x = left ? 1 : -1, y = top ? 1 : -1;
    fireConfetti(box.left + (left ? SIZE - 11 : 11), box.top + (top ? SIZE - 125 : 125), { ...BOOST, velocity: { x: [10 * x, 80 * x], y: [80 * y, 180 * y] } });
  }, () => { setGone(true); if (!falling) onDone(); });
  return <Layer>
    {!gone && <Clickable className="partyCannon" data-corner={corner} aria-label={t("AtCukI")} onClick={reveal}><div ref={container} className="partyCannonArt" /></Clickable>}
    {falling && top && <Leaf corner={corner} onClick={reveal} onEnd={onDone} />}
  </Layer>;
}

export function BoostGem() {
  const [cannon, setCannon] = useState(false);
  const reduced = useReducedMotion();
  const enter = (event: React.MouseEvent) => {
    if (reduced) return;
    if (!cannon && Math.floor(Math.random() * 50) === 0) setCannon(true);
    else fireConfettiFrom(event.currentTarget, BOOST);
  };
  return <><span className="partyGem" onMouseEnter={enter}><BoostGemIcon size="sm" color="var(--guild-boosting-pink)" /></span>
    {cannon && <Cannon onDone={() => setCannon(false)} />}</>;
}
