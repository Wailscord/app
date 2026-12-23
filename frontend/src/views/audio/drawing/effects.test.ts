import { expect, test } from "vitest";
import type { DrawingEvent } from "@/platform/types";
import { Artist, drawable, stampSize } from "./effects";
import { whiteOutline } from "./gestures";
import { contain, normalize } from "./paint";

const point: DrawingEvent = {
  senderId: "1234", strokeId: "1234567890abcdef", sequence: 0, x: .25, y: .75,
  kind: 0, width: 1920, height: 1080, end: false, color: 0x02c4df,
};

test("contained video excludes letterboxes and keeps all four frame edges reachable", () => {
  const tile = { width: 640, height: 640 };
  const wide = contain(tile, point);
  expect(normalize(wide, 320, 139)).toBeUndefined();
  expect(normalize(wide, 0, 140)).toEqual({ x: 0, y: 0 });
  expect(normalize(wide, 640, 500)).toEqual({ x: 1, y: 1 });
  expect(normalize(wide, 320, 501)).toBeUndefined();
  const tall = contain(tile, { width: 1080, height: 1920 });
  expect(normalize(tall, 139, 320)).toBeUndefined();
  expect(normalize(tall, 230, 480)).toEqual({ x: .25, y: .75 });
  expect(normalize(tall, 501, 320)).toBeUndefined();
  expect(normalize(contain({ width: 0, height: 0 }, point), 0, 0)).toBeUndefined();
});

test("outline contrast uses linear light, not the average sRGB byte", () => {
  expect(whiteOutline(new Uint8ClampedArray([117, 117, 117, 255]))).toBe(true);
  expect(whiteOutline(new Uint8ClampedArray([118, 118, 118, 255]))).toBe(false);
  expect(whiteOutline(new Uint8ClampedArray([0, 0, 255, 255, 0, 255, 0, 255]))).toBe(false);
});

test("a remote mark cannot supply media paths, impossible geometry or unbounded stamp sizes", () => {
  const stamp: DrawingEvent = { ...point, kind: 4, stampSize: 88, stampElapsed: 2040, emoji: { id: "123", animated: true } };
  expect(drawable(stamp)).toBe(true);
  expect(drawable({ ...stamp, emoji: { unicode: "\u{1f600}" } })).toBe(true);
  for (const changes of [{ emoji: { id: "1/../../2", animated: false } }, { emoji: { unicode: "https://example.org" } },
    { x: Infinity }, { y: NaN }, { x: 1.0001 }, { stampSize: 89 }, { stampElapsed: undefined }, { sequence: -1 }, { width: 0 }]) {
    expect(drawable({ ...stamp, ...changes })).toBe(false);
  }
});

test("release extends only the unfaded tail and does not duplicate its endpoint", () => {
  const artist = new Artist();
  artist.add(point, 0);
  artist.add({ ...point, x: .5, sequence: 2 }, 500);
  expect(artist.add({ ...point, x: .9, sequence: 1 }, 510)).toBe(false);
  artist.add({ ...point, x: .5, sequence: 3, end: true }, 4500);
  expect(artist.add({ ...point, sequence: 4 }, 4600)).toBe(false);
  expect(artist.trails.get(point.strokeId)?.points).toEqual([
    { x: .25, y: .75, expires: 5000 }, { x: .5, y: .75, expires: 6000 },
  ]);
  artist.advance(5999);
  expect(artist.trails.has(point.strokeId)).toBe(true);
  artist.advance(6000);
  expect(artist.trails.has(point.strokeId)).toBe(false);
  expect(artist.add({ ...point, end: true }, 6001)).toBe(false);
});

test("cursor end ignores old positions and only the active local cursor survives inactivity", () => {
  const cursor: DrawingEvent = { ...point, kind: 1 };
  const remote = new Artist(), local = new Artist();
  local.local = true;
  local.add(cursor, 0);
  remote.add(cursor, 0);
  remote.add({ ...cursor, end: true, sequence: 2 }, 100);
  expect(remote.add({ ...cursor, sequence: 1 }, 200)).toBe(false);
  expect(remote.cursor?.point.end).toBe(true);
  remote.advance(2600);
  local.advance(2600);
  expect(remote.cursor).toBeUndefined();
  expect(local.cursor?.point).toEqual(cursor);
});

test("ping replay protection survives visual expiry and is scoped to one sender", () => {
  const a = new Artist(), b = new Artist();
  const ping: DrawingEvent = { ...point, kind: 2 };
  expect(a.add(ping, 0)).toBe(true);
  expect(a.add(ping, 10)).toBe(false);
  expect(b.add(ping, 10)).toBe(true);
  a.advance(600);
  expect(a.pings.has(point.strokeId)).toBe(false);
  expect(a.add(ping, 1000)).toBe(false);
  for (let i = 0; i < 256; i++) a.add({ ...ping, strokeId: i.toString(16).padStart(16, "0") }, 1100);
  expect(a.pings.size).toBe(16);
  expect(a.add(ping, 1150)).toBe(true);
});

const growing: DrawingEvent = { ...point, kind: 4, stampSize: 24, stampElapsed: 350, emoji: { id: "234", animated: false } };

test("long presses grow from 16 to 88 pixels, with a grace period for taps", () => {
  expect([0, 150, 1075, 2000, 9999].map(stampSize)).toEqual([16, 16, 52, 88, 88]);
});

test("stamp updates cannot move the anchor, replace the emoji or revive a finished stamp", () => {
  const artist = new Artist();
  artist.add(growing, 0);
  artist.add({ ...growing, x: .99, emoji: undefined, sequence: 1, stampSize: 40 }, 100);
  expect(artist.add(growing, 200)).toBe(false);
  artist.add({ ...growing, kind: 3, sequence: 2, stampSize: 50 }, 220);
  expect(artist.stamps.get(point.strokeId)?.point).toMatchObject({ x: .25, emoji: growing.emoji, stampSize: 50 });
  artist.advance(5220);
  expect(artist.stamps.has(point.strokeId)).toBe(false);
  expect(artist.add({ ...growing, sequence: 3 }, 5230)).toBe(false);
});

test("missing stamp release settles after 1.5 s, but an explicit cancellation removes it immediately", () => {
  const artist = new Artist();
  artist.add(growing, 0);
  artist.advance(1499);
  expect(artist.stamps.get(point.strokeId)?.point.kind).toBe(4);
  artist.advance(1500);
  expect(artist.stamps.get(point.strokeId)?.point.kind).toBe(3);
  expect(artist.add({ ...growing, sequence: 1 }, 1600)).toBe(false);
  artist.advance(6500);
  expect(artist.stamps.has(point.strokeId)).toBe(false);
  const canceled = new Artist();
  canceled.add(growing, 0);
  canceled.add({ ...growing, sequence: 2, end: true }, 10);
  expect(canceled.stamps.has(point.strokeId)).toBe(false);
  expect(canceled.add({ ...growing, sequence: 1 }, 20)).toBe(false);
});
