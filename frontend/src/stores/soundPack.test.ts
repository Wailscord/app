import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { murmurhash3 } from "@/utils/murmurhash";
import { emit } from "./dispatcher";
import { seasonalSound, setWinterSounds, useSoundPack, watchSoundPack } from "./soundPack";
import "./user";

let stop: () => void;
const start = 1_797_267_600_000, end = 1_799_082_000_000;

function account(bucket: number) {
  const assignment = [murmurhash3("2026-11-holiday-ringtone"), bucket, 0];
  emit("READY", { user: { id: "1" }, guilds: [], session_id: "local",
    apex_experiments: { assignments: { 1: { 1: { assignments: [assignment] } } } } });
}

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  vi.useFakeTimers();
  vi.setSystemTime(start);
  stop = watchSoundPack();
});

afterEach(() => {
  stop();
  emit("LOGOUT", null);
  useSoundPack.setState(useSoundPack.getInitialState());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("the event changes only its own cues and never re-enables an opted-out device", () => {
  account(0);
  setWinterSounds(true);
  expect(seasonalSound("call_ringing")).toBeUndefined();
  account(1);
  const ring = seasonalSound("call_ringing");
  expect(ring).toMatch(/.mp3$/);
  expect(seasonalSound("call_calling")).not.toBe(ring);
  expect(seasonalSound("stream_started")).toBeUndefined();
  expect(seasonalSound("message1")).toBeUndefined();
  setWinterSounds(false);
  stop();
  account(1);
  stop = watchSoundPack();
  expect(useSoundPack.getState().available).toBe(true);
  expect(seasonalSound("call_ringing")).toBeUndefined();
  setWinterSounds(true);
  expect(seasonalSound("call_ringing")).toBe(ring);
  account(0);
  expect(seasonalSound("call_ringing")).toBeUndefined();
});

test("an open client enters the event at its start and stops immediately after its inclusive end", () => {
  vi.setSystemTime(start - 1);
  account(1);
  expect(useSoundPack.getState().available).toBe(false);
  vi.advanceTimersByTime(1);
  expect(seasonalSound("user_join")).toBeDefined();
  vi.setSystemTime(end);
  account(1);
  expect(seasonalSound("user_join")).toBeDefined();
  vi.advanceTimersByTime(1);
  expect(seasonalSound("user_join")).toBeUndefined();
  expect(useSoundPack.getState().available).toBe(false);
});
