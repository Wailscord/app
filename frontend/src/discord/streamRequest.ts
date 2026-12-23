import type { Activity } from "./types";
import { snowflake, timestampFromId } from "@/utils/snowflake";

export function streamGame(a: Activity): a is Activity & { application_id: string } {
  return a.type === 0 && snowflake(a.application_id) && a.application_id !== "438122941302046720" &&
    !((a.flags ?? 0) & 256) && a.platform !== "ps4" && a.platform !== "ps5" && a.platform !== "xbox";
}

export function streamDeadline(id: string) {
  return snowflake(id) ? timestampFromId(id) + 600_000 : 0;
}
