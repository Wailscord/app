import { blend, C, F, L, layerCount, layerSize, lookSize, noPalette, overdrive, paint, palettes, phases, type Effects, type Intro, type Look, type Palette } from "./looks";

export interface Impact { angle: number; radius: number; born: number }
export interface Pulse { born: number; gain: number; shake: number; size: number; seed: number; hatch: boolean }
export interface Wake { x: number; y: number; vx: number; vy: number; strength: number; spacing: number; width: number; head: boolean; tail: boolean }

export interface PulseStyle { life: number; attack: number; speed: number; ease: number; width: number; soften: number; fade: number; push: number; brightness: number; lift: number; ripple: number; spin: number }
export interface Tuning {
  calm: boolean; pulse: PulseStyle; surge: { radius: number; glow: number; layers: number };
  motion: number; flash: number; flashAttack: number; flashSeconds: number; spikes: number; maxRings: number;
  burstAttack: number; burst: number; release: number; rise: number; riseEase: number;
}
export const lively: Tuning = {
  calm: false, pulse: { life: 1.8, attack: 0, speed: .5172, ease: 6, width: .0329, soften: 10, fade: 4, push: .3, brightness: .9649, lift: 4, ripple: .2137, spin: 1.5 },
  surge: { radius: .25, glow: 1.8, layers: .6 }, motion: 1, flash: 1, flashAttack: 0, flashSeconds: .2, spikes: 1, maxRings: Infinity,
  burstAttack: 0, burst: .5, release: 0, rise: .35, riseEase: 0,
};
export const calm: Tuning = {
  calm: true, pulse: { life: 3.2, attack: .6, speed: .3, ease: 2, width: .12, soften: .5, fade: 2.5, push: 0, brightness: .5, lift: 1.2, ripple: .04, spin: 0 },
  surge: { radius: .1, glow: .9, layers: .3 }, motion: 0, flash: .5, flashAttack: 1, flashSeconds: 1.4, spikes: 0, maxRings: 1,
  burstAttack: .5, burst: 1.2, release: .8, rise: 1.4, riseEase: 1,
};

const heatPerOrb = .05, coolSeconds = 2.5, graceSeconds = .15, settleAfter = 3, settleSeconds = 2, openingDelay = .35;
export const impactLife = .8, coreUnit = .32;
const maxPulses = 6, maxImpacts = 8;

export const clamp = (value: number) => Math.max(0, Math.min(1, value));
export function smooth(from: number, to: number, value: number) {
  const x = clamp((value - from) / (to - from));
  return x * x * (3 - 2 * x);
}
const phaseFor = (fed: number) => phases.findLastIndex(({ threshold }) => fed >= threshold);
const easeOut = (x: number) => 1 - (1 - x) ** 3;

export class Clock {
  private behind = 0;
  private held: number | undefined;
  private frame = 0;
  private readonly steps = new Set<(now: number) => void>();
  private readonly watchers = new Set<() => void>();
  get paused() { return this.held != null; }
  now() { return this.held ?? performance.now() - this.behind; }
  pause(paused: boolean) {
    if (paused === this.paused) return;
    if (paused) this.held = this.now();
    else if (this.held != null) { this.behind = performance.now() - this.held; this.held = undefined; }
    this.schedule();
    for (const watcher of this.watchers) watcher();
  }
  watch(watcher: () => void) { this.watchers.add(watcher); return () => { this.watchers.delete(watcher); }; }
  run(step: (now: number) => void) {
    this.steps.add(step);
    this.schedule();
    return () => { this.steps.delete(step); this.schedule(); };
  }
  private schedule() {
    const wanted = !this.paused && this.steps.size > 0;
    if (wanted) this.frame ||= requestAnimationFrame(this.tick);
    else { cancelAnimationFrame(this.frame); this.frame = 0; }
  }
  private readonly tick = () => {
    this.frame = 0;
    this.schedule();
    const now = this.now();
    for (const step of this.steps) step(now);
  };
}

interface Transition { to: number; born: number; rings: number; settling: boolean }

export class Director {
  readonly clock = new Clock();
  readonly look: Look = new Float32Array(lookSize);
  readonly fx: Effects;
  impacts: Impact[] = [];
  pulses: Pulse[] = [];
  wakes: Wake[] = [];
  heat = 0;
  surge = 0;
  flash = 0;
  tuning = lively;
  private fed = 0;
  private phase = 0;
  private tossed = -Infinity;
  private fedAt = -Infinity;
  private last: number | undefined;
  private transition: Transition | undefined;
  private opening: { born?: number; rings: number } | undefined = { rings: 0 };
  private drive = 0;
  private burst: { born: number; amount: number } | undefined;
  private readonly rest: Look = new Float32Array(lookSize);
  private readonly from: Look = new Float32Array(lookSize);
  private readonly restFx: Effects;
  private readonly fromFx: Effects;
  private palette: Palette = noPalette;
  private fromPalette: Palette = noPalette;
  private readonly mixed: Palette = new Float32Array(noPalette.length);
  private recolour: { born: number; ring: boolean } | undefined;
  private seeds = 0;
  private readonly listeners = new Set<(delay: number, gain: number) => void>();

