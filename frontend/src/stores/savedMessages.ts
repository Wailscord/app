import type { Message } from "@/discord/types";
import { batch, defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { upsertUser } from "./user";

export interface SaveData {
  channel_id: string;
  message_id: string;
  saved_at: string;
  due_at?: string | null;
  guild_id?: string | 0;
  author_id?: string | 0;
}

export interface SavedMessage {
  save_data: SaveData;
  message: Message | null;
}

type FetchStatus = "idle" | "loading" | "loaded" | "failed";

function session() {
  return {
    records: new Map<string, SavedMessage>(),
    bookmarkIds: new Set<string>(),
    index: "idle" as FetchStatus,
    bookmarks: "idle" as FetchStatus,
    before: undefined as string | undefined,
    hasMore: false,
    pending: new Map<string, { echoed: boolean }>(),
    changedDuringFetch: new Set<string>(),
    deleted: new Set<string>(),
  };
}

export const useSavedMessages = defineStore(() => ({ v: 0, session: session() }));
export const savedSession = () => useSavedMessages.getState().session;

on("READY", () => {
  useSavedMessages.setState({ session: session() });
  touch(useSavedMessages);
});

export function putSavedRecord(row: SavedMessage): void {
  const s = savedSession();
  const { message_id: id, due_at } = row.save_data;
  if (due_at == null) s.bookmarkIds.add(id);
  else s.bookmarkIds.delete(id);
  if (s.deleted.has(id)) row = { ...row, message: null };
  s.records.set(id, row);
  if (row.message != null && row.message.webhook_id == null) upsertUser(row.message.author);
}

function markChanged(id: string) {
  const s = savedSession();
  if (s.index === "loading") s.changedDuringFetch.add(id);
  const pending = s.pending.get(id);
  if (pending) pending.echoed = true;
}

on<SavedMessage>("SAVED_MESSAGE_CREATE", (row) => {
  markChanged(row.save_data.message_id);
  putSavedRecord(row);
  touch(useSavedMessages);
});

on<Pick<SaveData, "channel_id" | "message_id">>("SAVED_MESSAGE_DELETE", ({ message_id: id, channel_id }) => {
  const s = savedSession();
  const row = s.records.get(id);
  if (row && row.save_data.channel_id !== channel_id) return;
  markChanged(id);
  s.records.delete(id);
  s.bookmarkIds.delete(id);
  s.deleted.delete(id);
  touch(useSavedMessages);
});

on<Partial<Message> & { id: string; channel_id: string }>("MESSAGE_UPDATE", (patch) => {
  const { records } = savedSession();
  const row = records.get(patch.id);
  if (row?.message == null || row.save_data.channel_id !== patch.channel_id) return;
  records.set(patch.id, { ...row, message: { ...row.message, ...patch } });
  touch(useSavedMessages);
});

function deleteOriginal(channelId: string, id: string) {
  const s = savedSession();
  const row = s.records.get(id);
  if (row && row.save_data.channel_id !== channelId) return;
  if (row || s.index === "loading" || s.bookmarkIds.has(id) || s.pending.has(id)) s.deleted.add(id);
  if (row?.message == null) return;
  s.records.set(id, { ...row, message: null });
  touch(useSavedMessages);
}

on<{ id: string; channel_id: string }>("MESSAGE_DELETE", (d) => deleteOriginal(d.channel_id, d.id));
on<{ ids: string[]; channel_id: string }>("MESSAGE_DELETE_BULK", (d) => {
  for (const id of d.ids) deleteOriginal(d.channel_id, id);
});

export function setSavedIndex(reminders: SavedMessage[], bookmarkIds: string[]): void {
  const s = savedSession();
  batch(() => {
    for (const id of s.records.keys()) if (!s.changedDuringFetch.has(id)) s.records.delete(id);
    for (const id of s.bookmarkIds) if (!s.changedDuringFetch.has(id)) s.bookmarkIds.delete(id);
    for (const id of bookmarkIds) if (!s.changedDuringFetch.has(id)) s.bookmarkIds.add(id);
    for (const row of reminders) if (!s.changedDuringFetch.has(row.save_data.message_id)) putSavedRecord(row);
    s.hasMore = s.bookmarkIds.size > 0;
    s.index = "loaded";
    touch(useSavedMessages);
  });
}
