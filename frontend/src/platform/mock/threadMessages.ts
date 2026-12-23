import { ReadStateFlags, type Message } from "@/discord/types";
import { dispatch, later } from "./emitter";
import { ME } from "./fixtures/users";
import { mockState, type MockState } from "./state";

export function appendMessage(s: MockState, message: Message, delay = 0): void {
  const messages = s.messages.get(message.channel_id) ?? [];
  messages.push(message);
  s.messages.set(message.channel_id, messages);
  const channel = s.channels.get(message.channel_id);
  if (channel != null) {
    channel.last_message_id = message.id;
    if (channel.thread_metadata != null) channel.total_message_sent = (channel.total_message_sent ?? 0) + 1;
  }
  updateThreadMessageCount(s, message, 1);
  const read = s.readStates.get(message.channel_id);
  if (read != null && message.author.id === ME.id) {
    read.last_message_id = message.id;
    read.mention_count = 0;
    if (read.flags != null) read.flags &= ~ReadStateFlags.LOW_IMPORTANCE;
  }
  if (!delay) dispatch("MESSAGE_CREATE", message);
  else later(delay, () => {
    if (mockState() === s && s.messages.get(message.channel_id)?.includes(message)) dispatch("MESSAGE_CREATE", message);
  });
}

export function updateThreadMessageCount(s: MockState, message: Message, delta: 1 | -1): void {
  const channel = s.channels.get(message.channel_id);
  if (channel?.thread_metadata == null || message.type === 21) return;
  const parent = s.channels.get(channel.parent_id ?? "");
  if ((parent?.type === 15 || parent?.type === 16) && message.id === channel.id) return;
  channel.message_count = Math.min(100_000, Math.max(0, (channel.message_count ?? 0) + delta));
}
