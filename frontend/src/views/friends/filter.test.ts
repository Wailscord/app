import { describe, expect, it } from "vitest";
import { RelationshipType, type Relationship, type User } from "@/discord/types";
import { filterFriends, type FriendRow } from "./filter";

function row(id: string, name: string, type: Relationship["type"] = RelationshipType.FRIEND, status = "online", extra: Partial<Relationship> = {}): FriendRow {
  const user: User = { id, username: name, global_name: null, discriminator: "0", avatar: null };
  return { user, relationship: { id, type, user, nickname: null, ...extra }, status, activities: [] };
}
const ids = (rows: FriendRow[]) => rows.map((r) => r.user.id);

describe("FriendsStore filtering and ordering", () => {
  it("online excludes offline and invisible friends and every non-friend", () => {
    const rows = [row("a", "A"), row("b", "B", 1, "idle"), row("c", "C", 1, "dnd"), row("d", "D", 1, "offline"), row("e", "E", 1, "invisible"), row("f", "F", 2), row("g", "G", 3)];
    expect(ids(filterFriends(rows, "online", ""))).toEqual(["a", "b", "c"]);
    expect(ids(filterFriends(rows, "all", ""))).toEqual(["a", "b", "c", "d", "e"]);
  });
  it("uses friend nickname then global name then username for sorting, but searches all three", () => {
    const rows = [row("u", "abacus", 1, "online", { nickname: "Zulu" }), row("v", "zebra"), row("w", "later")];
    rows[2].user.global_name = "Alpha";
    expect(ids(filterFriends(rows, "all", ""))).toEqual(["w", "v", "u"]);
    expect(ids(filterFriends(rows, "all", "ABAC"))).toEqual(["u"]);
    expect(ids(filterFriends(rows, "all", "zulu"))).toEqual(["u"]);
    expect(ids(filterFriends(rows, "all", "alp"))).toEqual(["w"]);
  });
  it("keeps incoming requests newest first, then outgoing alphabetically", () => {
    const rows = [row("a", "Alpha", 3, "online", { since: "2026-01-01" }), row("b", "Beta", 3, "online", { since: "2026-12-01" }), row("c", "Charlie", 4, "online", { since: "2026-12-03" }), row("d", "Adam", 4, "online", { since: "2026-01-01" }), row("spam", "Spam", 3, "online", { is_spam_request: true })];
    expect(ids(filterFriends(rows, "pending", ""))).toEqual(["b", "a", "d", "c"]);
  });
  it("separates ignored and spam incoming requests without duplicating overlaps or hiding outgoing requests", () => {
    const ignored = row("i", "Ignored", 3, "offline", { since: "2026-01-01" });
    const both = row("b", "Both", 3, "online", { since: "2026-01-02", is_spam_request: true });
    ignored.relationship.user_ignored = both.relationship.user_ignored = true;
    const rows = [row("ordinary", "New", 3), row("s", "Spam", 3, "offline", { since: "2026-01-03", is_spam_request: true }),
      ignored, both, row("out", "Outgoing", 4, "offline", { is_spam_request: true })];
    expect(ids(filterFriends(rows, "other", ""))).toEqual(["b", "i", "s"]);
    expect(ids(filterFriends(rows, "pending", ""))).toEqual(["ordinary", "out"]);
    expect(filterFriends(rows, "pending", "Spam")).toEqual([]);
  });
  it("treats a query as plain text and never lists blocked people", () => {
    const rows = [row("a", "a.*b", 2, "offline"), row("b", "other", 1), row("c", "a.*c", 1)];
    expect(ids(filterFriends(rows, "all", "a.*"))).toEqual(["c"]);
  });
  it("uses codepoint order rather than locale or online-first sorting", () => {
    const rows = [row("a", "éclair"), row("b", "zebra", 1, "offline"), row("c", "Alpha")];
    expect(ids(filterFriends(rows, "all", ""))).toEqual(["c", "b", "a"]);
  });
});
