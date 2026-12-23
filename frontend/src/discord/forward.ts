import type { ForwardOnly, Message } from "./types";

export function forwardParts(message: Message, only?: ForwardOnly): Partial<Message> | undefined {
  const source = message.message_snapshots?.[0]?.message ?? message;
  if (!only) return source;
  const { attachment_ids: ids, embed_indices: indices } = only;
  if (!ids?.length && !indices?.length) return;
  const attachments = ids ? source.attachments?.filter((item) => ids.includes(item.id)) ?? [] : [];
  const embeds = indices ? source.embeds?.filter((_, index) => indices.includes(index)) ?? [] : [];
  if (attachments.length !== (ids?.length ?? 0) || embeds.length !== (indices?.length ?? 0)) return;
  return {
    type: source.type, timestamp: source.timestamp, edited_timestamp: source.edited_timestamp,
    flags: source.flags,
    content: embeds.map((embed) => embed.url).filter(Boolean).join("\n"), attachments, embeds,
  };
}
