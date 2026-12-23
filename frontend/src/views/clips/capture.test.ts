import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { DiscordService } from "@/platform/native";
import { emit } from "@/stores/dispatcher";
import { capturePicture, clipGame, setClipSource, startClipping, stopClipping, useClipCapture, type ClipSource } from "./capture";
import { clipSession } from "./library";

vi.mock("@/platform/native", () => ({ DiscordService: { setClipCapture: vi.fn() } }));
vi.mock("@/extensions/registry", () => ({ showToast: vi.fn() }));

const source: ClipSource = {
  account: "1", callId: "call", share: 7, profile: { width: 1280, height: 720, fps: 30, resolution: 720 },
  windowName: () => undefined,
};
const signal = vi.mocked(DiscordService.setClipCapture);
const configure = vi.fn(), close = vi.fn(), encode = vi.fn();
const picture = { timestamp: 0 } as VideoFrame;
function login(premium = 2) {
  emit("READY", { user: { id: "1", premium_type: premium }, guilds: [], auth_session_id_hash: "identity", session_id: "gateway" });
}

beforeEach(() => {
  vi.stubGlobal("VideoEncoder", class {
    static async isConfigSupported() { return { supported: true }; }
    configure = configure;
    close = close;
    encode = encode;
    encodeQueueSize = 0;
  });
  signal.mockResolvedValue(undefined);
  login();
  setClipSource(source);
});
afterEach(async () => {
  setClipSource();
  emit("LOGOUT", null);
  await Promise.resolve();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

test("only an unambiguous currently playing window can be proposed as a Board game", () => {
  const game = { name: "Pixel Foundry", type: 0, application_id: "8", details: "not public" };
  expect(clipGame(game.name, [game])).toEqual({ applicationId: "8", applicationName: game.name });
  expect(clipGame(undefined, [game])).toBeUndefined();
  expect(clipGame("Pixel Foundry - private project", [game])).toBeUndefined();
  expect(clipGame(game.name, [game, { ...game, application_id: "9" }])).toBeUndefined();
  for (const patch of [{ application_id: "0" }, { application_id: undefined }, { type: 2 }]) {
    expect(clipGame(game.name, [{ ...game, ...patch }])).toBeUndefined();
  }
});

test("stale confirmations, unentitled accounts and failed announcements never open an encoder", async () => {
  await startClipping({ ...source });
  login(1);
  await startClipping(source);
  expect(signal).not.toHaveBeenCalled();
  login();
  signal.mockRejectedValueOnce(new Error("not authorized"));
  await startClipping(source);
  expect(signal).toHaveBeenCalledWith("1", "gateway", "call", 7, true);
  expect(configure).not.toHaveBeenCalled();
  expect(useClipCapture.getState().phase).toBe("off");
});

test("a stop during enable sends the reset after the late result and never starts recording", async () => {
  let release: (() => void) | undefined;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const sent = new Promise<void>((resolve) => {
    signal.mockImplementationOnce(() => { resolve(); return pending; });
  });
  const starting = startClipping(source);
  await sent;
  stopClipping();
  capturePicture(7, picture);
  expect(encode).not.toHaveBeenCalled();
  assert.isDefined(release);
  release();
  await starting;
  expect(signal.mock.calls.map((args) => args.at(-1))).toEqual([true, false]);
  expect(configure).not.toHaveBeenCalled();
});

test.each(["logout", "relogin", "auth", "downgrade", "disconnect", "replacement"])("a %s releases the encoder and stops consuming old pictures", async (reason) => {
  const scope = clipSession();
  await startClipping(source);
  capturePicture(6, picture);
  expect(encode).not.toHaveBeenCalled();
  capturePicture(7, picture);
  expect(encode).toHaveBeenCalledWith(picture, { keyFrame: true });
  switch (reason) {
    case "logout": emit("LOGOUT", null); break;
    case "relogin": login(); break;
    case "auth": emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "identity" }); break;
    case "downgrade": emit("USER_UPDATE", { id: "1", premium_type: 1 }); break;
    case "disconnect": emit("CONNECTION_CLOSED", null); break;
    case "replacement": setClipSource({ ...source, share: 8 }); break;
  }
  await Promise.resolve();
  if (reason !== "replacement") expect(scope?.signal.aborted).toBe(true);
  expect(close).toHaveBeenCalledOnce();
  expect(signal).toHaveBeenLastCalledWith("1", "gateway", "call", 7, false);
  capturePicture(7, { timestamp: 100_000 } as VideoFrame);
  expect(encode).toHaveBeenCalledOnce();
  expect(useClipCapture.getState().phase).toBe("off");
});
