import { useEffect } from "react";
import type { Channel, Message } from "@/discord/types";
import { isHistoryMessage } from "@/views/chat/constants";
import { api } from "./actions/messages";
import { getChannel, isMessageRequest } from "./channel";
import { defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { getMessage, useMessageStore } from "./message";
import { watchPageEdits, type Patch } from "./pageEdits";
import { restrictedRequest } from "./requests";
import { useUserStore } from "./user";

interface Supplemental { channel_id: string; message_preview: Message | null }
type Preview = Message | "failed" | null;
type Queue = Map<string, object>;
const usePreviews = defineStore(() => ({ v: 0, rows: new Map<string, Preview>(), queue: new Map<string, object>() }));
const state = () => usePreviews.getState();
const batchSize = 25;

function eligible(id: string) {
  const channel = getChannel(id);
  return channel && isMessageRequest(channel) && !restrictedRequest(channel) ? channel : undefined;
}

function valid(channel: Channel, message: Message) {
  return message.channel_id === channel.id && message.guild_id == null && !!message.author?.id &&
    (!channel.last_message_id || message.id === channel.last_message_id) && isHistoryMessage(message);
}

export function requestPreview(id: string) {
  const channel = eligible(id);
  if (!channel) return;
  const cached = channel.last_message_id && getMessage(id, channel.last_message_id);
  if (cached && valid(channel, cached)) return cached;
  const row = state().rows.get(id);
  if (row && row !== "failed" && !valid(channel, row)) return;
  return row;
}

async function loadBatch(ids: Queue) {
  const edits = watchPageEdits((id) => ids.has(id));
  try {
    const page = await api<Supplemental[]>("GET", "/users/@me/message-requests/supplemental-data", undefined, { channel_ids: [...ids.keys()] });
    return edits.apply(page.flatMap(({ channel_id, message_preview: message }) =>
      message && channel_id === message.channel_id && ids.has(channel_id) ? [message] : []));
  } catch {
    return null;
  } finally {
    edits.stop();
  }
}

async function drain(queue: Queue) {
  while (queue === state().queue && queue.size) {
    const batch: Queue = new Map();
    for (const [id, owner] of queue) {
      if (requestPreview(id) !== undefined || !eligible(id)) queue.delete(id);
      else batch.set(id, owner);
      if (batch.size === batchSize) break;
    }
    if (!batch.size) return;
    const messages = await loadBatch(batch);
    if (queue !== state().queue) return;
    for (const [id, owner] of batch) {
      if (queue.get(id) !== owner) continue;
      queue.delete(id);
      const channel = eligible(id);
      if (!channel || requestPreview(id) !== undefined) continue;
      state().rows.set(id, messages ? messages.find((message) => valid(channel, message)) ?? null : "failed");
    }
    touch(usePreviews);
  }
}

export function queuePreview(id: string) {
  if (!eligible(id) || requestPreview(id) !== undefined) return;
  const { queue } = state();
  if (!queue.size) queueMicrotask(() => void drain(queue));
  if (!queue.has(id)) queue.set(id, {});
}

export function useRequestPreview(channel: Channel) {
  const restricted = useUserStore(() => restrictedRequest(channel));
  const { id } = channel;
  useMessageStore((s) => s.channels.get(id));
  const preview = usePreviews(() => requestPreview(id));
  useEffect(() => {
    if (!restricted && preview === undefined) queuePreview(id);
  }, [channel, id, restricted, preview]);
  return restricted ? undefined : preview;
}

on(["READY", "AUTH_SESSION_CHANGE"], () => usePreviews.setState({ rows: new Map(), queue: new Map() }));
on<Channel>(["CHANNEL_CREATE", "CHANNEL_DELETE", "CHANNEL_UPDATE"], ({ id }) => {
  const channel = getChannel(id);
  if (channel && isMessageRequest(channel)) return;
  state().queue.delete(id);
  if (state().rows.delete(id)) touch(usePreviews);
});
on<Message>("MESSAGE_CREATE", (message) => {
  const channel = eligible(message.channel_id);
  if (!channel || !valid(channel, message)) return;
  state().rows.set(channel.id, message);
  touch(usePreviews);
});
on<Patch>("MESSAGE_UPDATE", (patch) => {
  const row = state().rows.get(patch.channel_id);
  if (!row || row === "failed" || patch.id !== row.id) return;
  const updated = { ...row, ...patch };
  state().rows.set(row.channel_id, isHistoryMessage(updated) ? updated : null);
  touch(usePreviews);
});
on<{ channel_id: string; ids: string[] } | { channel_id: string; id: string }>(["MESSAGE_DELETE", "MESSAGE_DELETE_BULK"], (event) => {
  const channel = eligible(event.channel_id);
  if (!channel) return;
  const row = state().rows.get(channel.id);
  const id = row && row !== "failed" ? row.id : channel.last_message_id;
  if (id && ("ids" in event ? event.ids.includes(id) : event.id === id)) {
    state().rows.set(channel.id, null);
    touch(usePreviews);
  }
});
