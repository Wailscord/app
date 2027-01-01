import { clamp, coreUnit, smooth, type Director, type Wake } from "./director";
import { C } from "./looks";
import { loadImage } from "./renderer";

const orbURL = "https://cdn.discordapp.com/assets/content/4ace3ad50e89d2094a2794a2239680b88722af7f48d21bf0f89470083a68fe97.png";
const sparkle = "M11.75 7.57a5.12 5.12 0 0 1-3.86 3.87.42.42 0 0 0 0 .82 5.1 5.1 0 0 1 3.86 3.86.42.42 0 0 0 .81 0 5.12 5.12 0 0 1 3.87-3.86.42.42 0 0 0 0-.82 5.15 5.15 0 0 1-3.87-3.86.42.42 0 0 0-.81-.01Z";
const gather = 320, flight = 1160, motesPerOrb = 6, trail = .3, maxWakes = 24, shards = 6;

interface Orb { born: number; duration: number; angle: number; radius: number; sweep: number; size: number; spin: number; shards: readonly { angle: number; reach: number; turn: number }[] }
interface Mote { born: number; life: number; angle: number; lift: number; orbit: number; size: number }
export interface Pointer { x: number; y: number; shown: boolean; pressed?: number }

const wedges = Array.from({ length: shards }, (_, i) => [(i - .5) / shards, (i + .5) / shards].map((turn) => turn * Math.PI * 2));

function place({ angle, radius, sweep }: Orb, t: number, core: number) {
  const fall = t * t, r = radius + (core - radius) * fall, turn = angle + sweep * t ** 1.3;
  return { x: Math.cos(turn) * r, y: Math.sin(turn) * r, angle: turn, scale: 1 - .8667 * fall, fall };
}

