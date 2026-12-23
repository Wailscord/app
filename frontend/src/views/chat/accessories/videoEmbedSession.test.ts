import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AppService } from "@/platform/native";
import { watchNativeSurface } from "@/components/common/layer/nativeSurface";
import { playback } from "./playback";
import { playVideoEmbed } from "./videoEmbedSession";

vi.mock("@/platform/native", () => ({ AppService: {
  startVideoEmbed: vi.fn(), stopVideoEmbed: vi.fn(), pauseVideoEmbed: vi.fn(),
  layoutVideoEmbed: vi.fn(), nextVideoEmbedEvent: vi.fn(),
} }));
const layers = { children: [] as ReturnType<typeof layer>[], get lastElementChild() { return this.children.at(-1); } };
vi.mock("@/components/common/layer/Layer", () => ({ getLayerContainer: () => layers }));
function layer(left: number, top: number, width: number, height: number, owner = false) {
  return {
    getBoundingClientRect: () => ({ left, top, right: left + width, bottom: top + height, width, height }),
    contains: () => owner, checkVisibility: () => true,
    get previousElementSibling(): object | undefined { return layers.children[layers.children.indexOf(this) - 1]; },
  };
}
let reportClip: (ratio: number) => void;
let reportResize: () => void;
let initialClip: number | undefined;
let upload: ReturnType<typeof layer> | undefined;
const native = vi.mocked(AppService);
const video = { provider: "youtube", videoId: "jfKfPfyJRdk", surface: "chat", start: 5, end: 90 } as const;
const slot = {
  getBoundingClientRect: () => ({ left: 10, top: 10, right: 410, bottom: 235, width: 400, height: 225 }),
  contains: (element: unknown) => element === slot,
  closest: vi.fn<() => object | null>(),
  checkVisibility: vi.fn<() => boolean>(),
  getAnimations: vi.fn<() => { playState: string; transitionProperty?: string; finished?: Promise<void> }[]>(),
  scrollIntoView: vi.fn(),
};
const clear = vi.fn<() => unknown>();
const cleanups: (() => void)[] = [];
const flush = () => vi.advanceTimersByTimeAsync(0);

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function open(source: Parameters<typeof playVideoEmbed>[3] = video) {
  const ready = vi.fn(), failed = vi.fn();
  const report = vi.fn();
  const close = playVideoEmbed(slot as unknown as HTMLElement, "10", "session", source, ready, failed, report);
  cleanups.push(close);
  return { close, ready, failed, report };
}

beforeEach(() => {
  vi.useFakeTimers();
  clear.mockReturnValue(slot);
  slot.closest.mockReturnValue(null);
  slot.checkVisibility.mockReturnValue(true);
  slot.getAnimations.mockReturnValue([]);
  layers.children.length = 0;
  upload = undefined;
  vi.stubGlobal("window", new EventTarget());
  class Surface extends EventTarget { contains(element: unknown) { return element === slot; } }
  vi.stubGlobal("Element", Surface);
  const doc = Object.assign(new Surface(), { body: {}, elementFromPoint: clear, hidden: false, querySelector: () => upload });
  vi.stubGlobal("document", doc);
  initialClip = 1;
  vi.stubGlobal("innerWidth", 800);
  vi.stubGlobal("innerHeight", 450);
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.stubGlobal("requestAnimationFrame", (cb: () => void) => setTimeout(cb, 0));
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { reportResize = callback; }
    observe() {} disconnect() {}
  });
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: (entries: { intersectionRatio: number }[]) => void) {
      reportClip = (intersectionRatio) => callback([{ intersectionRatio }]);
    }
    observe() { if (initialClip !== undefined) reportClip(initialClip); }
    disconnect() {}
  });
  vi.stubGlobal("MutationObserver", class { observe() {} disconnect() {} });
  native.startVideoEmbed.mockResolvedValue("host");
  native.pauseVideoEmbed.mockResolvedValue(undefined);
  native.stopVideoEmbed.mockResolvedValue(undefined);
  native.layoutVideoEmbed.mockResolvedValue(undefined);
  native.nextVideoEmbedEvent.mockReturnValue(new Promise(() => {}));
});
afterEach(() => {
  for (const close of cleanups.splice(0)) close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

test("small PiP slots retain their layout while covered, and cannot reveal stale native pixels on restore", async () => {
  const sample = { ...slot, getBoundingClientRect: () => ({ left: 10, top: 10, right: 290, bottom: 167, width: 280, height: 157 }) };
  let covered = false, pip = true;
  const first = deferred<void>();
  const send = vi.fn<() => Promise<void>>().mockResolvedValue(undefined).mockReturnValueOnce(first.promise);
  const watch = watchNativeSurface(sample as unknown as HTMLElement, send, vi.fn(), () => ({ covered, pip }));
  cleanups.push(watch.stop);
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ pip: true, visible: true, width: 0.35 }));
  covered = true;
  watch.update();
  expect(send).toHaveBeenCalledTimes(1);
  first.resolve();
  await flush();
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ pip: true, visible: false }));
  covered = false;
  layers.children.push(layer(90, 26, 10, 10));
  watch.update();
  expect(send).toHaveBeenCalledTimes(2);
  layers.children.length = 0;
  pip = false;
  watch.update();
  await flush();
  expect(send).toHaveBeenLastCalledWith({ left: 10 / 800, top: 10 / 450, width: 0.35, height: 157 / 450, visible: true });
});

