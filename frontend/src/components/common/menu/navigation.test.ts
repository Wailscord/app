import { describe, expect, it } from "vitest";
import { keyToNavAction, menuNavReducer, type NavState } from "./navigation";

const items = [{ key: "copy" }, { key: "mute", children: [{ key: "15m" }, { key: "1h" }] }, { key: "leave" }];
const start: NavState = { items, focusPath: [], hovering: false };

describe("menuNavReducer", () => {
  it("focuses the first item on down and the last on up when nothing is focused", () => {
    expect(menuNavReducer(start, { type: "NAVIGATE_DOWN" }).focusPath).toEqual(["copy"]);
    expect(menuNavReducer(start, { type: "NAVIGATE_UP" }).focusPath).toEqual(["leave"]);
  });

  it("selects Inspect on the first up arrow in a two-action emoji menu", () => {
    const emoji = { ...start, items: [{ key: "favorite" }, { key: "inspect" }] };
    expect(menuNavReducer(emoji, { type: "NAVIGATE_UP" }).focusPath).toEqual(["inspect"]);
  });

  it("clears hover on pointer exit without losing an arrow-key selection", () => {
    const hover = menuNavReducer(start, { type: "HOVER", path: ["copy"] });
    expect(menuNavReducer(hover, { type: "LEAVE" }).focusPath).toEqual([]);
    const keyboard = menuNavReducer(hover, { type: "NAVIGATE_DOWN" });
    expect(menuNavReducer(keyboard, { type: "LEAVE" }).focusPath).toEqual(["mute"]);
  });

  it("wraps around the siblings", () => {
    const last = { ...start, focusPath: ["leave"] };
    expect(menuNavReducer(last, { type: "NAVIGATE_DOWN" }).focusPath).toEqual(["copy"]);
    const first = { ...start, focusPath: ["copy"] };
    expect(menuNavReducer(first, { type: "NAVIGATE_UP" }).focusPath).toEqual(["leave"]);
  });

  it("enters and leaves submenus", () => {
    const onMute = { ...start, focusPath: ["mute"] };
    const inside = menuNavReducer(onMute, { type: "NAVIGATE_IN" });
    expect(inside.focusPath).toEqual(["mute", "15m"]);
    expect(menuNavReducer(inside, { type: "NAVIGATE_DOWN" }).focusPath).toEqual(["mute", "1h"]);
    expect(menuNavReducer(inside, { type: "NAVIGATE_OUT" }).focusPath).toEqual(["mute"]);
    expect(menuNavReducer({ ...start, focusPath: ["copy"] }, { type: "NAVIGATE_IN" }).focusPath).toEqual(["copy"]);
    expect(menuNavReducer(onMute, { type: "NAVIGATE_OUT" }).focusPath).toEqual(["mute"]);
  });

  it("drops focus on items that disappear", () => {
    const state = { ...start, focusPath: ["mute", "1h"] };
    const next = menuNavReducer(state, { type: "UPDATE_ITEMS", items: [{ key: "mute", children: [{ key: "15m" }] }] });
    expect(next.focusPath).toEqual(["mute"]);
  });

  it("maps arrow keys and mirrors left and right in RTL", () => {
    expect(keyToNavAction("ArrowRight")).toEqual({ type: "NAVIGATE_IN" });
    expect(keyToNavAction("ArrowRight", true)).toEqual({ type: "NAVIGATE_OUT" });
    expect(keyToNavAction("a")).toBeNull();
  });
});
