import { useEffect, useEffectEvent, useState } from "react";
import { createPortal } from "react-dom";
import { shakeApp } from "@/components/common/shake";
import { assetURL } from "@/utils";
import "./ragingDemon.css";

const combo = ["h", "h", "arrowright", "n", "k"];
const primary = [["Inner", "3e4d5e236f62c4ba.png"], ["Outer", "c385ef9dd294be87.png"], ["Side", "ec22204197211dc7.png"], ["Main", "47b5cca448b07ece.png"]];
const secondary = [["Inner", "f3cbcdad40b7140d.png"], ["Outer", "65e38691f7c05321.png"], ["Side", "3f93966b676ef0fb.png"], ["Main", "2063fc2ef0c778bf.png"]];
const between = (low: number, high: number) => low + Math.random() * (high - low);

function makeBlast(id: number) {
  return {
    id, left: innerWidth / 2 + between(-200, 200), top: innerHeight / 2 + between(-100, 100),
    scale: between(0.6, 1), dx: between(-70, 70), dy: between(-70, 70),
  };
}

function Explosion({ left, top, scale, dx, dy }: ReturnType<typeof makeBlast>) {
  const [second, setSecond] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSecond(true), 120);
    return () => clearTimeout(timer);
  }, []);
  const layers = (files: string[][]) => files.map(([part, file]) => <img key={part} alt="" className={`demon${part}`} src={assetURL(file)} />);
  return <div className="demonBlast" style={{ left, top, transform: `scale(${scale})` }}>
    <div className="demonPrimary">{layers(primary)}</div>
    {second && <div className="demonSecondary" style={{ left: dx, top: dy }}>{layers(secondary)}</div>}
  </div>;
}

export function RagingDemon({ onClose }: { onClose(): void }) {
  const [blasts, setBlasts] = useState<ReturnType<typeof makeBlast>[]>([]);
  const [symbol, setSymbol] = useState(false);
  const close = useEffectEvent(onClose);
  useEffect(() => {
    const timers = Array.from({ length: 8 }, (_, id) => setTimeout(() => {
      if (id === 0) shakeApp(2400);
      setBlasts((list) => [...list.slice(-4), makeBlast(id)]);
    }, 1800 + id * 240));
    timers.push(setTimeout(() => { setBlasts([]); setSymbol(true); }, 4470), setTimeout(() => close(), 7970));
    return () => timers.forEach(clearTimeout);
  }, []);
  return createPortal(<div className="ragingDemon" aria-hidden>
    {blasts.map((blast) => <Explosion key={blast.id} {...blast} />)}
    {symbol && <div className="demonSymbol"><div className="demonRays" /><img alt="" src={assetURL("a53fe63d4b568d70.svg")} /></div>}
  </div>, document.body);
}

export function useRagingDemon(activate: () => void) {
  const fire = useEffectEvent(activate);
  useEffect(() => {
    let last: string[] = [];
    function onKey(event: KeyboardEvent) {
      last = [...last, event.key.toLowerCase()].slice(-combo.length);
      if (combo.every((key, index) => last[index] === key) && !document.documentElement.classList.contains("reduce-motion")) fire();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
}
