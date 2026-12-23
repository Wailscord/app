import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setGameMode, useGameMode, watchAttention, watchGames } from "./gameMode";
import { gifAutoPlay, overrideMotionSettings } from "./userSettings";

const app = vi.hoisted(() => ({ current: "", registeredGames: vi.fn() }));
vi.mock("@/platform/native", async (load) => ({ ...await load<object>(), AppService: { registeredGames: app.registeredGames } }));

let page: EventTarget, stop: (() => void)[];
beforeEach(() => {
  vi.useFakeTimers();
  page = Object.assign(new EventTarget(), { matches: () => false });
  stop = [];
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", { hasFocus: () => false, documentElement: page });
  useGameMode.setState({ enabled: undefined, hasDetectedGame: undefined, running: false });
  app.registeredGames.mockReset().mockImplementation(async () => ({ games: [], current: app.current }));
});
afterEach(() => {
  for (const end of stop) end();
  overrideMotionSettings(false);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("animations pause during a game and return as soon as the pointer does", async () => {
  stop.push(watchAttention());
  expect(gifAutoPlay()).toBe(false);
  page.dispatchEvent(new Event("mouseenter"));
  expect(gifAutoPlay()).toBe(true);
  page.dispatchEvent(new Event("mouseleave"));
  await vi.advanceTimersByTimeAsync(1_999);
  expect(gifAutoPlay()).toBe(true);
  await vi.advanceTimersByTimeAsync(1);
  expect(gifAutoPlay()).toBe(false);
});

test("the end of a game keeps the pause that Reduced Motion asked for", () => {
  const end = watchAttention();
  overrideMotionSettings(true);
  end();
  expect(gifAutoPlay()).toBe(false);
  overrideMotionSettings(false);
  expect(gifAutoPlay()).toBe(true);
});

test("a game is noticed within five seconds and stays remembered for the setting", async () => {
  app.current = "";
  stop.push(watchGames("1"));
  await vi.advanceTimersByTimeAsync(0);
  expect(useGameMode.getState()).toMatchObject({ running: false, hasDetectedGame: undefined });
  app.current = "game";
  await vi.advanceTimersByTimeAsync(5_000);
  expect(useGameMode.getState()).toMatchObject({ running: true, hasDetectedGame: true });
  app.current = "";
  await vi.advanceTimersByTimeAsync(5_000);
  setGameMode(false);
  expect(useGameMode.getState()).toMatchObject({ running: false, hasDetectedGame: true, enabled: false });
});