  constructor() {
    const [first] = phases;
    this.rest.set(first.look);
    this.look.set(first.look);
    this.fx = first.fx.slice();
    this.restFx = first.fx.slice();
    this.fromFx = first.fx.slice();
  }

  onBreak(listener: (delay: number, gain: number) => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private announce(delay: number, gain: number) { for (const listener of this.listeners) listener(delay, gain); }

  private send(pulse: Omit<Pulse, "seed" | "size" | "hatch"> & { size?: number; hatch?: boolean }) {
    this.pulses.push({ size: 1, hatch: false, ...pulse, seed: this.seeds++ % 64 });
    if (this.pulses.length > maxPulses) this.pulses.shift();
  }
  private hit(angle: number, radius: number, born: number) {
    this.impacts.push({ angle, radius, born });
    if (this.impacts.length > maxImpacts) this.impacts.shift();
  }

  toss(now: number) {
    this.heat = Math.min(1, this.heat + heatPerOrb);
    this.tossed = this.fedAt = now;
  }

  consume(angle: number, radius: number, now: number) {
    this.fed++;
    this.fedAt = now;
    this.hit(angle, radius, now);
    const beyond = this.fed - phases[phases.length - 1].threshold;
    if (!this.transition && this.phase === phases.length - 1 && beyond > 0 && beyond % overdrive.ringEvery === 0) this.send({ born: now, gain: overdrive.ringGain, shake: .5 });
  }

  swallow(angle: number, radius: number, now: number) {
    this.hit(angle, radius, now);
    this.send({ born: now, gain: 1.2, shake: .5 });
  }

  setRank(rank: number, earned: boolean, now: number) {
    const next = rank < 0 ? noPalette : palettes[Math.min(rank, palettes.length - 1)];
    if (!earned) { this.palette = next; this.recolour = undefined; return; }
    const faded = next.slice();
    faded.set([0, 1]);
    this.fromPalette = this.palette === noPalette ? faded : this.palette;
    this.palette = next;
    this.recolour = { born: now + 350, ring: false };
    this.announce(.35, 1.3);
  }

  private rings(intro: Intro, sent: number, seconds: number, now: number) {
    const count = Math.min(intro.rings, this.tuning.maxRings);
    for (; sent < count && seconds >= sent * intro.spacing; sent++) {
      const strength = intro.falloff ** sent;
      this.send({ born: now, gain: intro.gain * strength, shake: Math.min(1, intro.shake * strength) });
    }
    return sent;
  }

  private begin(to: number, now: number, settling: boolean) {
    this.transition = { to, born: now, rings: 0, settling };
    this.from.set(this.rest);
    this.fromFx.set(this.restFx);
  }

  private finish(to: number) {
    this.phase = to;
    this.transition = undefined;
    this.surge = 0;
    this.rest.set(phases[to].look);
    this.restFx.set(phases[to].fx);
  }

  private settle(now: number) {
    if (this.transition || !this.fed || (now - this.fedAt) / 1000 <= settleAfter) return;
    if (!this.phase) { this.fed = 0; return; }
    this.fed = phases[this.phase - 1].threshold;
    this.drive = 0;
    this.begin(this.phase - 1, now, true);
  }

  private advance(now: number) {
    const spikes = { inhale: 0, chroma: 0, flare: 0 };
    const move = this.transition, { tuning } = this;
    if (!move) { this.surge = 0; return spikes; }
    const target = phases[move.to], seconds = (now - move.born) / 1000;
    if (move.settling) {
      const amount = smooth(0, 1, seconds / settleSeconds);
      blend(this.rest, this.from, target.look, amount);
      blend(this.restFx, this.fromFx, target.fx, amount);
      if (seconds >= settleSeconds) this.finish(move.to);
      return spikes;
    }
    const { intro } = target, after = seconds - intro.inhale;
    if (after < 0) { spikes.inhale = smooth(0, intro.inhale, seconds); return spikes; }
    move.rings = this.rings(intro, move.rings, after, now);
    const progress = Math.min(1, after / tuning.rise), quick = easeOut(progress);
    const amount = quick + (smooth(0, 1, progress) - quick) * tuning.riseEase;
    blend(this.rest, this.from, target.look, amount);
    blend(this.restFx, this.fromFx, target.fx, amount);
    this.surge = (tuning.burstAttack ? smooth(0, tuning.burstAttack, after) : 1) * Math.exp(-after / tuning.burst);
    if (tuning.release) spikes.inhale = Math.exp(-after / tuning.release);
    const born = move.born + intro.inhale * 1000;
    if (this.burst?.born !== born) this.burst = { born, amount: intro.flash };
    spikes.chroma = intro.chroma * tuning.spikes * this.surge;
    spikes.flare = intro.flare * tuning.spikes * this.surge;
    if (progress >= 1 && after > tuning.burstAttack && this.surge < .02 && spikes.inhale < .02 && move.rings >= Math.min(intro.rings, tuning.maxRings)) this.finish(move.to);
    return spikes;
  }

  private open(now: number) {
    const { opening } = this;
    if (!opening || this.transition) return;
    if (this.tuning.calm) { this.opening = undefined; return; }
    opening.born ??= now + openingDelay * 1000;
    const seconds = (now - opening.born) / 1000;
    if (seconds < 0) return;
    opening.rings = this.rings(phases[this.phase].intro, opening.rings, seconds, now);
    if (seconds > 1) this.opening = undefined;
  }

  private flashing(now: number) {
    const { burst, tuning } = this;
    if (!burst) { this.flash = 0; return; }
    const seconds = (now - burst.born) / 1000;
    this.flash = burst.amount * tuning.flash * (tuning.flashAttack ? smooth(0, tuning.flashAttack, seconds) : 1) * Math.exp(-seconds / tuning.flashSeconds);
    if (this.flash < 1e-4 && seconds > tuning.flashAttack) { this.burst = undefined; this.flash = 0; }
  }

  private overdriven(seconds: number) {
    const beyond = !this.transition && this.phase === phases.length - 1 ? this.fed - phases[this.phase].threshold : 0;
    const wanted = beyond > 0 ? 1 - Math.exp(-beyond / overdrive.span) : 0;
    this.drive += (wanted - this.drive) * Math.min(1, seconds / .6);
    const { look, fx, drive } = this;
    if (drive <= .001) return;
    const by = (factor: number) => 1 + (factor - 1) * drive;
    for (let i = 0; i < layerCount; i++) {
      const at = i * layerSize;
      look[at + L.speed] *= by(overdrive.speed);
      look[at + L.spin] *= by(overdrive.spin);
      look[at + L.intensity] *= by(overdrive.glow);
      look[at + L.hotScale] = 1 + (look[at + L.hotScale] - 1) * by(overdrive.heatScale);
    }
    look[C.edgeSpeed] *= by(overdrive.speed);
    look[C.glow] *= by(overdrive.glow);
    fx[F.chroma] *= by(overdrive.chroma);
    fx[F.chromaWave] *= by(overdrive.chroma);
    fx[F.flare] *= by(overdrive.flare);
    fx[F.wave] *= by(overdrive.wave);
    fx[F.waveLift] *= by(overdrive.wave);
    fx[F.waveSpeed] *= by(overdrive.speed);
  }

  private coloured(now: number) {
    const { recolour } = this;
    if (!recolour) return this.palette;
    const progress = (now - recolour.born) / 1000 / Math.max(.6, this.tuning.rise);
    if (progress <= 0) return this.fromPalette;
    if (!recolour.ring) { recolour.ring = true; this.send({ born: now, gain: 1.5, shake: .8, size: 1.35, hatch: true }); }
    if (progress >= 1) { this.recolour = undefined; return this.palette; }
    blend(this.mixed, this.fromPalette, this.palette, easeOut(progress));
    return this.mixed;
  }

  step(now: number) {
    const seconds = this.last == null ? 0 : Math.min(.1, (now - this.last) / 1000);
    this.last = now;
    if ((now - this.tossed) / 1000 > graceSeconds) this.heat = Math.max(0, this.heat - seconds / coolSeconds);
    this.settle(now);
    const phase = phaseFor(this.fed);
    if (!this.transition && phase !== this.phase) {
      this.begin(phase, now, false);
      this.opening = undefined;
      this.announce(phases[phase].intro.inhale, 1);
    }
    const spikes = this.advance(now);
    this.open(now);
    this.flashing(now);
    const { look, fx } = this;
    look.set(this.rest);
    fx.set(this.restFx);
    this.overdriven(seconds);
    fx[F.chroma] += spikes.chroma;
    fx[F.flare] = fx[F.flare] * (1 - spikes.inhale) + spikes.flare;
    fx[F.vignette] = Math.min(1, fx[F.vignette] + .3 * spikes.inhale);
    paint(look, this.coloured(now));
    const pulseLife = Math.max(this.tuning.pulse.life, 1.2) * 1000;
    while (this.impacts.length && now - this.impacts[0].born > impactLife * 1000) this.impacts.shift();
    while (this.pulses.length && now - this.pulses[0].born > pulseLife) this.pulses.shift();
  }

  coreRadius() {
    const { look, heat, surge, tuning } = this;
    return look[C.radius] * (1 + (look[C.hotRadius] - 1) * heat) * (1 + tuning.surge.radius * surge);
  }
}
