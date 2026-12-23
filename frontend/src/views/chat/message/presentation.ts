import type { Channel, Member, Message } from "@/discord/types";
import type { TagType } from "@/components/common";
import type { CallState } from "@/stores/normalize";
import { compactTimestamp, messageTimestamp, relativeText } from "@/utils/dates";

export function isCommunityUpdate(message: Message) {
  return message.author.id === "669627189624307712" || (message.type === 0 && ((message.flags ?? 0) & 2) !== 0 && message.message_reference?.type !== 1 &&
    message.message_reference?.guild_id === "667560445975986187");
}

export function messageTag(message: Message, channel: Channel, forumPost = false): { type: TagType; verified: boolean } | null {
  const verified = ((message.author.public_flags ?? 0) & (1 << 16)) !== 0;
  if (message.author.system) return { type: "OFFICIAL", verified: true };
  if (message.type === 0 && ((message.flags ?? 0) & 2) !== 0 && message.message_reference != null && message.message_reference.type !== 1) {
    const official = isCommunityUpdate(message);
    return { type: official ? "OFFICIAL" : "SERVER", verified: official };
  }
  if (message.author.bot) return { type: "APP", verified };
  if (forumPost && channel.owner_id === message.author.id) return { type: "OP", verified: false };
  return null;
}

export function timestampPresentation(timestamp: string, compact: boolean, alternate = false, now = Date.now()) {
  const text = compact || alternate ? compactTimestamp(timestamp) : messageTimestamp(timestamp, now);
  const widthClass = !compact ? "" : /(AM|PM)$/.test(text) ? "latin24CompactTimeStamp" : text.length <= 5 ? "latin12CompactTimeStamp" : "asianCompactTimeStamp";
  return { text, widthClass };
}

export function callHistory(message: Message, call: CallState | undefined, me: string | undefined, joinedChannelId?: string | null) {
  const ended = message.call?.ended_timestamp;
  const live = ended == null && call?.channel_id === message.channel_id && call.message_id === message.id && !call.unavailable;
  const missed = !live && me != null && message.call != null && !message.call.participants.includes(me);
  const joinable = live && me != null && joinedChannelId !== message.channel_id;
  const elapsed = ended == null ? NaN : Date.parse(ended) - Date.parse(message.timestamp);
  const duration = elapsed >= 0 ? relativeText(elapsed / 1000) : null;
  return { missed, joinable, duration };
}

export function highlightsMention(message: Message, currentUserId: string | null | undefined, member?: Pick<Member, "roles">): boolean {
  if (currentUserId == null) return false;
  if (message.mentions.some((user) => user.id === currentUserId) || message.mention_everyone) return true;
  return member != null && message.mention_roles.some((roleId) => member.roles.includes(roleId));
}