export class OrbField {
  readonly pointer: Pointer = { x: 0, y: 0, shown: false };
  onToss: () => boolean = () => false;
  onLand: () => void = () => undefined;
  private orbs: Orb[] = [];
  private motes: Mote[] = [];
  private held: { x: number; y: number; since: number; owed: number } | undefined;
  private readonly context: CanvasRenderingContext2D | null;
  private readonly star = new Path2D(sparkle);
  private image: HTMLImageElement | undefined;
  private last: number | undefined;
  private width = 0;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly director: Director, private readonly density: number) {
    this.context = canvas.getContext("2d");
    loadImage(orbURL).then((image) => { this.image = image; }, () => undefined);
  }

  press(x: number, y: number) { if (this.toss(x, y)) this.held = { x, y, since: this.director.clock.now(), owed: 0 }; }
  move(x: number, y: number) { if (this.held) Object.assign(this.held, { x, y }); }
  release() { this.held = undefined; }

  toss(x: number, y: number) {
    const width = this.canvas.clientWidth;
    if (!width || !this.onToss()) return false;
    const now = this.director.clock.now(), unit = coreUnit * width, dx = (x - width / 2) / unit, dy = (y - width / 2) / unit, far = Math.hypot(dx, dy);
    const pace = .75 + .5 * Math.random();
    this.director.toss(now);
    this.orbs.push({ born: now, duration: flight * pace, angle: Math.atan2(dy, dx), radius: Math.max(far, this.director.coreRadius() + .12), sweep: 1.6 * pace * Math.min(1.5, Math.max(.5, far)),
      size: .1893 * (.85 + .3 * Math.random()), spin: (Math.random() - .5) * 6,
      shards: wedges.map(([start]) => ({ angle: start + (Math.random() - .5) * .9, reach: .7 + .9 * Math.random(), turn: (Math.random() - .5) * 3.5 })) });
    return true;
  }

  private feed(now: number, seconds: number) {
    const { held } = this;
    if (!held) return;
    const ramp = Math.min(1, (now - held.since) / 4000);
    for (held.owed += seconds * (3 + 21 * ramp * ramp); held.owed >= 1; held.owed--) if (!this.toss(held.x, held.y)) { this.held = undefined; return; }
  }

  private land(orb: Orb, now: number, core: number) {
    const { angle } = place(orb, 1, core);
    this.director.consume(angle, core, now);
    this.onLand();
    if (!this.director.tuning.calm) for (let i = 0; i < motesPerOrb; i++) {
      this.motes.push({ born: now, life: 900 * (.6 + .8 * Math.random()), angle: angle + (Math.random() - .5) * .5, lift: .05 + .25 * Math.random(), orbit: 1.5 + 2 * Math.random(), size: .015 + .025 * Math.random() });
    }
  }

  private follow(now: number, core: number) {
    const wakes: Wake[] = [], { orbs } = this, segments = Math.max(1, Math.min(4, Math.floor(maxWakes / Math.max(1, orbs.length)))), spacing = trail / segments;
    if (!this.director.tuning.calm) for (let i = orbs.length - 1; i >= 0 && wakes.length + segments <= maxWakes; i--) {
      const orb = orbs[i], t = Math.max(0, (now - orb.born) / orb.duration), power = Math.min(1, 6 * t) * (1 - clamp((t - .85) / .15));
      if (power <= 0) continue;
      const velocity = (at: number) => {
        const from = place(orb, at, core), to = place(orb, Math.min(1, at + .02), core), span = .02 * orb.duration / 1000;
        return { x: from.x, y: from.y, vx: (to.x - from.x) / span, vy: (to.y - from.y) / span };
      };
      const head = velocity(t), speed = Math.hypot(head.vx, head.vy), step = speed > 1e-4 ? spacing / (speed * orb.duration / 1000) : 0;
      for (let n = 0; n < segments; n++) {
        const at = t - n * step;
        if (at <= 0 && n) break;
        wakes.push({ ...velocity(Math.max(0, at)), strength: power * Math.exp(-n * spacing / trail), spacing, width: 1 + 3 * n * spacing, head: !n, tail: n === segments - 1 || at - step <= 0 });
      }
    }
    this.director.wakes = wakes;
  }

  private sheen(context: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, alpha: number) {
    const glow = context.createRadialGradient(x, y, 0, x, y, size);
    glow.addColorStop(0, "#fff");
    glow.addColorStop(.25, color);
    glow.addColorStop(1, "transparent");
    context.globalAlpha = alpha;
    context.fillStyle = glow;
    context.fillRect(x - size, y - size, size * 2, size * 2);
  }

  private drawStar(context: CanvasRenderingContext2D, x: number, y: number, size: number, alpha: number) {
    context.save();
    context.translate(x, y);
    context.scale(size / 24, size / 24);
    context.translate(-12.16, -11.85);
    context.globalAlpha = alpha;
    context.fillStyle = "#fff";
    context.fill(this.star);
    context.restore();
  }

  private drawOrb(context: CanvasRenderingContext2D, orb: Orb, now: number, core: number, color: string) {
    const unit = coreUnit * this.width, age = now - orb.born, t = clamp(age / orb.duration), at = place(orb, t, core);
    const x = this.width / 2 + at.x * unit, y = this.width / 2 + at.y * unit, formed = (age - gather) / 1000, gathering = clamp(age / gather);
    const pop = formed < 0 ? 1 : 1 + 1.42 * Math.exp(-14.1 * formed) * Math.sin(28.9 * formed), size = orb.size * at.scale * unit * (formed < .326 ? pop : 1);
    const alpha = (t > .85 ? (1 - t) / .15 : 1) * (1 - .3158 * at.fall);
    context.globalCompositeOperation = "lighter";
    if (age < gather * 1.3) this.drawStar(context, x, y, size * 2.2 * (1 + .35 * (1 - smooth(0, .25, age / gather))), 1 - smooth(.45, 1.3, age / gather));
    this.sheen(context, x, y, size * (.9 + .6 * (1 - at.fall)), color, formed < 0 ? gathering ** 2 * .9 : alpha * .6);
    context.globalCompositeOperation = "source-over";
    if (!this.image) { context.globalAlpha = alpha; context.fillStyle = color; context.beginPath(); context.arc(x, y, size / 2, 0, Math.PI * 2); context.fill(); return; }
    context.save();
    context.translate(x, y);
    context.rotate(orb.spin * t);
    if (formed >= 0) {
      context.globalAlpha = alpha;
      context.drawImage(this.image, -size / 2, -size / 2, size, size);
    } else orb.shards.forEach((shard, i) => this.drawShard(context, shard, wedges[i], size, gathering));
    context.restore();
  }

  private drawShard(context: CanvasRenderingContext2D, { angle, reach, turn }: Orb["shards"][number], [start, end]: readonly number[], size: number, gathering: number) {
    if (!this.image) return;
    const apart = 1 - gathering ** 2;
    context.save();
    context.globalAlpha = smooth(0, .5, gathering);
    context.translate(Math.cos(angle) * size * reach * apart, Math.sin(angle) * size * reach * apart);
    context.rotate(turn * apart);
    context.beginPath();
    context.moveTo(0, 0);
    context.arc(0, 0, size, start, end);
    context.closePath();
    context.clip();
    context.drawImage(this.image, -size / 2, -size / 2, size, size);
    context.restore();
  }

  private drawPointer(context: CanvasRenderingContext2D) {
    const { x, y, shown, pressed } = this.pointer;
    if (!shown) return;
    const t = pressed == null ? 1 : clamp((performance.now() - pressed) / 240);
    const scale = t < .25 ? 1 - 1.2 * t : t < .6 ? .7 + (t - .25) * 1.571 : 1.25 - (t - .6) * .625;
    this.drawStar(context, x, y, 56 * scale, .6);
  }

  render(now: number) {
    const { canvas, context, director } = this, seconds = this.last == null ? 0 : Math.min(.1, (now - this.last) / 1000);
    this.last = now;
    this.feed(now, seconds);
    this.width = canvas.clientWidth;
    if (!context || !this.width) return;
    const scale = Math.min(devicePixelRatio || 1, this.density), pixels = Math.round(this.width * scale), core = director.coreRadius();
    if (canvas.width !== pixels) canvas.width = canvas.height = pixels;
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.clearRect(0, 0, this.width, this.width);
    const [r, g, b] = [0, 1, 2].map((c) => Math.round(255 * clamp(director.look[C.tint + c]))), color = `rgb(${r} ${g} ${b} / 90%)`;
    const flying: Orb[] = [];
    for (const orb of this.orbs) {
      if (now - orb.born >= orb.duration) { this.land(orb, now, core); continue; }
      flying.push(orb);
      this.drawOrb(context, orb, now, core, color);
    }
    this.orbs = flying;
    this.follow(now, core);
    context.globalCompositeOperation = "lighter";
    this.motes = this.motes.filter(({ born, life }) => now - born < life);
    for (const { born, life, angle, lift, orbit, size } of this.motes) {
      const t = (now - born) / life, turn = angle + orbit * t * life / 1000, unit = coreUnit * this.width, reach = core * (1 + lift * (1 - t)) * unit;
      this.sheen(context, this.width / 2 + Math.cos(turn) * reach, this.width / 2 + Math.sin(turn) * reach, size * (1 - .5 * t) * unit, color, 1 - t);
    }
    context.globalCompositeOperation = "source-over";
    context.globalAlpha = 1;
    this.drawPointer(context);
    context.globalAlpha = 1;
  }
}
