import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { embedPlayer, playback, youTubeLinkId } from "./playback";

const origin = "https://w.soundcloud.com";
const cleanup: Array<() => void> = [];

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setInterval }));
  vi.stubGlobal("location", new URL("https://chat.example/channel"));
});
afterEach(() => {
  for (const dispose of cleanup) dispose();
  cleanup.length = 0;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function mount(url = `${origin}/player/`) {
  const post = vi.fn();
  const frame = Object.assign(new EventTarget(), { id: "widget", contentWindow: { postMessage: post } });
  const player = embedPlayer(url);
  if (!player || player.provider === "youtube" || player.provider === "tiktok") throw new Error(`Not an iframe player: ${url}`);
  const report = vi.fn();
  const disconnect = player.ref(frame as unknown as HTMLIFrameElement, report);
  if (!disconnect) throw new Error("Missing player connection");
  cleanup.push(disconnect);
  function send(data: unknown, from = new URL(url).origin, source: unknown = frame.contentWindow) {
    window.dispatchEvent(Object.assign(new Event("message"), { origin: from, source, data }));
  }
  return { post, frame, send, disconnect, report, src: new URL(player.src) };
}

function startNative() {
  const media = { pause: vi.fn() };
  playback(media, true);
  cleanup.push(() => playback(media, false));
  return media;
}

test("only HTTPS SoundCloud widgets at the exact player path retain their supplied options", () => {
  for (const path of ["/player", "/player/"]) {
    const url = `${origin}${path}?url=https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F42&auto_play=false`;
    expect(embedPlayer(url)?.src).toBe(url);
  }
  for (const url of ["http://w.soundcloud.com/player", "https://w.soundcloud.com.evil.example/player",
    "https://w.soundcloud.com@evil.example/player", "https://a:b@w.soundcloud.com/player", `${origin}:8443/player`,
    `${origin}/player/extra`, `${origin}/players`, `${origin}/player%2F`, `${origin}/player//`, "not a URL"]) {
    expect(embedPlayer(url)).toBeUndefined();
  }
});

test("only this frame can claim playback or acknowledge readiness, and teardown stops retries", () => {
  const local = startNative();
  const widget = mount();
  const other = mount();
  widget.post.mockClear();
  for (const method of ["play", "ready"]) {
    widget.send({ method }, `${origin}.evil.example`);
    widget.send({ method }, origin, {});
    widget.send({ method }, origin, null);
  }
  widget.send("{not JSON");
  widget.send({ event: "play" });
  expect(local.pause).not.toHaveBeenCalled();
  expect(widget.report).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1000);
  expect(widget.post).toHaveBeenCalledWith(JSON.stringify({ method: "addEventListener", value: "play" }), origin);
  widget.send(JSON.stringify({ method: "ready" }));
  widget.post.mockClear();
  vi.advanceTimersByTime(1000);
  expect(widget.post).not.toHaveBeenCalled();
  other.send({ method: "play" });
  expect(local.pause).toHaveBeenCalledOnce();
  widget.send({ method: "play" });
  expect(other.post).toHaveBeenLastCalledWith(JSON.stringify({ method: "pause", value: null }), origin);
  expect(widget.report).toHaveBeenLastCalledWith(expect.anything(), true);
  widget.frame.dispatchEvent(new Event("load"));
  widget.disconnect();
  widget.post.mockClear();
  const next = startNative();
  widget.send({ method: "play" });
  widget.frame.dispatchEvent(new Event("load"));
  vi.advanceTimersByTime(1000);
  expect(widget.post).not.toHaveBeenCalled();
  expect(next.pause).not.toHaveBeenCalled();
  expect(widget.report).toHaveBeenLastCalledWith(expect.anything(), false);
});

test("native, SoundCloud and Vimeo pause the previous player without stale events stealing playback", () => {
  const audio = startNative();
  const widget = mount();
  const vimeo = mount("https://player.vimeo.com/video/123");
  widget.send(JSON.stringify({ method: "play" }));
  expect(audio.pause).toHaveBeenCalledOnce();
  playback(audio, false);
  vimeo.send({ event: "play" });
  expect(widget.post).toHaveBeenLastCalledWith(JSON.stringify({ method: "pause", value: null }), origin);
  widget.send({ method: "pause" });
  const video = startNative();
  expect(vimeo.post).toHaveBeenLastCalledWith(JSON.stringify({ method: "pause", value: null }), vimeo.src.origin);
  widget.send({ method: "play" });
  expect(video.pause).toHaveBeenCalledOnce();
  widget.send({ method: "finish" });
  widget.post.mockClear();
  startNative();
  expect(widget.post).not.toHaveBeenCalled();
});

test("YouTube embeds grant only a video and a bounded time range, never an iframe URL", () => {
  const videoId = "jfKfPfyJRdk";
  for (const host of ["www.youtube.com", "youtube.com", "www.youtube-nocookie.com"]) {
    const base = `https://${host}/embed/${videoId}`;
    expect(embedPlayer(`${base}?start=15&end=50&origin=https://evil.example&enablejsapi=0&list=private&controls=0`))
      .toEqual({ provider: "youtube", videoId, start: 15, end: 50 });
    expect(embedPlayer(`${base}?start=7&end=4`)).toEqual({ provider: "youtube", videoId, start: 7, end: 0 });
    expect(embedPlayer(`${base}?start=-1&end=4294967296`)).toEqual({ provider: "youtube", videoId, start: 0, end: 0 });
  }
  for (const link of [`youtu.be/${videoId}`, `youtube.com/watch?t=20&v=${videoId}`, `m.youtube.com/watch?v=${videoId}`,
    `www.youtube.com/v/${videoId}`, `youtube.com/u/2/${videoId}`, `youtube.com/shorts/${videoId}`]) {
    expect(youTubeLinkId(`https://${link}`)).toBe(videoId);
    expect(embedPlayer(`https://${link}`)).toBeUndefined();
  }
  for (const link of [`http://youtu.be/${videoId}`, `https://youtube.com/watch?v=${videoId}&v=${videoId}`,
    `https://evil.example/embed/${videoId}`, `https://www.youtube.com.evil.example/embed/${videoId}`, `https://evil@youtube.com/embed/${videoId}`,
    `https://youtube.com:8443/embed/${videoId}`, `https://youtu.be/${videoId}/extra`, `https://youtube.com/embed/${videoId}e`,
    `https://youtube.com/embed/${videoId}%2Fa`, "https://youtube.com/embed/a", `https://evil.example/v/${videoId}`]) {
    expect(youTubeLinkId(link)).toBeUndefined();
    expect(embedPlayer(link)).toBeUndefined();
  }
});

test("TikTok accepts only a single official post ID, not arbitrary frame options or a playlist", () => {
  const id = "6718335390845095173";
  const base = "https://www.tiktok.com/player/v1/";
  for (const suffix of ["", "/", "?playlist=234&autoplay=1&utm_source=example#token"]) {
    expect(embedPlayer(base + id + suffix)).toEqual({ provider: "tiktok", videoId: id, start: 0, end: 0 });
  }
  for (const prefix of ["http://www.tiktok.com", "https://www.tiktok.com.evil.example", "https://a@www.tiktok.com", "https://tiktok.com", "https://www.tiktok.com:8443"]) {
    expect(embedPlayer(prefix + "/player/v1/" + id)).toBeUndefined();
  }
  for (const suffix of ["0", "012", "1%2F2", "abc", "1/2", "18446744073709551616", "?listType=playlist&list=1"]) {
    expect(embedPlayer(base + suffix)).toBeUndefined();
  }
  expect(embedPlayer("https://www.tiktok.com/@demo/video/" + id)).toBeUndefined();
});
