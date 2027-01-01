import { clamp, smooth, type Director } from "./director";

const count = 234, near = .008, far = .0216, spawnRadius = 1.5, orbit = .4053, falloff = 1.5702, inward = .035, heatSpeed = 2.1228, tumble = 5.2632;
const impactKick = 1.6842, impactReach = .4158, pulseKick = .9333, wakePush = 2.5, kickCap = 1.2, settle = 3.1639, tether = 1.5;
export const rockStride = 7, maxRocks = count;

interface Rock { x: number; y: number; vr: number; vt: number; size: number; seed: number; rotation: number; spin: number; age: number; sink: number; home: number; give: number; loose: boolean; shape: number }

export class Rocks {
  readonly data = new Float32Array(count * rockStride);
  shapes = 0;
  eggShare = .0075;
  maxEggs = 2;
  private readonly rocks: Rock[] = [];
  private readonly seen = new WeakSet<object>();
  private eggs = 0;

  private spawn(core: number, anywhere: boolean, old?: Rock): Rock {
    const angle = Math.random() * Math.PI * 2, inner = Math.max(1.3 * core, .2);
    const r = anywhere ? inner + Math.random() * (spawnRadius + .25 - inner) : spawnRadius + .25 * Math.random();
    const bulk = Math.random() ** 2.2, sink = .4 + 1.2 * Math.random(), loose = Math.random() < .25;
    if (old && old.shape >= 0) this.eggs--;
    const egg = this.shapes > 0 && this.eggs < this.maxEggs && Math.random() < this.eggShare;
    if (egg) this.eggs++;
    return { x: Math.cos(angle) * r, y: Math.sin(angle) * r, vr: -inward * sink, vt: orbit * r ** (1 - falloff), size: egg ? .028 + .008 * Math.random() : near + (far - near) * bulk,
      seed: Math.random(), rotation: Math.random() * Math.PI * 2, spin: (2 * Math.random() - 1) * (1 - .7 * bulk), age: anywhere ? .8 : 0, sink, home: r,
      give: (loose ? 1 : .35) * (1 - .4 * bulk), loose, shape: egg ? Math.floor(Math.random() * this.shapes) : -1 };
  }

  private push(rock: Rock, x: number, y: number) {
    const r = Math.max(Math.hypot(rock.x, rock.y), 1e-4), ax = rock.x / r, ay = rock.y / r;
    rock.vr += x * ax + y * ay;
    rock.vt += y * ax - x * ay;
  }

  private kicks({ impacts, pulses }: Director) {
    const capped = (rock: Rock, power: number) => kickCap * Math.tanh(power * rock.give / kickCap);
    for (const hit of impacts) {
      if (this.seen.has(hit)) continue;
      this.seen.add(hit);
      const x = Math.cos(hit.angle) * hit.radius, y = Math.sin(hit.angle) * hit.radius;
      for (const rock of this.rocks) {
        const dx = rock.x - x, dy = rock.y - y, away = Math.max(Math.hypot(dx, dy), 1e-4);
        const power = capped(rock, impactKick * Math.exp(-((away / impactReach) ** 2))) / away;
        this.push(rock, dx * power, dy * power);
      }
    }
    for (const pulse of pulses) {
      if (this.seen.has(pulse)) continue;
      this.seen.add(pulse);
      for (const rock of this.rocks) rock.vr += capped(rock, pulseKick * pulse.gain / Math.max(Math.hypot(rock.x, rock.y), .5));
      if (pulse.hatch) this.hatch();
    }
  }

  private hatch() {
    const plain = this.rocks.filter(({ shape, x, y }) => shape < 0 && Math.hypot(x, y) <= 1.1);
    const rock = plain[Math.floor(Math.random() * plain.length)];
    if (!rock || !this.shapes) return;
    Object.assign(rock, { shape: Math.floor(Math.random() * this.shapes), size: .028 + .008 * Math.random(), loose: false, give: .35, age: 0 });
    this.eggs++;
  }

  step(director: Director, core: number, seconds: number) {
    const { rocks } = this, still = director.tuning.calm;
    while (rocks.length < count) rocks.push(this.spawn(core, true));
    if (!still) this.kicks(director);
    const time = still ? 0 : Math.min(seconds, .05), quick = 1 + (heatSpeed - 1) * director.heat, ease = 1 - Math.exp(-settle * time);
    for (let i = 0; i < count; i++) {
      let rock = rocks[i];
      const r = Math.max(Math.hypot(rock.x, rock.y), 1e-4);
      if (!still) for (const wake of director.wakes) {
        const dx = rock.x - wake.x, dy = rock.y - wake.y, width = .1 * wake.width;
        const power = Math.exp(-(dx * dx + dy * dy) / (width * width)) * wake.strength * wakePush * rock.give * time;
        if (power > 1e-5) this.push(rock, wake.vx * power, wake.vy * power);
      }
      const fall = inward * quick * rock.sink;
      rock.home -= fall * time;
      rock.vr += (-fall - tether * (rock.loose ? .3 : 1) * (r - rock.home) - rock.vr) * ease;
      rock.vt += (orbit * quick * Math.max(r, .2) ** -falloff * r - rock.vt) * ease;
      const floor = rock.loose ? 1e-4 : Math.min(.95 * core, rock.home), next = Math.max(r + rock.vr * time, floor);
      const angle = Math.atan2(rock.y, rock.x) + rock.vt / r * time;
      rock.x = Math.cos(angle) * next;
      rock.y = Math.sin(angle) * next;
      rock.rotation += rock.spin * tumble * (rock.shape >= 0 ? .25 : 1) * quick * time;
      rock.age += time;
      if (next < .8 * core || next > spawnRadius + .75) rock = rocks[i] = this.spawn(core, false, rock);
      this.write(rock, i * rockStride, core);
    }
  }

  private write(rock: Rock, at: number, core: number) {
    const r = Math.hypot(rock.x, rock.y), inside = smooth(.85 * core, 1.15 * core, r);
    this.data.set([rock.x, rock.y, rock.size * (.5 + .5 * inside), rock.rotation, rock.seed,
      clamp(inside * smooth(0, .8, rock.age) * (1 - smooth(spawnRadius + .25, spawnRadius + .55, r))), rock.shape], at);
  }
}
