export interface SpringConfig {
  mass?: number;
  tension: number;
  friction: number;
  clamp?: boolean;
}

export interface SpringEasing {
  easing: string;
  duration: number;
}

export const SPRINGS = {
  modalEnter: { mass: 1, tension: 1000, friction: 48 },
  modalExit: { mass: 1, tension: 1200, friction: 80 },
  tooltip: { mass: 1, tension: 2400, friction: 52 },
  status: { mass: 1, tension: 1200, friction: 70 },
  slide: { mass: 1, tension: 500, friction: 45, clamp: true },
} satisfies Record<string, SpringConfig>;

const STEP_MS = 1000 / 120;
const cache = new Map<string, SpringEasing>();

export function springEasing(config: SpringConfig, velocity = 0): SpringEasing {
  const mass = config.mass ?? 1;
  const key = `${mass}:${config.tension}:${config.friction}:${config.clamp === true}`;
  const hit = velocity ? undefined : cache.get(key);
  if (hit != null) return hit;
  let x = 0;
  let v = velocity;
  const samples: number[] = [0];
  const dt = STEP_MS / 1000;
  for (let i = 0; i < 600; i++) {
    for (let sub = 0; sub < 8; sub++) {
      const a = (-config.tension * (x - 1) - config.friction * v) / mass;
      v += a * (dt / 8);
      x += v * (dt / 8);
      if (config.clamp && x >= 1) { x = 1; v = 0; break; }
    }
    samples.push(x);
    if (Math.abs(x - 1) < 0.001 && Math.abs(v) < 0.01) break;
  }
  samples[samples.length - 1] = 1;
  const easing = `linear(${samples.map((s) => Number(s.toFixed(4))).join(",")})`;
  const result = { easing, duration: Math.round((samples.length - 1) * STEP_MS) };
  if (!velocity) cache.set(key, result);
  return result;
}

export function springAnimation(name: string, config: SpringConfig, delayMs = 0): string {
  const { easing, duration } = springEasing(config);
  return `${name} ${duration}ms ${easing} ${delayMs}ms both`;
}
