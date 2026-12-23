import type { EmbeddedActivityInstance } from "@/discord/embeddedActivities";
import type { Activity, Message } from "@/discord/types";
import { snowflake, timestampFromId } from "@/utils/snowflake";

export function inviteDeadline(message: Message, activity: Activity | undefined): number {
  if (!activity || !snowflake(message.id) || activity.application_id !== message.application?.id ||
    message.activity?.party_id != null && message.activity.party_id !== activity.party?.id) return 0;
  return timestampFromId(message.id) + 2 * 60 * 60 * 1000 + 1;
}

export function supersededUntil(message: Message, activity: Activity | undefined, messages: readonly Message[] | undefined): number {
  if (!activity || !messages) return 0;
  const index = messages.findIndex((row) => row.id === message.id);
  if (index < 0) return 0;
  for (let i = Math.min(index + 25, messages.length - 1); i > index; i--) {
    const row = messages[i];
    if (row.channel_id !== message.channel_id || row.activity?.type !== 1 || row.application?.id !== message.application?.id) continue;
    const deadline = inviteDeadline(row, activity);
    if (deadline) return deadline;
  }
  return 0;
}

export function partySize(activity: Activity) {
  const size = activity.party?.size;
  if (!size || !Number.isSafeInteger(size[0]) || !Number.isSafeInteger(size[1]) || size[0] < 0 || size[1] < 0) return;
  return size;
}

export function invitedRoom(message: Message, activity: Activity, instance: EmbeddedActivityInstance | undefined) {
  const session = activity.session_id;
  return !!instance && instance.application_id === activity.application_id && !!((activity.flags ?? 0) & 256) &&
    typeof session === "string" && !!session && instance.participants.some((p) => p.user_id === message.author.id && p.session_id === session);
}
