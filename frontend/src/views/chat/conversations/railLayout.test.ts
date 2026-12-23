import { assert, expect, test } from "vitest";
import { railKeyTarget, railLayout } from "./railLayout";

const rows = Array.from({ length: 20 }, (_, index) => ({ id: `row${index}`, startId: String(90 + index * 2) }));

function reachable(layout: { items: { index: number; hidden: boolean; edge: boolean }[] }) {
  return layout.items.filter((item) => !item.hidden && !item.edge).map((item) => item.index);
}

test("the viewport anchors on the last start at or before the top message, without rounding snowflakes", () => {
  expect(railLayout(rows, "100").active).toBe(5);
  expect(railLayout(rows, "101").active).toBe(5);
  expect(railLayout(rows, "1").active).toBe(0);
  const close = [{ id: "a", startId: "1500000000000000000" }, { id: "b", startId: "1500000000000000002" }];
  expect(railLayout(close, "1500000000000000001").active).toBe(0);
});

test("the oldest and latest windows keep all five targets clear of faded edges", () => {
  const first = railLayout(rows, "90");
  expect(first).toMatchObject({ fadeTop: false, fadeBottom: true, active: 0 });
  expect(reachable(first)).toEqual([0, 1, 2, 3, 4]);
  const last = railLayout(rows, null);
  expect(last).toMatchObject({ fadeTop: true, fadeBottom: false, active: 19 });
  expect(reachable(last)).toEqual([15, 16, 17, 18, 19]);
  expect(reachable(railLayout(rows.slice(0, 2), null))).toEqual([0, 1]);
  expect(reachable(railLayout([], null))).toEqual([]);
});

test("selection wins over the viewport and leaves room around the current pill until it disappears", () => {
  const selected = railLayout(rows, null, "row9");
  expect(reachable(selected)).toEqual([7, 8, 9, 10, 11]);
  expect(selected.items.filter((item) => !item.hidden).map((item) => item.gap)).toEqual([-8, -8, -8, 0, 8, 8, 8]);
  const removed = railLayout(rows, "97", "missing");
  expect(removed.active).toBe(3);
  expect(removed.items.every((item) => !item.gap)).toBe(true);
});

test("keyboard navigation can cross both masked edges even with a distant selection", () => {
  let layout = railLayout(rows, null, "row10");
  for (const [key, index] of [["Home", 0], ["ArrowUp", 0], ["ArrowDown", 1], ["End", 19], ["ArrowDown", 19], ["ArrowUp", 18]] as const) {
    const next = railKeyTarget(key, layout.active, rows.length);
    assert(next === index);
    layout = railLayout(rows, null, "row10", rows[next].id);
    expect(reachable(layout)).toContain(layout.active);
    expect(layout.active).toBe(index);
  }
  expect(railKeyTarget("Tab", layout.active, rows.length)).toBeUndefined();
});
