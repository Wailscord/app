import { expect, it } from "vitest";
import { StreamHealth } from "./streamHealth";

const details = (lossPercent?: number) => ({ timedOut: false, pingMs: 20, lossPercent });

function run(health: StreamHealth, from: number, seconds: number, frames: number, captured: number, fps: number | undefined = 30) {
  let problem;
  for (let i = 0; i < seconds; i++) {
    health.count(frames, captured);
    problem = health.check((from + i + 1) * 1000, fps);
  }
  return problem;
}

it("reports a slow encoder only after 15 seconds and never for a still screen", () => {
  const slow = new StreamHealth();
  slow.details(details());
  slow.check(0, 30);
  expect(run(slow, 0, 14, 5, 30)).toBeUndefined();
  expect(run(slow, 14, 2, 5, 30)).toBe("rate");
  const still = new StreamHealth();
  still.details(details());
  still.check(0, 30);
  expect(run(still, 0, 40, 1, 1)).toBeUndefined();
});

it("puts loss before other problems and forgets it when nobody watches", () => {
  const health = new StreamHealth();
  health.details(details(12));
  health.check(0, 30);
  expect(run(health, 0, 20, 30, 30)).toBe("loss");
  health.details(details(0));
  expect(health.check(21_000, undefined)).toBeUndefined();
  expect(run(health, 21, 10, 30, 30)).toBeUndefined();
});
