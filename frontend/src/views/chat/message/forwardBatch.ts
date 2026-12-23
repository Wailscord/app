import { ChannelType, type ForwardOnly } from "@/discord/types";
import { getChannel, getCurrentUser, getCurrentUserId, getMessage, isBlockedOrIgnored, isFriend, useDraftStore, useUserStore, type ClientMessage } from "@/stores";
import { messageContent, sendMessage } from "@/stores/actions/messages";
import { openPrivateChannel } from "@/stores/actions/misc";
import { createNonce } from "@/utils/snowflake";
import { messageLengthLimit } from "@/discord/nitroPerk";
import { outgoingContent } from "@/views/composer/content";
import { canForwardTo, currentForward, forwardIssue, forwardMessage, slowmode, type Destination } from "./forwarding";

export const MAX_DESTINATIONS = 5;

interface Delivery {
  destination: Destination;
  channelId?: string;
  nonce: string;
  comment?: { nonce: string; text: string };
}

export function planForwards(message: ClientMessage, destinations: Destination[], text: string, only?: ForwardOnly) {
  const account = getCurrentUserId();
  const { authSession } = useUserStore.getState();
  const { drafts } = useDraftStore.getState();
  const cached = getMessage(message.channel_id, message.id) != null;
  const active = () => !!account && account === getCurrentUserId() && authSession === useUserStore.getState().authSession &&
    drafts === useDraftStore.getState().drafts && (!cached || !!getMessage(message.channel_id, message.id));
  const { content, flags } = messageContent(text.trim());
  const pending: Delivery[] = destinations.map((destination) => ({ destination, channelId: destination.channel?.id, nonce: createNonce() }));
  return { message, only, pending, content, flags, active, single: destinations.length === 1, sending: false };
}

export type ForwardBatch = ReturnType<typeof planForwards>;

export async function openForwardDM(userId: string): Promise<string | undefined> {
  if (!isFriend(userId) || isBlockedOrIgnored(userId)) return;
  let id: string;
  try {
    id = await openPrivateChannel(userId, false);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return;
    throw error;
  }
  const dm = getChannel(id);
  if (!isFriend(userId) || isBlockedOrIgnored(userId) || dm?.type !== ChannelType.DM ||
      (dm.recipient_ids?.[0] ?? dm.recipients?.[0]?.id) !== userId) return;
  return id;
}

async function deliver(batch: ForwardBatch, delivery: Delivery): Promise<boolean> {
  const { active, message, only, flags, content } = batch;
  if (!active()) return false;
  if (!delivery.channelId) {
    const user = delivery.destination.user;
    const source = getChannel(message.channel_id);
    const parts = currentForward(message, only);
    if (!user || !source || !parts || forwardIssue(source, parts)) return false;
    const id = await openForwardDM(user.id);
    if (!id || !active()) return false;
    delivery.channelId = id;
  }
  const id = delivery.channelId;
  if (!delivery.comment) {
    const target = getChannel(id);
    if (!target) return false;
    const text = slowmode(target) ? "" : outgoingContent(content, target.guild_id ?? null, { channelId: id });
    if (text.length > messageLengthLimit(getCurrentUser()?.premium_type)) return false;
    const result = await forwardMessage(message, id, delivery.nonce, only, flags);
    if (!result || !active()) return false;
    if (!text) return true;
    delivery.comment = { nonce: createNonce(), text };
  }
  const source = getChannel(message.channel_id);
  const channel = getChannel(id);
  const parts = currentForward(message, only);
  if (!source || !parts || !channel || !canForwardTo(channel) || forwardIssue(source, parts, channel) || slowmode(channel)) return false;
  const { text, nonce } = delivery.comment;
  return !!await sendMessage(id, text, { nonce, flags, location: "forwarding", optimistic: false });
}

export async function sendForwards(batch: ForwardBatch) {
  const jobs = batch.pending;
  if (batch.sending || !jobs.length || jobs.length > MAX_DESTINATIONS || !batch.active()) return;
  batch.sending = true;
  try {
    const results = await Promise.allSettled(jobs.map((delivery) => deliver(batch, delivery)));
    batch.pending = jobs.filter((_, index) => {
      const result = results[index];
      return result.status === "rejected" || !result.value;
    });
    return batch.single && !batch.pending.length && batch.active() ? jobs[0].channelId : undefined;
  } finally {
    batch.sending = false;
  }
}
