import { useMemo } from "react";
import { getActivities, getStatus, getUser, usePresenceStore, useRelationships, useUserStore } from "@/stores";

export function useFriendRows() {
  const relationships = useRelationships();
  const pv = usePresenceStore((s) => s.v);
  const uv = useUserStore((s) => s.v);
  const rows = useMemo(() => relationships.flatMap((relationship) => {
    const user = getUser(relationship.id) ?? relationship.user;
    return user == null ? [] : [{ user, relationship, status: getStatus(user.id), activities: getActivities(user.id) }];
  }), [relationships, pv, uv]);
  return { rows, relationships };
}
