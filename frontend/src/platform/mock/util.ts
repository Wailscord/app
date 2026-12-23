import { DISCORD_EPOCH } from "@/utils/snowflake";

const EPOCH = BigInt(DISCORD_EPOCH);

export function sf(ms: number, increment = 0): string {
  return (((BigInt(Math.floor(ms)) - EPOCH) << 22n) | BigInt(increment & 0x3fffff)).toString();
}

export function msOf(id: string): number {
  return Number((BigInt(id) >> 22n) + EPOCH);
}

export function iso(ms: number): string {
  return new Date(ms).toISOString().replace("Z", "000+00:00");
}

export const NOW = Math.floor(Date.now() / 3_600_000) * 3_600_000;
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick<T>(r: () => number, items: readonly T[]): T {
  return items[Math.floor(r() * items.length)];
}

export function hash(seed: string): string {
  let h1 = 0x811c9dc5;
  let out = "";
  for (let round = 0; round < 4; round++) {
    for (let i = 0; i < seed.length; i++) h1 = Math.imul(h1 ^ seed.charCodeAt(i), 0x01000193) >>> 0;
    h1 = Math.imul(h1 ^ round, 0x01000193) >>> 0;
    out += h1.toString(16).padStart(8, "0");
  }
  return out;
}

export function clone<T>(v: T): T {
  return structuredClone(v);
}
