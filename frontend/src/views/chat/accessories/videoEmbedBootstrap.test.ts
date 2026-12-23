import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { afterEach, expect, test, vi } from "vitest";

const source = readFileSync(new URL("../../../../../internal/app/video_embed_bootstrap.js", import.meta.url), "utf8");
const origin = "https://www.youtube-nocookie.com";
const appOrigin = "https://player.test";

function mount(autoplay = true, playerURL = `${origin}/embed/a0_B---bZ9k`) {
  vi.useFakeTimers();
  const postMessage = vi.fn();
  const events: string[] = [];
  const frame = Object.assign(new EventTarget(), { src: "", setAttribute: vi.fn(), contentWindow: { postMessage } });
  const window = Object.assign(new EventTarget(), {
    webkit: { messageHandlers: { videoEmbed: { postMessage: (event: string) => events.push(event) } } },
    pauseVideoEmbed: undefined as (() => void) | undefined,
  });
  const document = { createElement: () => frame, body: { append: vi.fn() } };
  const context = createContext({ URL, setInterval, clearInterval, window, top: window, document,
    location: { origin: appOrigin }, appOrigin, playerURL, options: "mute=1", fullscreen: true, autoplay });
  runInContext("(() => {\n" + source + "\n})()", context);
  function receive(data: unknown, from = new URL(playerURL).origin, sender: unknown = frame.contentWindow) {
    window.dispatchEvent(Object.assign(new Event("message"), { origin: from, source: sender, data }));
  }
  return { receive, frame, window, postMessage, events };
}

afterEach(() => vi.useRealTimers());

test.each(["initialDelivery", "infoDelivery"])("%s can acknowledge the widget and report playback together", (event) => {
  const { receive, frame, events, postMessage } = mount();
  frame.dispatchEvent(new Event("load"));
  receive(JSON.stringify({ event, info: { playerState: 1, title: "private" } }));
  postMessage.mockClear();
  receive({ event: "onReady" });
  receive({ event: "onStateChange", info: 1 });
  receive({ event: "infoDelivery", info: { playerState: 3 } });
  receive({ event: "onStateChange", info: 2 });
  receive({ event: "onStateChange", info: 0 });
  vi.advanceTimersByTime(31000);
  expect(postMessage).not.toHaveBeenCalled();
  expect(events).toEqual(["ready", "playing", "paused", "ended"]);
});

test.each(["alreadyInitialized", "onReady"])("%s preserves a pending pause and stops retries before the frame load", (event) => {
  const { receive, frame, window, events, postMessage } = mount();
  window.pauseVideoEmbed?.();
  postMessage.mockClear();
  receive({ event });
  expect(postMessage).toHaveBeenLastCalledWith(expect.stringContaining('"pauseVideo"'), origin);
  postMessage.mockClear();
  frame.dispatchEvent(new Event("load"));
  vi.advanceTimersByTime(3000);
  expect(postMessage).not.toHaveBeenCalled();
  expect(events).toEqual(["ready"]);
  receive({ event: "onError", info: { message: "private" } });
  expect(events).toEqual(["ready", "failed"]);
});

test("other windows, mismatched origins and malformed snapshots cannot acknowledge or pause the private player", () => {
  const { receive, frame, events, postMessage } = mount(false);
  const active = { event: "initialDelivery", info: { playerState: 1 } };
  receive(active, origin + ".example");
  receive(active, origin, {});
  receive(active, origin, null);
  receive("not JSON");
  receive(JSON.stringify({ ...active, padding: "a".repeat(65536) }));
  for (const info of [null, "1", 1, [], undefined]) receive({ event: "infoDelivery", info });
  vi.advanceTimersByTime(2000);
  expect(events).toEqual([]);
  expect(postMessage).toHaveBeenCalledWith(expect.stringContaining('"listening"'), origin);
  const url = new URL(frame.src);
  expect(url.origin).toBe(origin);
  expect(url.searchParams.get("origin")).toBe(appOrigin);
  expect(url.searchParams.get("autoplay")).toBe("0");
});

const tiktok = "https://www.tiktok.com";
const post = tiktok + "/player/v1/6718335390845095173";
const playerReady = { "x-tiktok-player": true, type: "onPlayerReady" };

test("TikTok accepts only its own player, sends one play and never relays the post or provider error", () => {
  const { receive, frame, window, events, postMessage } = mount(true, post);
  expect(frame.src).toBe(post);
  frame.dispatchEvent(new Event("load"));
  vi.advanceTimersByTime(3100);
  receive(playerReady, origin);
  receive(playerReady, tiktok + ".example");
  receive(playerReady, tiktok, {});
  receive(playerReady, tiktok, null);
  receive(JSON.stringify(playerReady));
  receive({ type: "onPlayerReady" });
  receive({ ...playerReady, type: "onStateChange", value: 1 });
  expect(events).toEqual([]);
  expect(postMessage).not.toHaveBeenCalled();
  receive(playerReady);
  receive(playerReady);
  expect(postMessage).toHaveBeenCalledExactlyOnceWith({ type: "play", "x-tiktok-player": true }, tiktok);
  const state = { type: "onStateChange", "x-tiktok-player": true };
  receive({ ...state, value: 1 }, origin);
  receive({ ...state, value: 1 }, tiktok, {});
  receive({ ...state, value: "1" });
  expect(events).toEqual(["ready"]);
  for (const value of [1, 3, 5, 1, 2, 0]) receive({ ...state, value });
  window.pauseVideoEmbed?.();
  expect(postMessage).toHaveBeenLastCalledWith({ type: "pause", "x-tiktok-player": true }, tiktok);
  receive({ ...playerReady, type: "onPlayerError", value: { errorCode: 1001, details: "private" } });
  expect(events).toEqual(["ready", "playing", "paused", "ended", "failed"]);
});

test.each([false, true])("TikTok readiness cannot resume playback after an earlier pause (initial autoplay: %s)", (autoplay) => {
  const { receive, window, events, postMessage } = mount(autoplay, post);
  if (autoplay) window.pauseVideoEmbed?.();
  receive(playerReady);
  receive(playerReady);
  expect(postMessage).toHaveBeenCalledExactlyOnceWith({ type: "pause", "x-tiktok-player": true }, tiktok);
  expect(events).toEqual(["ready"]);
});
