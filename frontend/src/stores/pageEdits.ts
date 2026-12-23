import type { Message } from "@/discord/types";
import { isHistoryMessage } from "@/views/chat/constants";
import { on } from "./dispatcher";
import { onReactionChange } from "./message";

export type Patch = Partial<Message> & Pick<Message, "id" | "channel_id">;

type Edit = { channelId?: string; patch: Patch | null };
type Listener = (id: string | string[], channelId: string | undefined, patch: Patch | null | ((message: Message) => Message)) => void;

const listeners = new Set<Listener>();
on(["READY", "LOGOUT"], () => listeners.clear());
onReactionChange((channelId, id, change) => {
  for (const listener of listeners) listener(id, channelId, change);
});
on<Patch>("MESSAGE_UPDATE", (patch) => {
  for (const listener of listeners) listener(patch.id, patch.channel_id, patch);
});
on<{ id: string; channel_id: string }>("MESSAGE_DELETE", ({ id, channel_id }) => {
  for (const listener of listeners) listener(id, channel_id, null);
});
on<{ ids: string[]; channel_id: string }>("MESSAGE_DELETE_BULK", ({ ids, channel_id }) => {
  for (const listener of listeners) listener(ids, channel_id, null);
});
on<{ id: string }>("RECENT_MENTION_DELETE", ({ id }) => {
  for (const listener of listeners) listener(id, undefined, null);
});

function edited(message: Message, edit?: Edit): Message | null {
  if (!edit || (edit.channelId != null && message.channel_id !== edit.channelId)) return message;
  if (!edit.patch) return null;
  const next = { ...message, ...edit.patch };
  if (message.referenced_message === null) next.referenced_message = null;
  return isHistoryMessage(next) ? next : null;
}

function reconcile(message: Message, edits: Map<string, Edit>) {
  const next = edited(message, edits.get(message.id));
  if (!next) return null;
  const reference = next.message_reference;
  const reply = next.referenced_message;
  const id = reply?.id ?? reference?.message_id;
  if (!id || reply === null || reference?.type === 1) return next;
  const source = edits.get(id);
  if (!source?.channelId || source.channelId !== (reply?.channel_id ?? reference?.channel_id ?? next.channel_id)) return next;
  const updated = reply ? edited(reply, source) : source.patch ? undefined : null;
  return updated === reply ? next : { ...next, referenced_message: updated };
}

export function watchPageEdits(scope: "mentions" | ((channelId: string) => boolean)) {
  const edits = new Map<string, Edit>();
  let page: Message[] | undefined;
  let changed: ((messages: Message[]) => void) | undefined;

  function apply(messages: Message[]) {
    if (!edits.size) return messages;
    let current: Message[] | undefined;
    for (const [index, message] of messages.entries()) {
      const row = reconcile(message, edits);
      if (row !== message) current ??= messages.slice(0, index);
      if (row && current) current.push(row);
    }
    edits.clear();
    return current ?? messages;
  }

  function collect(id: string, channelId: string | undefined, patch: Patch | null) {
    if (page && !page.some((m) => m.id === id || m.referenced_message?.id === id || m.message_reference?.message_id === id)) return;
    const previous = edits.get(id);
    if (previous?.patch === null) return;
    edits.set(id, { channelId, patch: patch && previous?.patch ? { ...previous.patch, ...patch } : patch });
  }

  const record: Listener = (target, channelId, patch) => {
    if (typeof patch === "function") {
      if (!page || !changed) return;
      const index = page.findIndex((hit) => hit.id === target && hit.channel_id === channelId);
      if (index < 0) return;
      const next = patch(page[index]);
      if (page[index] === next) return;
      page = page.with(index, next);
      changed(page);
      return;
    }
    if (scope !== "mentions" && (channelId == null || (!page && !scope(channelId)))) return;
    if (Array.isArray(target)) {
      for (const id of target) collect(id, channelId, null);
    } else collect(target, channelId, patch);
    if (page && changed) {
      const next = apply(page);
      if (page !== next) {
        page = next;
        changed(page);
      }
    }
  };

  function follow(messages: Message[], refresh: (messages: Message[]) => void) {
    page = apply(messages);
    changed = refresh;
    refresh(page);
  }

  function stop() {
    listeners.delete(record);
    edits.clear();
    page = undefined;
    changed = undefined;
  }

  listeners.add(record);
  return { apply, follow, stop };
}
