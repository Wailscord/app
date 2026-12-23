import { describe, expect, it } from "vitest";
import { changeFolderOrder, type RailMove } from "@/stores/actions/guildFolderOrder";
import { flattenRail, guildAcronym, orderRail } from "./ordering";

const folder = (id: string | null, guildIds: string[]) => ({ id, guildIds, name: null, color: null });

describe("guild rail order", () => {
  it("keeps folders together, removes stale membership, and appends unlisted guilds in saved order", () => {
    expect(orderRail(["a", "b", "c", "d"], [folder("f", ["b", "gone", "a"]), folder(null, ["c"])], ["d", "c"]))
      .toEqual([
        { type: "folder", id: "f", guildIds: ["b", "a"], name: null, color: null },
        { type: "guild", id: "c" },
        { type: "guild", id: "d" },
      ]);
  });

  it("never renders a guild twice when settings still contain old folder membership", () => {
    const nodes = orderRail(["a", "b", "c"], [folder("old", ["a", "a"]), folder("new", ["a", "b"]), folder("empty", ["gone"])], ["b", "c", "c"]);
    expect(flattenRail(nodes, new Set(["old", "new"]))).toEqual([
      "home", "folder:old", "a", "folder:new", "b", "c", "create-join-button", "guild-discover-button",
    ]);
  });

  it("skips collapsed folder children in keyboard navigation", () => {
    const nodes = orderRail(["a", "b", "c"], [folder("f", ["a", "b"])], ["c"]);
    expect(flattenRail(nodes, new Set())).toEqual(["home", "folder:f", "c", "create-join-button", "guild-discover-button"]);
  });

  it("visits Pending Applications before joined servers and skips collapsed entries", () => {
    const nodes = orderRail(["joined"], [], []);
    expect(flattenRail(nodes, new Set(), []).slice(0, 3)).toEqual(["home", "applications", "joined"]);
    expect(flattenRail(nodes, new Set(), ["pending"]).slice(0, 4)).toEqual(["home", "applications", "pending", "joined"]);
  });

  it("uses saved positions before the remaining guilds when there are no folders", () => {
    expect(orderRail(["a", "b", "c"], [], ["b", "missing"]).map((n) => n.id)).toEqual(["b", "a", "c"]);
  });
});

describe("guild rail edits", () => {
  const games = { ...folder("42", ["a", "missing", "b", "c"]), name: "Games", color: 0 };
  const saved = [folder(null, ["d"]), games, folder("13", ["x"]), folder(null, ["e"])];
  function move(source: string, target: string, placement: RailMove["placement"]) {
    return changeFolderOrder([], saved, [], { type: "move", source, target, placement });
  }

  it("moves an entire folder across the rail without dropping its unavailable members or color", () => {
    expect(move("folder:42", "e", "after")).toEqual([saved[0], saved[2], saved[3], games]);
    expect(move("folder:13", "folder:42", "before")).toEqual([saved[0], saved[2], games, saved[3]]);
  });

  it("combines loose servers at the target, preserving unlisted servers and positions", () => {
    const next = changeFolderOrder(["z", "d", "e", "a"], saved, ["gone", "d", "last"],
      { type: "move", source: "e", target: "d", placement: "inside" });
    expect(next).toEqual([
      { ...folder(null, ["d", "e"]), id: expect.stringMatching(/^[1-9]\d*$/) },
      games, saved[2], folder(null, ["gone"]), folder(null, ["last"]), folder(null, ["z"]),
    ]);
  });

  it("moves children between folders and removes the last child's empty folder", () => {
    expect(move("b", "folder:13", "inside")).toEqual([
      saved[0], { ...games, guildIds: ["a", "missing", "c"] }, folder("13", ["x", "b"]), saved[3],
    ]);
    expect(move("x", "b", "before")).toEqual([
      saved[0], { ...games, guildIds: ["a", "missing", "x", "b", "c"] }, saved[3],
    ]);
  });

  it("reorders children in both directions and extracts the last member beside its own folder", () => {
    expect(move("c", "a", "before")?.[1].guildIds).toEqual(["c", "a", "missing", "b"]);
    expect(move("a", "b", "after")?.[1].guildIds).toEqual(["missing", "b", "a", "c"]);
    expect(move("x", "folder:13", "after")).toEqual([saved[0], games, folder(null, ["x"]), saved[3]]);
    expect(move("c", "folder:42", "before")).toEqual([
      saved[0], folder(null, ["c"]), { ...games, guildIds: ["a", "missing", "b"] }, saved[2], saved[3],
    ]);
    expect(games.guildIds).toEqual(["a", "missing", "b", "c"]);
  });

  it("ungroups in place without losing missing guilds", () => {
    expect(changeFolderOrder([], saved, [], { type: "ungroup", id: "42" })).toEqual([
      saved[0], folder(null, ["a"]), folder(null, ["missing"]), folder(null, ["b"]), folder(null, ["c"]), saved[2], saved[3],
    ]);
  });

  it("rejects nested folders, stale targets, self drops and unchanged positions", () => {
    expect(move("folder:42", "folder:13", "inside")).toBeNull();
    expect(move("folder:42", "x", "before")).toBeNull();
    expect(move("d", "b", "inside")).toBeNull();
    expect(move("d", "d", "inside")).toBeNull();
    expect(move("unknown", "e", "after")).toBeNull();
    expect(move("d", "unknown", "before")).toBeNull();
    expect(move("d", "folder:42", "before")).toBeNull();
    expect(move("folder:13", "folder:42", "after")).toBeNull();
    expect(move("b", "c", "before")).toBeNull();
    expect(move("c", "folder:42", "inside")).toBeNull();
    expect(move("a", "folder:42", "inside")).toBeNull();
    expect(changeFolderOrder([], saved, [], { type: "edit", id: "42", name: " Games ", color: 0 })).toBeNull();
  });
});

describe("guild acronym", () => {
  it("keeps punctuation and removes possessive markers like the client", () => {
    expect(guildAcronym("Wren's Garden Club")).toBe("WGC");
    expect(guildAcronym("A-B C")).toBe("A-BC");
  });
});
