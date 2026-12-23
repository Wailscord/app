import { describe, expect, it } from "vitest";
import { computePosition, VIEWPORT_PADDING } from "./position";

const viewport = { width: 1000, height: 800 };
const layer = { width: 200, height: 100 };

describe("computePosition", () => {
  it("centers above the target with spacing", () => {
    const r = computePosition({ target: { left: 400, top: 400, width: 40, height: 40 }, layer, viewport, position: "top", spacing: 8 });
    expect(r).toEqual({ position: "top", left: 320, top: 292, nudge: 0 });
  });

  it("flips to the bottom when the top overflows and the bottom has more room", () => {
    const r = computePosition({ target: { left: 400, top: 20, width: 40, height: 40 }, layer, viewport, position: "top", spacing: 8, autoInvert: true });
    expect(r.position).toBe("bottom");
    expect(r.top).toBe(68);
  });

  it("keeps the preferred side without autoInvert and clamps it into the viewport", () => {
    const r = computePosition({ target: { left: 400, top: 20, width: 40, height: 40 }, layer, viewport, position: "top", spacing: 8 });
    expect(r.position).toBe("top");
    expect(r.top).toBe(0);
  });

  it("nudges the cross axis away from the edge and reports the shift for the pointer", () => {
    const r = computePosition({ target: { left: 0, top: 400, width: 20, height: 20 }, layer, viewport, position: "top", nudgeIntoViewport: true });
    expect(r.left).toBe(VIEWPORT_PADDING);
    expect(r.nudge).toBe(-90 - VIEWPORT_PADDING);
  });

  it("opens a context menu to the left of the cursor near the right edge", () => {
    const r = computePosition({ target: { left: 950, top: 100, width: 0, height: 0 }, layer, viewport, position: "right", align: "start", autoInvert: true, nudgeIntoViewport: true });
    expect(r.position).toBe("left");
    expect(r.left).toBe(750);
    expect(r.top).toBe(100);
  });

  it("pushes a menu opened near the bottom up so it stays inside", () => {
    const r = computePosition({ target: { left: 100, top: 780, width: 0, height: 0 }, layer, viewport, position: "right", align: "start", autoInvert: true, nudgeIntoViewport: true });
    expect(r.top).toBe(viewport.height - layer.height - VIEWPORT_PADDING);
  });
});
