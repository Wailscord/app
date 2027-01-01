import { expect, test } from "vitest";
import { MAX_ZOOM, glide, panRange, resist, resistZoom, spring, zoomView } from "./viewerTransform";

test("zooming keeps the point between the fingers in place and follows them when they move", () => {
  const view = { scale: 1.5, x: 20, y: -10 };
  const focus = { x: 60, y: 40 };
  const under = (v: typeof view, at: typeof focus) => ({ x: (at.x - v.x) / v.scale, y: (at.y - v.y) / v.scale });
  const next = zoomView(view, 3, focus);
  expect(under(next, focus).x).toBeCloseTo(under(view, focus).x);
  expect(under(next, focus).y).toBeCloseTo(under(view, focus).y);
  const moved = zoomView(view, 3, focus, { x: 90, y: 10 });
  expect(under(moved, { x: 90, y: 10 }).x).toBeCloseTo(under(view, focus).x);
});

test("a picture that fits the screen can't be panned and a larger one stops at its edges", () => {
  expect(panRange(1, 400, 400, 30)).toEqual({ min: 0, max: 0 });
  expect(panRange(2, 400, 400)).toEqual({ min: -200, max: 200 });
  expect(panRange(3, 400, 400, 30)).toEqual({ min: -370, max: 430 });
});

test("pulling past an edge or a zoom limit gives way less and less", () => {
  const range = { min: -100, max: 100 };
  expect(resist(50, range, 400)).toBe(50);
  const near = resist(150, range, 400), far = resist(500, range, 400);
  expect(near).toBeGreaterThan(100);
  expect(near).toBeLessThan(150);
  expect(far).toBeGreaterThan(near);
  expect(far).toBeLessThan(500);
  expect(resist(-150, range, 400)).toBeCloseTo(-near);
  expect(resistZoom(.5)).toBeGreaterThan(.5);
  expect(resistZoom(.5)).toBeLessThan(1);
  expect(resistZoom(2 * MAX_ZOOM)).toBeLessThan(2 * MAX_ZOOM);
});

test("a release starts at the position and speed of the finger", () => {
  const range = { min: -100, max: 100 };
  for (const curve of [spring(40, 0, 600), glide(0, 200, range), glide(0, 2000, range), glide(140, 0, range)]) {
    const from = curve.at(0), speed = (curve.at(.0001) - from) / .0001;
    const expected = [[40, 600], [0, 200], [0, 2000], [140, 0]];
    expect(expected.some(([x, v]) => Math.abs(x - from) < 1e-6 && Math.abs(v - speed) < 10)).toBe(true);
    expect(Math.abs(curve.at(curve.duration) - curve.end)).toBeLessThan(1);
  }
  expect(glide(0, 200, range).end).toBe(65);
  expect(glide(0, 2000, range).end).toBe(100);
  expect(glide(140, 0, range).end).toBe(100);
  expect(glide(40, 0, range)).toMatchObject({ end: 40, duration: 0 });
});
