import { useEffect, useEffectEvent, useRef, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { proxied } from "@/platform/native";
import { clamp, type Director } from "./director";
import { C, F, L, layerSize, phases } from "./looks";
import { OrbField } from "./orbs";
import { plateURL, VoidRenderer, type Quality } from "./renderer";

class Shake {
  private kick = 0;
  private shock = 0;
  private press = 0;
  private seen = -Infinity;
  private last: number | undefined;
  toss() { this.press = Math.min(1, this.press + .6); this.kick = Math.min(1, this.kick + .55); }
  step(director: Director, now: number) {
    const seconds = this.last == null ? 0 : Math.min(.05, (now - this.last) / 1000), s = now / 1000;
    this.last = now;
    this.press = Math.max(0, this.press - (this.press * 7 + .15) * seconds);
    this.kick = Math.max(0, this.kick - (this.kick * 9 + .3) * seconds);
    for (const { born, shake } of director.pulses) if (born > this.seen && born <= now) { this.seen = born; this.shock = Math.max(this.shock, shake); }
    this.shock = Math.max(0, this.shock - (this.shock * 3.2 + .05) * seconds);
    const kick = this.kick ** 2, shock = this.shock ** 2, tremor = director.fx[F.tremor] * (1 + (director.fx[F.heatBoost] - 1) * director.heat);
    const limited = (value: number, most: number) => value <= most / 2 ? 1 : (most / 2) * (1 + Math.tanh(value * 2 / most - 1)) / value;
    const far = limited(4 * kick + 14 * shock + 2.5 * tremor, 16), turned = limited(.35 * kick + 1.1 * shock + .2 * tremor, 1.2);
    const sway = (a: number, b: number, at: number) => .6 * Math.sin(a * s + at) + .4 * Math.sin(b * s + at * 1.7);
    const x = far * (4 * kick * sway(61, 97, .8) + 14 * shock * sway(23, 37, 1.4) + 2.5 * tremor * sway(13, 31, 1.1));
    const y = far * (4 * kick * sway(73, 89, .2) + 14 * shock * sway(29, 41, .1) + 2.5 * tremor * sway(17, 27, .5));
    const turn = turned * (.35 * kick * Math.sin(53 * s) + 1.1 * shock * Math.sin(19 * s) + .2 * tremor * Math.sin(11 * s));
    const zoom = (1 - .032 * this.press + .04 * this.shock) * (1 + (Math.abs(x) + Math.abs(y)) / 300);
    return `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${turn.toFixed(3)}deg) scale(${zoom.toFixed(4)})`;
  }
}

function useArtwork(host: RefObject<HTMLButtonElement | null>, director: Director, quality: Quality, rank: number, toss: () => boolean, degrade: () => void) {
  const field = useRef<OrbField>(undefined), rocks = useRef<VoidRenderer["rocks"]>(undefined);
  const onToss = useEffectEvent(toss), onDegrade = useEffectEvent(degrade);
  useEffect(() => {
    const button = host.current;
    if (!button) return;
    const canvas = document.createElement("canvas"), orbs = document.createElement("canvas"), shake = new Shake();
    let renderer: VoidRenderer | undefined;
    if (quality !== "still") try {
      button.append(canvas);
      renderer = new VoidRenderer(canvas, director, quality);
      rocks.current = renderer.rocks;
      renderer.load().catch(onDegrade);
      canvas.addEventListener("webglcontextlost", onDegrade);
    } catch { queueMicrotask(onDegrade); }
    button.append(orbs);
    const orbField = field.current = new OrbField(orbs, director, quality === "full" ? 2 : 1);
    orbField.onToss = () => { const spent = onToss(); if (spent) shake.toss(); return spent; };
    const off = director.clock.run((now) => {
      director.step(now);
      orbField.render(now);
      renderer?.render(now);
      if (quality === "full" && !director.tuning.calm) button.style.transform = shake.step(director, now);
    });
    return () => {
      off();
      canvas.removeEventListener("webglcontextlost", onDegrade);
      renderer?.release();
      canvas.remove();
      orbs.remove();
      button.style.transform = "";
      field.current = rocks.current = undefined;
    };
  }, [host, director, quality]);
  useEffect(() => {
    if (!rocks.current) return;
    rocks.current.eggShare = .0075 + .003 * (rank + 1);
    rocks.current.maxEggs = 2 + Math.floor(.6 * (rank + 1));
  }, [rank, quality]);
  return field;
}

const percent = (units: number) => `${(units * 64).toFixed(2)}%`;
function stillLook() {
  const [{ look }] = phases;
  const row = (c: number) => [2, 1, 0].map((layer) => look[layer * layerSize + L.tint + c] * look[layer * layerSize + L.opacity] * look[layer * layerSize + L.intensity]);
  const rgb = [0, 1, 2].map((c) => Math.round(255 * look[C.tint + c])).join(" "), edge = look[C.radius] + look[C.glowOffset], width = look[C.glowWidth];
  return { matrix: `${[0, 1, 2].map((c) => `${row(c).join(" ")} 0 0`).join(" ")} 0 0 0 1 0`,
    core: `radial-gradient(circle closest-side, #000 ${percent(look[C.radius] - look[C.softness])}, rgb(${rgb}) ${percent(edge)}, rgb(${rgb} / 50%) ${percent(edge + width)}, rgb(${rgb} / 0%) ${percent(edge + 3 * width)})` };
}
const still = stillLook();

function StillVoid() {
  return <span className="voidStill" aria-hidden>
    <svg width="0" height="0"><filter id="void-plate" colorInterpolationFilters="linearRGB"><feColorMatrix type="matrix" values={still.matrix} /></filter></svg>
    <img src={proxied(plateURL)} alt="" draggable={false} style={{ filter: "url(#void-plate)" }} /><span style={{ background: still.core }} />
  </span>;
}

function edgeSpot(node: HTMLElement) {
  const angle = Math.random() * Math.PI * 2, width = node.clientWidth;
  return [width * (.5 + .42 * Math.cos(angle)), width * (.5 + .42 * Math.sin(angle))] as const;
}

export function VoidStage({ director, quality, rank, label, toss, degrade }: { director: Director; quality: Quality; rank: number; label: string; toss(): boolean; degrade(): void }) {
  const host = useRef<HTMLButtonElement>(null), pressed = useRef<number>(undefined), key = useRef<string>(undefined);
  const field = useArtwork(host, director, quality, rank, toss, degrade);
  const spot = (event: PointerEvent<HTMLButtonElement>) => {
    const box = event.currentTarget.getBoundingClientRect(), { clientWidth } = event.currentTarget;
    return [clamp((event.clientX - box.left) / box.width) * clientWidth, clamp((event.clientY - box.top) / box.height) * clientWidth] as const;
  };
  function point(event: PointerEvent<HTMLButtonElement>) {
    if (!field.current) return;
    const [x, y] = spot(event);
    Object.assign(field.current.pointer, { x, y, shown: event.pointerType !== "touch" });
    field.current.move(x, y);
  }
  const release = () => { key.current = undefined; field.current?.release(); };
  function keyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (event.repeat || key.current) return;
    key.current = event.key;
    field.current?.press(...edgeSpot(event.currentTarget));
  }
  return <button ref={host} type="button" className="voidStage" aria-label={label}
    onPointerDown={(event) => {
      if (event.button) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      point(event);
      if (field.current) field.current.pointer.pressed = performance.now();
      field.current?.press(...spot(event));
    }}
    onPointerMove={point} onPointerEnter={point} onPointerLeave={() => { if (field.current) field.current.pointer.shown = false; }}
    onPointerUp={() => { pressed.current = performance.now(); release(); }} onPointerCancel={release} onLostPointerCapture={release}
    onKeyDown={keyDown} onKeyUp={(event) => { if (event.key === key.current) { event.preventDefault(); release(); } }} onBlur={release}
    onClick={(event) => {
      const recent = pressed.current != null && performance.now() - pressed.current < 1000;
      pressed.current = undefined;
      if (!recent) field.current?.toss(...edgeSpot(event.currentTarget));
    }}>
    {quality === "still" && <StillVoid />}
  </button>;
}