test("changing only app audio survives a busy native layout without revealing a covered frame", async () => {
  let muted = false, covered = false;
  const first = deferred<void>();
  const send = vi.fn<() => Promise<void>>().mockResolvedValue(undefined).mockReturnValueOnce(first.promise);
  const watch = watchNativeSurface(slot as unknown as HTMLElement, send, vi.fn(), () => ({ muted, covered, pip: false }));
  cleanups.push(watch.stop);
  muted = true;
  watch.update();
  first.resolve();
  await flush();
  expect(send).toHaveBeenNthCalledWith(2, expect.objectContaining({ visible: true, muted: true }));
  covered = true;
  watch.update();
  muted = false;
  watch.update();
  await flush();
  expect(send).toHaveBeenLastCalledWith({ left: 0, top: 0, width: 0, height: 0, visible: false });
});

test("a covered or clipped player never contacts the provider", () => {
  clear.mockReturnValue({});
  expect(open().failed).toHaveBeenCalledOnce();
  clear.mockReturnValue(slot);
  vi.stubGlobal("innerWidth", 400);
  expect(open().failed).toHaveBeenCalledOnce();
  expect(native.startVideoEmbed).not.toHaveBeenCalled();
});

test("a small tooltip between hit-test points, a pointer-transparent drop target and a transparent slot block admission", () => {
  const cover = layer(40, 100, 19, 9);
  layers.children.push(cover);
  expect(open().failed).toHaveBeenCalledOnce();
  upload = layers.children.pop();
  expect(open().failed).toHaveBeenCalledOnce();
  upload = undefined;
  slot.checkVisibility.mockReturnValue(false);
  expect(open().failed).toHaveBeenCalledOnce();
  expect(native.startVideoEmbed).not.toHaveBeenCalled();
});

test("a player in its own modal ignores the scrim but hides below a later overlapping layer and returns on resize", async () => {
  layers.children.push(layer(0, 0, 800, 450), layer(0, 0, 800, 450, true), layer(410, 105, 50, 60));
  const view = open();
  await flush();
  layers.children[2] = layer(409, 105, 51, 60);
  reportResize();
  await flush();
  layers.children.pop();
  reportResize();
  await flush();
  expect(native.layoutVideoEmbed.mock.calls.map(([, bounds]) => bounds.visible)).toEqual([true, false, true]);
  view.close();
  reportClip(0);
  reportResize();
  await flush();
  expect(native.layoutVideoEmbed).toHaveBeenCalledTimes(3);
});

test("waits for the first intersection and does not present even a slightly clipped frame", async () => {
  initialClip = undefined;
  open();
  await flush();
  expect(native.layoutVideoEmbed).not.toHaveBeenCalled();
  reportClip(0.999);
  await flush();
  reportClip(1);
  await flush();
  expect(native.layoutVideoEmbed.mock.calls.map(([, bounds]) => bounds.visible)).toEqual([false, true]);
});

