import { ChannelType, type Channel } from "@/discord/types";
import { messageLengthLimit } from "@/discord/nitroPerk";
import { getChannel, getCurrentUser, isFriend, useDraftStore, useUserStore } from "@/stores";
import { createNonce } from "@/utils/snowflake";
import { outgoingContent } from "@/views/composer/content";
import { MAX_DESTINATIONS, openForwardDM } from "./forwardBatch";
import { canForwardTo, type Destination } from "./forwarding";

interface Delivery {
  destination: Destination;
  channelId?: string;
  nonce: string;
  content?: string;
}

const recipients = (channel: Channel) => channel.recipient_ids ?? channel.recipients?.map(user => user.id) ?? [];

export function sameAudience(reviewed: Destination, channel: Channel) {
  const { user, channel: original } = reviewed;
  if (user && (channel.type !== ChannelType.DM || recipients(channel).length !== 1 || recipients(channel)[0] !== user.id ||
    !original && !isFriend(user.id))) return false;
  if (!original) return !!user;
  if (channel.id !== original.id || channel.type !== original.type || channel.guild_id !== original.guild_id) return false;
  if (channel.type !== ChannelType.GROUP_DM && channel.type !== ChannelType.DM) return true;
  const expected = recipients(original), current = recipients(channel);
  return expected.length === current.length && expected.every((id, i) => id === current[i]);
}

type Send = (channel: Channel, content: string, nonce: string, current: () => boolean) => Promise<unknown>;

export function planCardShare(rows: Destination[], comment: string, valid: () => boolean, send: Send) {
  const me = getCurrentUser();
  if (!me || !rows.length || rows.length > MAX_DESTINATIONS || !valid() || new Set(rows.map(row => row.id)).size !== rows.length ||
    comment.length > messageLengthLimit(me.premium_type)) return;
  const { authSession } = useUserStore.getState();
  const { drafts } = useDraftStore.getState();
  const active = () => valid() && drafts === useDraftStore.getState().drafts && authSession === useUserStore.getState().authSession &&
    getCurrentUser()?.id === me.id;
  const pending: Delivery[] = rows.map(destination => ({ destination, channelId: destination.channel?.id, nonce: createNonce() }));
  return { active, pending, send, comment, sending: false, delivered: new Set<string>() };
}

export type CardShare = NonNullable<ReturnType<typeof planCardShare>>;

async function deliver(batch: CardShare, job: Delivery): Promise<boolean> {
  if (!batch.active()) return false;
  const { user } = job.destination;
  if (!job.channelId && user) job.channelId = await openForwardDM(user.id);
  const id = job.channelId;
  if (!id || batch.delivered.has(id)) return false;
  const target = getChannel(id);
  const current = () => {
    const channel = getChannel(id);
    return batch.active() && !!channel && sameAudience(job.destination, channel) && canForwardTo(channel);
  };
  if (!target || !current()) return false;
  job.content ??= outgoingContent(batch.comment, target.guild_id ?? null, { channelId: id });
  if (job.content.length > messageLengthLimit(getCurrentUser()?.premium_type)) return false;
  if (!await batch.send(target, job.content, job.nonce, current)) return false;
  batch.delivered.add(id);
  return true;
}

export async function sendCardShare(batch: CardShare): Promise<void> {
  if (batch.sending || !batch.active()) return;
  batch.sending = true;
  try {
    const failures: Delivery[] = [];
    for (const job of batch.pending) {
      if (!batch.active()) return;
      if (!await deliver(batch, job).catch(() => false)) failures.push(job);
    }
    batch.pending = failures;
  } finally {
    batch.sending = false;
  }
}
