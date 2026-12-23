import { afterEach, expect, test, vi } from "vitest";
import type { VoiceState } from "@/discord/types";
import { placement } from "./surface";
import { detached, windowKey } from "./target";

const person: VoiceState = { channel_id: "8", user_id: "4", session_id: "first", self_video: true, self_stream: true,
  mute: false, deaf: false, self_mute: false, self_deaf: false, suppress: false, request_to_speak_timestamp: null };
const tile = { user_id: person.user_id, session_id: person.session_id, stream: false };
const camera = { channelId: "8", tile };
const stream = { channelId: "8", tile: { ...tile, stream: true } };
const room = { channelId: "8" };

afterEach(() => vi.unstubAllGlobals());

test("detaching one camera does not also hide the stream, a replacement session or a different call", () => {
  expect(detached([camera], "8", person)).toBe(true);
  expect(detached([camera], "8", person, true)).toBe(false);
  expect(detached([camera], "8", { ...person, session_id: "new" })).toBe(false);
  expect(detached([camera], "9", person)).toBe(false);
  expect(detached([camera], "8")).toBe(false);
  expect(detached([room], "8")).toBe(true);
  expect(detached([room], "8", person)).toBe(false);
});

test("a stream loses its tile as soon as the owner stops even if their camera remains", () => {
  expect(detached([stream], "8", person, true)).toBe(true);
  expect(detached([stream], "8", { ...person, self_stream: false }, true)).toBe(false);
  expect(detached([stream], "8", person)).toBe(false);
});

test("tile placement survives reconnects but does not mix a participant with their stream or the whole room", () => {
  vi.stubGlobal("window", { outerWidth: 1054, outerHeight: 720, screenX: 10, screenY: 4 });
  const key = windowKey(camera);
  vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({
    [key]: { width: 640, height: 360, x: -1100, y: 9, alwaysOnTop: true },
    [windowKey(room)]: { width: -2, height: 0, x: "0,menubar=yes", alwaysOnTop: "true" },
  }) });
  const restored = placement(windowKey({ channelId: "8", tile: { ...tile, session_id: "new" } }));
  expect(restored.features).toContain("width=640,height=360,left=-1100,top=9");
  expect(restored.pinned).toBe(true);
  expect(placement(windowKey(stream)).features).toContain("width=854,height=480,left=110,top=124");
  expect(placement(windowKey(room))).toEqual(placement(windowKey(stream)));
  expect(placement(windowKey({ ...camera, channelId: "9" })).pinned).toBe(false);
});
