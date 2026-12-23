import { surrogateToName } from "@/markdown/emoji";
import type { DrawingEvent, DrawingPoint } from "@/platform/types";
import { snowflake } from "@/utils/snowflake";

export const lifetime = 5000;
export const fade = 600;
const hold = 1500;

export interface Position { x: number; y: number }
export interface TrailPoint extends Position { expires: number }
export interface Trail {
  color: string;
  outline: string;
  points: TrailPoint[];
  sequence: number;
  ended: boolean;
}
export interface Mark {
  point: DrawingPoint;
  time: number;
}

export function color(point: DrawingPoint) {
  return `#${point.color.toString(16).padStart(6, "0")}`;
}

export function stampSize(elapsed: number) {
  return Math.round(16 + 72 * Math.max(0, Math.min(1, (elapsed - 150) / 1850)));
}

export function drawable(p: DrawingEvent) {
  if (!p || !snowflake(p.senderId) || typeof p.strokeId !== "string" || !/^[0-9a-f]{16}$/.test(p.strokeId) ||
      !Number.isInteger(p.width) || p.width < 1 || p.width > 65535 ||
      !Number.isInteger(p.height) || p.height < 1 || p.height > 65535 ||
      p.outlineWhite !== undefined && typeof p.outlineWhite !== "boolean" ||
      !Number.isInteger(p.sequence) || p.sequence < 0 || p.sequence > 0xffffffff ||
      !Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1 ||
      !Number.isInteger(p.color) || p.color < 0 || p.color > 0xffffff ||
      !Number.isInteger(p.kind) || p.kind < 0 || p.kind > 4 || typeof p.end !== "boolean") return false;
  const { stampSize: size, stampElapsed: elapsed, emoji } = p;
  if (p.kind >= 3 && (size == null || !Number.isInteger(size) || size < 16 || size > 88)) return false;
  if (p.kind === 4 && (elapsed == null || !Number.isInteger(elapsed) || elapsed < 0 || elapsed > 0xffffffff)) return false;
  if (emoji === undefined) return true;
  if (!emoji || typeof emoji !== "object") return false;
  if ("id" in emoji) return snowflake(emoji.id) && typeof emoji.animated === "boolean";
  return typeof emoji.unicode === "string" && emoji.unicode.length <= 64 && !!surrogateToName(emoji.unicode);
}

function remember(ids: Set<string>, id: string) {
  ids.add(id);
  trim(ids, 256);
}

function trim<T>(items: Set<string> | Map<string, T>, limit: number) {
  if (items.size <= limit) return;
  for (const id of items.keys()) {
    items.delete(id);
    break;
  }
}

function shorten(points: TrailPoint[], now: number) {
  let first = 0;
  while (first + 1 < points.length && points[first + 1].expires <= now) first++;
  if (first) points.splice(0, first);
}

export class Artist {
  readonly trails = new Map<string, Trail>();
  readonly pings = new Map<string, Mark>();
  readonly stamps = new Map<string, Mark>();
  private readonly pingIds = new Set<string>();
  private readonly stampIds = new Set<string>();
  cursor?: Mark;
  local = false;
  pencil = false;
  changed = false;

  add(p: DrawingPoint, now: number): boolean {
    const id = p.strokeId;
    switch (p.kind) {
      case 0: return this.stroke(p, now);
      case 1:
        if (this.cursor?.point.strokeId === id && this.cursor.point.sequence >= p.sequence) return false;
        this.cursor = { point: p, time: now };
        break;
      case 2:
        if (this.pingIds.has(id)) return false;
        remember(this.pingIds, id);
        this.pings.set(id, { point: p, time: now });
        trim(this.pings, 16);
        break;
      case 3:
      case 4: {
        const previous = this.stamps.get(id);
        if (this.stampIds.has(id) || previous && previous.point.sequence >= p.sequence) return false;
        if (p.kind === 3 || p.end) remember(this.stampIds, id);
        if (p.kind === 4 && p.end) {
          this.stamps.delete(id);
          break;
        }
        if (this.cursor) this.cursor.time = now;
        const anchor = previous?.point;
        const point = anchor ? { ...p, x: anchor.x, y: anchor.y, emoji: anchor.emoji } : p;
        this.stamps.set(id, { point, time: now });
        trim(this.stamps, 32);
        break;
      }
    }
    this.changed = true;
    return true;
  }

  private stroke(p: DrawingPoint, now: number) {
    let trail = this.trails.get(p.strokeId);
    if (!trail || (trail.points.at(-1)?.expires ?? 0) <= now) {
      if (p.end) return false;
      trail = { color: color(p), outline: p.outlineWhite ? "#ffffff" : "#000000", points: [], sequence: -1, ended: false };
      this.trails.set(p.strokeId, trail);
      trim(this.trails, 64);
    }
    if (trail.ended || p.sequence <= trail.sequence) return false;
    trail.sequence = p.sequence;
    trail.ended = p.end;
    const points = trail.points;
    shorten(points, now);
    const last = points.at(-1);
    if (!p.end || last?.x !== p.x || last.y !== p.y) {
      points.push({ x: p.x, y: p.y, expires: now + lifetime });
      if (points.length > 256) points.shift();
    }
    if (p.end) for (const point of points) {
      if (point.expires > now + fade) point.expires = Math.max(point.expires, now + hold);
    }
    return true;
  }

  advance(now: number) {
    let next = Infinity;
    for (const [id, trail] of this.trails) {
      if ((trail.points.at(-1)?.expires ?? 0) <= now) this.trails.delete(id);
      else {
        shorten(trail.points, now);
        next = Math.min(next, trail.points[0].expires - fade);
      }
    }
    for (const [id, ping] of this.pings) {
      if (now - ping.time < fade) continue;
      this.pings.delete(id);
      this.changed = true;
    }
    if (!this.local && this.cursor) {
      if (now - this.cursor.time >= 2500) {
        this.cursor = undefined;
        this.changed = true;
      } else next = Math.min(next, this.cursor.time + 2500);
    }
    for (const [id, stamp] of this.stamps) {
      if (stamp.point.kind === 4 && now - stamp.time >= hold) {
        remember(this.stampIds, id);
        stamp.point = { ...stamp.point, kind: 3 };
        stamp.time += hold;
        this.changed = true;
      }
      if (now - stamp.time >= lifetime) {
        this.stamps.delete(id);
        this.changed = true;
      } else next = Math.min(next, stamp.time + (stamp.point.kind === 4 ? hold : lifetime));
    }
    return this.pings.size ? now : next;
  }
}
