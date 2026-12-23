import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  Object.assign(globalThis, { location: new URL("http://localhost/") });
});

import { applyOps, setGroups, type MemberListRow } from "@/stores/memberList";
import { memberListRanges } from "@/stores/actions/members";
import { buildLayout, memberAt, visibleItems } from "./layout";

function list(groups: { id: string; count: number }[]) {
  const rows: (MemberListRow | undefined)[] = [];
  const g = setGroups(rows, groups);
  return { rows, groups: g };
}

describe("member list layout", () => {
  it("offsets sections by header plus rows and pads the bottom", () => {
    const { groups } = list([
      { id: "123", count: 2 },
      { id: "online", count: 3 },
      { id: "offline", count: 1 },
    ]);
    const layout = buildLayout(groups);
    expect(layout.sections.map((s) => s.top)).toEqual([0, 42 + 84, 42 + 84 + 42 + 126]);
    expect(layout.sections.map((s) => s.listIndex)).toEqual([0, 3, 7]);
    expect(layout.height).toBe(4 * 42 + 6 * 42 - 42 + 10);
  });

  it("returns only the window's headers and rows with their list indices", () => {
    const { groups } = list([
      { id: "online", count: 100 },
      { id: "offline", count: 100 },
    ]);
    const layout = buildLayout(groups);
    const items = visibleItems(layout, 42 * 50, 42 * 3);
    expect(items).toEqual([
      { kind: "row", section: 0, row: 49, listIndex: 50, top: 42 * 50 },
      { kind: "row", section: 0, row: 50, listIndex: 51, top: 42 * 51 },
      { kind: "row", section: 0, row: 51, listIndex: 52, top: 42 * 52 },
    ]);
    const across = visibleItems(layout, 42 * 100, 42 * 2);
    expect(across.map((i) => i.kind)).toEqual(["row", "section"]);
    expect(across[1]).toEqual({ kind: "section", section: 1, top: 42 * 101 });
  });

  it("leaves unsynced ranges as placeholders until SYNC fills them", () => {
    const { rows, groups } = list([{ id: "online", count: 300 }]);
    const layout = buildLayout(groups);
    const far = visibleItems(layout, 42 * 200, 42 * 2).filter((i) => i.kind === "row");
    expect(far.every((i) => i.kind === "row" && memberAt(rows, i.listIndex) == null)).toBe(true);
    applyOps(rows, [
      { op: "SYNC", range: [200, 202], items: [{ member: { user_id: "a", roles: [], joined_at: null } }, {}, {}] },
    ]);
    expect(memberAt(rows, 200)).toBe("a");
    expect(memberAt(rows, 201)).toBeUndefined();
  });

  it("subscribes to the ranges around the visible window like the client", () => {
    expect(memberListRanges(0, 800, 42)).toEqual([[0, 99]]);
    expect(memberListRanges(42 * 250, 800, 42)).toEqual([
      [0, 99],
      [200, 299],
    ]);
    expect(memberListRanges(42 * 290, 800, 42)).toEqual([
      [0, 99],
      [200, 299],
      [300, 399],
    ]);
  });
});
