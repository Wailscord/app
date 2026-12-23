import { expect, test } from "vitest";
import { springEasing } from "./motion";

function samples(easing: string): number[] {
  return easing.slice("linear(".length, -1).split(",").map(Number);
}

test("the native clamped Quest glow stops at the first target crossing", () => {
  const free = springEasing({ mass: 1, tension: 240, friction: 12 });
  const clipped = springEasing({ mass: 1, tension: 240, friction: 12, clamp: true });
  expect(Math.max(...samples(free.easing))).toBeGreaterThan(1);
  expect(Math.max(...samples(clipped.easing))).toBe(1);
  expect(Math.min(...samples(clipped.easing))).toBe(0);
  expect(clipped.duration).toBeLessThan(free.duration);
});

test("the overdamped Quest shine reaches its target without a negative or overshooting progress", () => {
  const shine = springEasing({ mass: 1, tension: 170, friction: 38, clamp: true });
  const progress = samples(shine.easing);
  expect(progress.every((value, index) => value >= 0 && value <= 1 && (index === 0 || value >= progress[index - 1]))).toBe(true);
  expect(progress.at(-1)).toBe(1);
});
