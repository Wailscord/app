import { expect, test } from "vitest";
import { averagePing, updateStats, voiceQuality } from "./voiceStats";

test.each([
  [undefined, 20, "unknown"], [0, 0, "fine"], [250, 5, "fine"], [250.1, undefined, "average"],
  [20, 5.1, "average"], [500, 10, "average"], [500.1, undefined, "bad"], [40, 10.1, "bad"],
])("grades %s ms with %s percent outbound loss as %s", (pingMs, lossPercent, expected) => {
  expect(voiceQuality(updateStats(undefined, { pingMs, lossPercent }))).toBe(expected);
});

test("loss-only reports, rekeys and timeouts don't duplicate a ping or invent a zero", () => {
  const first = updateStats(undefined, { pingMs: 42, verificationId: "one" });
  const loss = updateStats(first, { lossPercent: 16, verificationId: "one" });
  expect(voiceQuality(loss)).toBe("bad");
  const expired = updateStats(loss, { verificationId: "two" });
  expect(expired.lossPercent).toBeUndefined();
  expect(voiceQuality(expired)).toBe("fine");
  const timeout = updateStats(expired, { timedOut: true });
  expect(voiceQuality(timeout)).toBe("bad");
  const next = updateStats(timeout, { pingMs: 18 });
  expect(voiceQuality(next)).toBe("fine");
  expect(averagePing(next.pings)).toBe(30);
  const replaced = updateStats(loss, { reset: true });
  expect(voiceQuality(replaced)).toBe("unknown");
  expect(averagePing(replaced.pings)).toBeUndefined();
  expect(replaced.verificationId).toBeUndefined();
});

test("the retained ping window matches the desktop after eviction", () => {
  let stats = updateStats(undefined, { pingMs: 1 });
  for (let pingMs = 2; pingMs <= 201; pingMs++) stats = updateStats(stats, { pingMs });
  expect(stats.pings[0].value).toBe(3);
  expect(stats.pings.at(-1)?.value).toBe(201);
  expect(averagePing(stats.pings)).toBe(12.5);
});
