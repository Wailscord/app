import { expect, test } from "vitest";
import { applyOps, setGroups, type MemberListRow } from "./memberList";
import { murmurhash3 } from "@/utils/murmurhash";

const member = (id: string) => ({ member: { user: { id, username: id, discriminator: "0", global_name: null, avatar: null }, roles: [], joined_at: null } });

test("SYNC, INSERT, UPDATE, DELETE and INVALIDATE like ChannelMemberStore", () => {
  const rows: (MemberListRow | undefined)[] = [];
  applyOps(rows, [{ op: "SYNC", range: [0, 99], items: [{ group: { id: "online", count: 2 } }, member("a"), member("b")] }]);
  expect(rows.map((r) => (r?.type === "MEMBER" ? r.userId : r?.id))).toEqual(["online", "a", "b"]);
  applyOps(rows, [{ op: "INSERT", index: 2, item: member("c") }]);
  applyOps(rows, [{ op: "UPDATE", index: 1, item: member("d") }]);
  applyOps(rows, [{ op: "DELETE", index: 3 }]);
  expect(rows.map((r) => (r?.type === "MEMBER" ? r.userId : r?.id))).toEqual(["online", "d", "c"]);
  applyOps(rows, [{ op: "INVALIDATE", range: [1, 99] }]);
  expect(rows[0]).toBeDefined();
  expect(rows[1]).toBeUndefined();
  expect(rows[2]).toBeUndefined();
});

test("groups set the row count to the sum of count + 1", () => {
  const rows: (MemberListRow | undefined)[] = [];
  const groups = setGroups(rows, [{ id: "online", count: 3 }, { id: "offline", count: 5 }]);
  expect(rows.length).toBe(10);
  expect(groups.map((g) => g.index)).toEqual([0, 4]);
});

test("murmurhash3 matches the client's implementation (module 181370)", () => {
  expect(murmurhash3("")).toBe(0);
  expect(murmurhash3("a")).toBe(1009084850);
  expect(murmurhash3("abc")).toBe(3017643002);
  expect(murmurhash3("allow:123,deny:456")).toBe(2371338780);
  expect(murmurhash3("héllo wörld")).toBe(2549609076);
});
