import { expect, test } from "vitest";
import { defaultClipSettings, expiredClips } from "./clipSettings";
import { clipEncoding } from "./recorder";

const now = Date.parse("2026-12-20T00:00:00Z"), DAY = 86_400_000;
const clip = (id: string, days: number, extra = {}) => ({ id, createdAt: now - days * DAY, durationMs: 1000, size: 1, ...extra });

test("automatic deletion keeps recent, favorite and posted clips", () => {
  const clips = [clip("old", 8), clip("new", 6), clip("favorite", 90, { isFavorite: true }), clip("posted", 90)];
  const expired = (autoDeleteScope: "all" | "auto" | "manual") => expiredClips(clips, new Set(["posted"]), { autoDeleteScope, autoDeleteAfterDays: 7 }, now).map(({ id }) => id);
  expect(expired("all")).toEqual(["old"]);
  expect(expired("manual")).toEqual(["old"]);
  expect(expired("auto")).toEqual([]);
});

test("the chosen quality limits the picture, and a longer clip lowers the bitrate to fit the file limit", () => {
  const share = { width: 3840, height: 2160, fps: 60 };
  const encode = (resolution: number, frameRate: number, clipsLength = 30_000) => clipEncoding(share, { clipsQuality: { ...defaultClipSettings.clipsQuality, resolution, frameRate }, clipsLength });
  expect(encode(1080, 60)).toMatchObject({ width: 1920, height: 1080, framerate: 60, codec: "avc1.42002a" });
  expect(encode(480, 30)).toMatchObject({ width: 852, height: 480, framerate: 30 });
  expect(encode(0, 60)).toMatchObject({ width: 3840, height: 2160 });
  for (const length of [30_000, 60_000, 120_000]) expect(encode(0, 60, length).bitrate / 8 * length / 1000).toBeLessThan(63 << 20);
});
