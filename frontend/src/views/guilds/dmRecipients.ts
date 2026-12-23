import type { Channel } from "@/discord/types";
import { getCurrentUserId } from "@/stores/user";

export function dmRecipientIds(channel?: Channel): Set<string> {
  const ids = new Set(channel?.recipient_ids);
  for (const user of channel?.recipients ?? []) ids.add(user.id);
  const me = getCurrentUserId();
  if (me != null) ids.delete(me);
  return ids;
}
