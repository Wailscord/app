import { expect, test } from "vitest";
import type { VoiceState } from "@/discord/types";
import { automaticFocus, callTileWidth } from "./callGrid";

const self = { user_id: "me", session_id: "one" } as VoiceState;
const peer = { user_id: "two", session_id: "two" } as VoiceState;
const camera = { user_id: "three", session_id: "three", self_video: true } as VoiceState;

test("automatic focus follows the stream being watched, never a new session or an idle share", () => {
  const stream = { ...peer, self_stream: true };
  const states = [self, stream, camera];
  expect(automaticFocus(states, [stream], "me", { ownerId: "two", sessionId: "two" })).toEqual({ state: stream, stream: true });
  expect(automaticFocus(states, [stream], "me", { ownerId: "two", sessionId: "old" })?.state).toBe(camera);
  expect(automaticFocus(states, [stream], "me")?.state).toBe(camera);
});

test("automatic focus prefers the only camera, then a peer, then self", () => {
  expect(automaticFocus([self, peer, camera], [], "me")?.state).toBe(camera);
  expect(automaticFocus([{ ...self, self_video: true }, peer, camera], [], "me")?.state).toBe(peer);
  expect(automaticFocus([self], [], "me")?.state).toBe(self);
  expect(automaticFocus([], [peer], "me")).toBeUndefined();
});

test("packs an incomplete last row without reserving an outer gap", () => {
  expect(callTileWidth(5, 976, 368)).toBe(320);
  expect(callTileWidth(2, 320, 368)).toBe(320);
  expect(callTileWidth(2, 648, 180)).toBe(320);
});

test("rounds down before a fractional measurement forces another flex row", () => {
  expect(callTileWidth(5, 975.75, 368)).toBe(319);
});

test("uses the available height without clipping a row", () => {
  expect(callTileWidth(5, 1100, 370)).toBe(321);
});

test("fits 25 and scrolls larger calls without shrinking tiles as people join", () => {
  expect(callTileWidth(25, 1032, 595)).toBe(200);
  expect(callTileWidth(26, 1032, 595)).toBe(201);
  expect(callTileWidth(100, 1032, 595)).toBe(201);
  expect(callTileWidth(26, 1100, 572)).toBe(192);
});

test("keeps tiles readable in short views but never wider than a narrow view", () => {
  expect(callTileWidth(10, 300, 30)).toBe(128);
  expect(callTileWidth(3, 80, 20)).toBe(80);
});

test.each([[0, 640, 360], [2, 0, 360], [2, 640, 0]])("empty grid for %i tiles in %i by %i", (count, width, height) => {
  expect(callTileWidth(count, width, height)).toBe(0);
});
