import { expect, test } from "vitest";
import type { VoiceState } from "@/discord/types";
import { pictureBounds, pictureSettings, snapCorner, snapWidth } from "./picturePosition";
import { pictureSource } from "./pictureSource";

function state(user: string, session = user): VoiceState {
  return { user_id: user, session_id: session, channel_id: "8", self_video: true, suppress: false, mute: false,
    deaf: false, self_deaf: false, self_mute: false, request_to_speak_timestamp: null };
}

const self = state("1"), first = state("2"), last = state("3"), watching = { ...state("4"), self_stream: true };
const cameras = [first, last];

test("a focused camera is preferred only for that session; watching wins over active speakers and self", () => {
  const focus = { ...first, stream: false };
  expect(pictureSource(cameras, watching, self, self, focus, last)).toEqual({ kind: "camera", state: first });
  expect(pictureSource([state("2", "another")], watching, self, self, focus, last)).toEqual({ kind: "watch", state: watching });
  expect(pictureSource(cameras, undefined, self, self, undefined, last)).toEqual({ kind: "share", state: self });
  expect(pictureSource(cameras, watching, undefined, self, { ...self, stream: false }, last)?.state).toBe(self);
});

test("a manually focused broadcast wins over remote playback only while its voice session matches", () => {
  const focus = { ...self, stream: true };
  expect(pictureSource(cameras, watching, self, self, focus, last)).toEqual({ kind: "share", state: self });
  expect(pictureSource(cameras, watching, state("1", "new"), self, focus, last)?.kind).toBe("watch");
  expect(pictureSource(cameras, watching, undefined, self, focus, last)?.kind).toBe("watch");
});

test("a focused but unwatched screen cannot open the player, and a departed speaker cannot displace the next camera", () => {
  const focus = { ...watching, stream: true };
  expect(pictureSource([], undefined, undefined, undefined, focus, watching)).toBeUndefined();
  expect(pictureSource(cameras, undefined, undefined, self, focus, last)?.state).toBe(last);
  expect(pictureSource([first, state("3", "new")], undefined, undefined, self, focus, last)?.state).toBe(first);
  expect(pictureSource([], undefined, undefined, self, focus, last)?.state).toBe(self);
});

const desktop = { width: 1400, height: 900 };
test("the release velocity can throw the floating call across the center on either axis", () => {
  const middle = { x: 750, y: 400 };
  expect(snapCorner(desktop, middle, { x: 0, y: 0 })).toBe("top-right");
  expect(snapCorner(desktop, middle, { x: -0.5, y: 0.5 })).toBe("bottom-left");
  expect(snapCorner(desktop, middle, { x: -0.5, y: 0 })).toBe("top-left");
  expect(snapCorner(desktop, middle, { x: 0, y: 0.5 })).toBe("bottom-right");
});

test("restoring a large view on a smaller display keeps the entire 16:9 player reachable", () => {
  const saved = pictureSettings({ openPosition: "bottom-right", pipWidths: { 0: 1280 } });
  expect(saved.pipWidths[0]).toBe(960);
  expect(pictureBounds(desktop, saved.openPosition, 320)).toMatchObject({ x: 1000, y: 588, width: 320 });
  expect(pictureBounds(desktop, "top-left", 400)).toMatchObject({ x: 80, y: 80, width: 400 });
  expect(pictureBounds({ width: 746, height: 800 }, "bottom-left", 960)).toMatchObject({ x: 80, width: 586 });
  for (const area of [{ width: 620, height: 225 }, { width: 260, height: 120 }, { width: 700, height: 85 }]) {
    const { x, y, width } = pictureBounds(area, saved.openPosition, saved.pipWidths[0]);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(area.width);
    expect(y + width * 9 / 16).toBeLessThanOrEqual(area.height);
  }
  expect(pictureSettings({ pipWidths: { 0: NaN } }).pipWidths[0]).toBe(320);
  expect([100, 218, 220, 980].map(snapWidth)).toEqual([200, 200, 240, 960]);
});
