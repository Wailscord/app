import { ChannelType, type Channel } from "@/discord/types";
import { sendCheckpointMessage } from "@/stores/actions/messages";
import { getChannel } from "@/stores/channel";
import { isBlockedOrIgnored, isFriend } from "@/stores/relationship";
import { createNonce } from "@/utils/snowflake";
import { planCardShare } from "@/views/chat/message/cardDelivery";
import { openForwardDM } from "@/views/chat/message/forwardBatch";
import { canForwardTo, type Destination } from "@/views/chat/message/forwarding";
import type { CheckpointSession } from "./access";

export type Format = 0 | 1 | 2;

export function planCheckpointShare(session: CheckpointSession, format: Format, rows: Destination[], comment: string, cancelled: () => boolean) {
  return planCardShare(rows, comment, () => !cancelled() && session.current(), (channel, content, nonce, current) => {
    const recipients = channel.recipient_ids ?? channel.recipients?.map(user => user.id);
    const audience = { type: channel.type, guildId: channel.guild_id, recipientIds: recipients?.slice() };
    return sendCheckpointMessage(channel.id, content, nonce, session.sessionId, audience, format, current);
  });
}

export const eligibleSidekick = (id: string) => isFriend(id) && !isBlockedOrIgnored(id);

function sameFriend(channel: Channel | undefined, user: string) {
  return channel?.type === ChannelType.DM && (channel.recipient_ids ?? channel.recipients)?.length === 1 &&
    (channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id) === user && eligibleSidekick(user) && canForwardTo(channel);
}

export async function sidekickDM(user: string, active: () => boolean) {
  if (!active() || !eligibleSidekick(user)) return;
  const id = await openForwardDM(user);
  if (!id || !active()) return;
  const channel = getChannel(id);
  if (sameFriend(channel, user)) return channel;
}

export async function sendNote(session: CheckpointSession, user: string, note: string, active: () => boolean) {
  const text = note.trim();
  if (!text || text.length > 250 || !session.current()) return false;
  const dm = await sidekickDM(user, active);
  if (!dm) return false;
  const current = () => session.current() && active() && sameFriend(getChannel(dm.id), user);
  if (!current()) return false;
  return !!await sendCheckpointMessage(dm.id, text, createNonce(), session.sessionId, { type: ChannelType.DM, recipientIds: [user] }, undefined, current);
}
