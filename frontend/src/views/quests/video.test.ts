import { expect, test } from "vitest";
import { QuestVideoProgress, type QuestVideoSample } from "./video";

const sample = (position: number, now: number, patch: Partial<QuestVideoSample> = {}): QuestVideoSample => ({ position, now, duration: 10, playing: true, seeking: false, foreground: true, playbackRate: 1, ...patch });
test("video progress advances only over observed contiguous playback and clamps to the actual media boundary", () => {
  const progress = new QuestVideoProgress();
  progress.observe(sample(0, 0));
  progress.observe(sample(1, 1000));
  expect(progress.maximum).toBe(1);
  progress.observe(sample(9, 1250));
  expect(progress.maximum).toBe(1);
  progress.interrupt();
  progress.observe(sample(1, 2000));
  for (let second = 2; second <= 10; second++) progress.observe(sample(second, 1000 + second * 1000));
  expect(progress.maximum).toBe(10);
});
test.each([
  { foreground: false }, { playing: false }, { seeking: true }, { playbackRate: 2 },
])("hidden, paused, seeking or accelerated playback earns no progress: %j", (patch) => {
  const progress = new QuestVideoProgress();
  progress.observe(sample(0, 0));
  progress.observe(sample(1, 1000, patch));
  progress.observe(sample(2, 2000));
  expect(progress.maximum).toBe(0);
});
test("a suspended page does not turn its elapsed clock into video progress", () => {
  const progress = new QuestVideoProgress(2);
  progress.observe(sample(2, 0));
  progress.observe(sample(8, 60_000));
  expect(progress.maximum).toBe(2);
  progress.interrupt();
  progress.observe(sample(2, 61_000));
  progress.observe(sample(3, 62_000));
  expect(progress.maximum).toBe(3);
});
test("invalid duration, clock and position never become reportable progress", () => {
  for (const patch of [{ position: NaN }, { position: Infinity }, { duration: NaN }, { duration: 0 }, { now: Infinity }]) {
    const progress = new QuestVideoProgress();
    progress.observe(sample(0, 0));
    progress.observe(sample(1, 1000, patch));
    progress.observe(sample(2, 2000));
    expect(progress.maximum).toBe(0);
  }
});
