import type { Activity } from "./types";
import { snowflake } from "@/utils/snowflake";

export function watchHost(activity: Activity): activity is Activity & { application_id: string; session_id?: string | null } {
  const { application_id: applicationId, session_id: session, party, flags = 0 } = activity;
  if (activity.type !== 3 || (flags & (16 | 256)) !== 16 || activity.platform === "embedded" || !snowflake(applicationId) ||
    typeof activity.name !== "string" || !activity.name.trim() || session != null && (typeof session !== "string" || !/^[\w-]{1,128}$/.test(session)) ||
    party?.id != null && (typeof party.id !== "string" || party.id.startsWith("spotify:"))) return false;
  return true;
}
