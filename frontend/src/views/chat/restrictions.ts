import { ChannelType, type Channel, type Message } from "@/discord/types";
import { t } from "@/i18n";
import { getUserExperimentBucket } from "@/stores/experiments";
import { murmurhash3 } from "@/utils/murmurhash";
import { isBlocked, isIgnored } from "@/stores/relationship";
import { hasFlag, MessageFlags, MessageType } from "./constants";

export type Restriction = "blocked" | "ignored" | "suspended";

export function messageRestriction(message: Message): Restriction | null {
  if (hasFlag(message.flags, MessageFlags.HIDDEN_SUSPENDED_USER) ||
    message.message_snapshots?.some((snapshot) => hasFlag(snapshot.message.flags, MessageFlags.HIDDEN_SUSPENDED_USER))) return "suspended";
  if (message.type === MessageType.AUTO_MODERATION_ACTION) return null;

  const author = message.author.id;
  const invoker = message.interaction_metadata?.user?.id ?? message.interaction?.user.id;
  const board = message.guild_space_data?.leaderboard;
  if (isBlocked(author) || (invoker && isBlocked(invoker)) || (board?.user_id && isBlocked(board.user_id)) ||
    (board?.secondary_user_id && isBlocked(board.secondary_user_id))) return "blocked";
  if (isIgnored(author) || (invoker && isIgnored(invoker)) || (board?.user_id && isIgnored(board.user_id)) ||
    (board?.secondary_user_id && isIgnored(board.secondary_user_id))) return "ignored";
  return null;
}

export type CollapseReason = Restriction | "spam" | "unlinked";

const spamRedaction = murmurhash3("2021-12_inferno_spam_redaction");
const SPAMMER = 1 << 20, PROVISIONAL = 1 << 23, SOCIAL_LAYER = "1384671873593512078";
const unlinkedNotice = /^Sent a message to .+ but has not yet linked their Discord account\.$/;

export function collapseReason(message: Message, channel: Channel | undefined): CollapseReason | null {
  if (!channel || message.type === MessageType.AUTO_MODERATION_ACTION) return null;
  const flags = message.author.public_flags ?? message.author.flags ?? 0;
  if (channel.linked_lobby && message.type === MessageType.DEFAULT && message.application_id === SOCIAL_LAYER && !message.additional_name &&
    flags & PROVISIONAL && !message.attachments.length && !message.embeds.length && unlinkedNotice.test(message.content)) return "unlinked";
  return channel.type !== ChannelType.DM && flags & SPAMMER && getUserExperimentBucket(spamRedaction) === 1 ? "spam" : null;
}

export function restrictionText(reason: Restriction | "spam", count: number) {
  return t(reason === "spam" ? "xfkfTK" : reason === "blocked" ? "+FcYM/" : reason === "ignored" ? "VFWjc+" : "rHRovo", { count });
}