test("clipping and ancestor motion block native layout independently, unlike a hover color", async () => {
  const move = deferred<void>();
  slot.getAnimations.mockReturnValue([{ playState: "running", transitionProperty: "background-color" }]);
  open();
  await flush();
  slot.getAnimations.mockReturnValue([{ playState: "running", finished: move.promise }]);
  document.dispatchEvent(new Event("transitionrun"));
  await flush();
  reportClip(0.5);
  slot.getAnimations.mockReturnValue([]);
  move.resolve();
  await flush();
  expect(native.layoutVideoEmbed.mock.calls.map(([, bounds]) => bounds.visible)).toEqual([true, false]);
  reportClip(1);
  await flush();
  expect(native.layoutVideoEmbed).toHaveBeenLastCalledWith("host", expect.objectContaining({ visible: true }));
});

test("an inactive slide cannot open a native window even if the old pixels are still visible", async () => {
  slot.closest.mockReturnValue({ inert: true });
  expect(open().failed).toHaveBeenCalledOnce();
  expect(native.startVideoEmbed).not.toHaveBeenCalled();
  slot.closest.mockReturnValue(null);
  const request = deferred<string>();
  native.startVideoEmbed.mockReturnValue(request.promise);
  open();
  slot.closest.mockReturnValue({ hidden: true });
  request.resolve("late");
  await flush();
  expect(native.layoutVideoEmbed).toHaveBeenCalledWith("late", expect.objectContaining({ visible: false }));
});

test("a closed slide releases a late grant without ever showing it", async () => {
  const request = deferred<string>();
  native.startVideoEmbed.mockReturnValue(request.promise);
  const view = open();
  view.close();
  request.resolve("late");
  await flush();
  expect(native.stopVideoEmbed).toHaveBeenCalledWith("late");
  expect(native.layoutVideoEmbed).not.toHaveBeenCalled();
  expect(view.failed).not.toHaveBeenCalled();
});

test("visibility changes during a pending layout cannot put the old player over a modal", async () => {
  const first = deferred<void>();
  native.layoutVideoEmbed.mockReturnValueOnce(first.promise);
  const view = open();
  await flush();
  expect(native.layoutVideoEmbed).toHaveBeenCalledWith("host", expect.objectContaining({ visible: true, width: .5, height: .5 }));
  clear.mockReturnValue({});
  document.dispatchEvent(new Event("scroll"));
  first.resolve();
  await flush();
  expect(native.layoutVideoEmbed).toHaveBeenLastCalledWith("host", expect.objectContaining({ visible: false }));
  view.close();
  clear.mockReturnValue(slot);
  document.dispatchEvent(new Event("scroll"));
  await flush();
  expect(native.layoutVideoEmbed).toHaveBeenCalledTimes(2);
});

test.each([video, { provider: "tiktok", surface: "chat", videoId: "6718335390845095173", start: 0, end: 0 } as const])("only actual $provider playback interrupts audio, and stale events cannot take it back", async (source) => {
  const audio = { pause: vi.fn() };
  playback(audio, true);
  const first = deferred<"playing">(), stale = deferred<"playing">();
  native.nextVideoEmbedEvent.mockResolvedValueOnce("ready").mockReturnValueOnce(first.promise).mockReturnValueOnce(stale.promise);
  const view = open(source);
  await flush();
  expect(view.ready).toHaveBeenCalledOnce();
  expect(audio.pause).not.toHaveBeenCalled();
  expect(view.report).not.toHaveBeenCalled();
  first.resolve("playing");
  await flush();
  expect(view.report).toHaveBeenLastCalledWith(expect.anything(), true);
  expect(audio.pause).toHaveBeenCalledOnce();
  playback(audio, true);
  expect(native.pauseVideoEmbed).toHaveBeenCalledWith("host");
  view.close();
  stale.resolve("playing");
  await flush();
  expect(view.report).toHaveBeenLastCalledWith(expect.anything(), false);
  expect(audio.pause).toHaveBeenCalledOnce();
  playback(audio, false);
});
