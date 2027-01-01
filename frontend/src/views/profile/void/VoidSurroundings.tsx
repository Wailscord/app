import { useEffect, useRef } from "react";
import type { Director } from "./director";
import { C } from "./looks";

const darkening = 300_000, echoLife = 1.2;

function drawEchoes(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D, stage: DOMRect, director: Director, now: number) {
  const width = canvas.width, height = canvas.height, { pulse } = director.tuning;
  context.clearRect(0, 0, width, height);
  const unit = .32 * stage.width / 2, x = (stage.left + stage.width / 2) / 2, y = (stage.top + stage.height / 2) / 2;
  const corner = Math.hypot(Math.max(x, width - x), Math.max(y, height - y)) / unit, core = director.coreRadius(), run = pulse.speed * pulse.life;
  const color = [0, 1, 2].map((c) => Math.round(255 * director.look[C.tint + c])).join(" ");
  context.globalCompositeOperation = "lighter";
  for (const { born } of director.pulses) {
    const age = (now - born) / 1000, t = age / echoLife;
    if (age < 0 || t >= 1) continue;
    const travelled = 1 - (1 - Math.min(1, age / pulse.life)) ** pulse.ease, front = core + run * travelled + Math.max(0, corner / 2 - core - run) * t ** .8;
    const spread = .04 * (1 + age * 6) * 2, outer = (front + spread) * unit, inner = Math.max(0, front - spread) * unit;
    const ring = context.createRadialGradient(x, y, inner, x, y, outer), strength = .6 * (1 - t) ** 3;
    ring.addColorStop(0, `rgb(${color} / 0%)`);
    ring.addColorStop(.5, `rgb(${color} / ${strength * 100}%)`);
    ring.addColorStop(1, `rgb(${color} / 0%)`);
    context.fillStyle = ring;
    context.fillRect(0, 0, width, height);
  }
}

export function VoidSurroundings({ director, echoes, stage }: { director: Director; echoes: boolean; stage: HTMLElement }) {
  const shade = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const opened = director.clock.now();
    function update() {
      const depth = 1 - (1 - Math.min(1, (director.clock.now() - opened) / darkening)) ** 2;
      shade.current?.style.setProperty("opacity", depth.toFixed(3));
      shade.current?.style.setProperty("--void-reach", `${(75 - 50 * depth).toFixed(1)}%`);
    }
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [director]);
  useEffect(() => {
    const node = canvas.current, context = node?.getContext("2d");
    if (!echoes || !node || !context) return;
    let drawn = false;
    return director.clock.run((now) => {
      const active = director.pulses.some(({ born }) => now - born < echoLife * 1000);
      if (!active && !drawn) return;
      const width = Math.round(innerWidth / 2), height = Math.round(innerHeight / 2);
      if (node.width !== width) node.width = width;
      if (node.height !== height) node.height = height;
      drawEchoes(node, context, stage.getBoundingClientRect(), director, now);
      drawn = active;
    });
  }, [director, echoes, stage]);
  return <div className="voidSurroundings" aria-hidden><div ref={shade} />{echoes && <canvas ref={canvas} />}</div>;
}
