import type { VoiceDetails } from "@/platform/types";
import { updateStats, voiceQuality, type VoiceStats } from "./voiceStats";

export type StreamProblem = "sound" | "loss" | "rate" | "network";

const SHORT = 15, LONG = 30;
const LOSS_LIMIT = 10;

const average = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

export function lowestRate(fps = 30) {
  return fps <= 5 ? 3 : fps <= 15 ? 8 : fps <= 30 ? 15 : 30;
}

class Samples {
  private values: number[] = [];

  add(value: number) {
    this.values.push(value);
    if (this.values.length > LONG) this.values.shift();
  }

  clear() { this.values = []; }

  some(test: (value: number) => boolean) {
    return this.values.length >= SHORT && (test(average(this.values.slice(-SHORT))) || test(average(this.values)));
  }
}

export class StreamHealth {
  private stats?: VoiceStats;
  private readonly loss = new Samples();
  private readonly shown = new Samples();
  private readonly offered = new Samples();
  private frames = 0;
  private captured = 0;
  private second?: number;

  details(details: VoiceDetails) { this.stats = updateStats(this.stats, details); }

  count(frames: number, captured = frames) {
    this.frames += frames;
    this.captured += captured;
  }

  check(now: number, fps: number | undefined, limit = lowestRate(fps)): StreamProblem | undefined {
    if (fps == null) {
      this.reset();
      return this.network();
    }
    this.second ??= now;
    if (now - this.second >= 1000) {
      const seconds = (now - this.second) / 1000;
      this.shown.add(this.frames / seconds);
      this.offered.add(this.captured / seconds);
      if (this.stats?.lossPercent != null) this.loss.add(this.stats.lossPercent);
      this.frames = this.captured = 0;
      this.second = now;
    }
    if (this.loss.some((value) => value > LOSS_LIMIT)) return "loss";
    if (this.shown.some((value) => value < limit) && !this.offered.some((value) => value < limit)) return "rate";
    return this.network();
  }

  private network() { return voiceQuality(this.stats) === "bad" ? "network" as const : undefined; }

  private reset() {
    for (const samples of [this.loss, this.shown, this.offered]) samples.clear();
    this.frames = this.captured = 0;
    this.second = undefined;
  }
}
