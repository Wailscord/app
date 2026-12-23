import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ownsSwipe, startsAtEdge, swipeAxis, swipeCompletes, swipeVelocity } from "./swipe";

interface FakeElement { style?: { overflowX?: string; touchAction?: string }; scrollWidth?: number; matches?: boolean; parent?: Element }

function element({ style, scrollWidth = 100, matches = false, parent }: FakeElement): Element {
  return { style, scrollWidth, clientWidth: 100, matches: () => matches, parentElement: parent ?? null } as unknown as Element;
}

beforeEach(() => vi.stubGlobal("getComputedStyle", (target: { style?: object }) => ({ overflowX: "visible", touchAction: "auto", ...target.style })));
afterEach(() => vi.unstubAllGlobals());

it("waits for the finger to leave the slop, then lets vertical and diagonal movement scroll", () => {
  expect(swipeAxis(6, 6)).toBeUndefined();
  expect(swipeAxis(-14, 3)).toBe("x");
  expect(swipeAxis(3, 14)).toBe("y");
  expect(swipeAxis(12, 11)).toBe("y");
});

it("leaves both screen edges to the system", () => {
  expect(startsAtEdge(10, 390)).toBe(true);
  expect(startsAtEdge(385, 390)).toBe(true);
  expect(startsAtEdge(60, 390)).toBe(false);
});

it("completes by distance, and a flick decides in either direction", () => {
  expect(swipeCompletes(0.5, 0)).toBe(true);
  expect(swipeCompletes(0.3, 0)).toBe(false);
  expect(swipeCompletes(0.1, 0.8)).toBe(true);
  expect(swipeCompletes(0.9, -0.8)).toBe(false);
});

it("measures only the last movement, so a finger that rests has no velocity", () => {
  const flick = [{ x: 0, time: 0 }, { x: 10, time: 400 }, { x: 60, time: 450 }];
  expect(swipeVelocity(flick, 460)).toBe(1);
  expect(swipeVelocity(flick, 900)).toBe(0);
});

it("leaves sliders, own touch handling and horizontal scrollers inside the panes alone", () => {
  const root = element({ style: { overflowX: "auto" }, scrollWidth: 500 });
  const inside = (options: FakeElement) => ownsSwipe(element({ parent: element({ ...options, parent: root }) }), root);
  expect(inside({})).toBe(false);
  expect(inside({ matches: true })).toBe(true);
  expect(inside({ style: { touchAction: "none" } })).toBe(true);
  expect(inside({ style: { overflowX: "auto" }, scrollWidth: 300 })).toBe(true);
  expect(inside({ style: { overflowX: "auto" } })).toBe(false);
  expect(inside({ style: { overflowX: "hidden" }, scrollWidth: 300 })).toBe(false);
});
