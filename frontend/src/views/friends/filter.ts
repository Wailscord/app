import type { Activity, User } from "@/discord/types";
import { isOtherRequest, type StoredRelationship } from "@/stores/relationship";
import { RelationshipType } from "@/discord/types";

export type FriendsTab = "online" | "all" | "pending" | "suggestions" | "add";

export interface FriendRow {
  user: User;
  relationship: StoredRelationship;
  status: string;
  activities: readonly Activity[];
}

const key = (row: FriendRow) => row.relationship.nickname?.toLowerCase() ?? row.user.global_name?.toLowerCase() ?? row.user.username.toLowerCase();

export function compareFriends(a: FriendRow, b: FriendRow): number {
  const ak = `${a.relationship.type},${key(a)}`;
  const bk = `${b.relationship.type},${key(b)}`;
  return ak > bk ? 1 : ak < bk ? -1 : 0;
}

export function filterFriends(rows: readonly FriendRow[], tab: FriendsTab | "other", query: string): FriendRow[] {
  const q = query.toLowerCase();
  const filtered = rows.filter((row) => {
    const r = row.relationship;
    if (q !== "" && ![row.user.username, row.user.global_name, r.nickname].some((n) => n?.toLowerCase().includes(q))) return false;
    switch (tab) {
      case "online": return r.type === RelationshipType.FRIEND && row.status !== "offline" && row.status !== "invisible";
      case "all": return r.type === RelationshipType.FRIEND;
      case "pending": return (r.type === RelationshipType.INCOMING_REQUEST && !isOtherRequest(r)) || r.type === RelationshipType.OUTGOING_REQUEST;
      case "other": return isOtherRequest(r);
      default: return false;
    }
  }).sort(compareFriends);
  if (tab === "other") filtered.sort((a, b) => Number(!!b.relationship.user_ignored) - Number(!!a.relationship.user_ignored) ||
    (b.relationship.since ?? "").localeCompare(a.relationship.since ?? ""));
  if (tab === "pending") filtered.sort((a, b) => a.relationship.type !== b.relationship.type ? a.relationship.type - b.relationship.type : a.relationship.type !== RelationshipType.INCOMING_REQUEST ? 0 : (b.relationship.since ?? "").localeCompare(a.relationship.since ?? ""));
  return filtered;
}
