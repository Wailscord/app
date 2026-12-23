import { afterEach, expect, test, vi } from "vitest";
import { voiceWidth, resizeWaveform } from "@/views/audio/waveform";
import { cycleVoiceRate, useVoiceRate, voiceHistory } from "./voicePlayback";

const session = vi.hoisted(() => ({ account: "1" }));
vi.mock("@/stores/user", () => ({ getCurrentUserId: () => session.account }));

afterEach(() => {
  vi.unstubAllGlobals();
  useVoiceRate.setState(1);
  session.account = "1";
});

test("long clips average rounded slices; review fills its row instead of appending silence", () => {
  expect(resizeWaveform([1, 0, 0, 0, 1], 2, false)).toEqual([1 / 3, 0.5]);
  expect(resizeWaveform([1, 0], 5, true)).toEqual([1, 0.75, 0.5, 0.25, 0]);
  expect(resizeWaveform([1, 0], 5, false)).toEqual([1, 0, 0, 0, 0]);
  expect(resizeWaveform([], 3, true)).toEqual([0, 0, 0]);
  expect(resizeWaveform([0.3], 3, true)).toEqual([0.3, 0.3, 0.3]);
  expect(voiceWidth(0.5)).toBe(38);
  expect(voiceWidth(45)).toBe(290);
  expect(voiceWidth(1200)).toBe(290);
});

test("playback rate cycles while positions remember only the last 25 incomplete messages per login", () => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => data.get(k), setItem: (k: string, v: string) => data.set(k, v) });
  expect([1, 2, 3, 4].map(() => { cycleVoiceRate(); return useVoiceRate.getState(); })).toEqual([1.5, 2, 0.75, 1]);
  expect(voiceHistory(undefined, 20)).toBeUndefined();
  const item = (id: number) => voiceHistory(String(id), 20);
  for (let i = 0; i <= 25; i++) item(i)?.save(2);
  expect(item(0)?.initial).toBe(0);
  expect(item(1)?.initial).toBe(2);
  item(1)?.save(19);
  expect(item(1)?.initial).toBe(0);
  item(2)?.save(0.5);
  expect(item(2)?.initial).toBe(0);
  const old = item(3);
  session.account = "2";
  old?.save(15);
  expect(item(3)?.initial).toBe(0);
  session.account = "1";
  expect(item(3)?.initial).toBe(2);
});
