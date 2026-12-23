import { batch, touch } from "../core";
import { emit } from "../dispatcher";
import { putSavedRecord, savedSession, setSavedIndex, useSavedMessages, type SavedMessage } from "../savedMessages";
import { api } from "./messages";

const path = "/users/@me/saved-messages";

export async function fetchSavedMessages(): Promise<void> {
  const s = savedSession();
  if (s.index === "loaded" || s.index === "loading") return;
  s.index = "loading";
  touch(useSavedMessages);
  try {
    const result = await api<{ reminders: SavedMessage[]; bookmark_ids: string[] }>("GET", path, undefined, { bookmark_ids: ["true"] });
    if (s === savedSession()) setSavedIndex(result.reminders, result.bookmark_ids);
  } catch {
    if (s !== savedSession()) return;
    s.index = "failed";
    touch(useSavedMessages);
  } finally {
    s.changedDuringFetch.clear();
    for (const id of s.deleted) if (!s.records.has(id) && !s.bookmarkIds.has(id) && !s.pending.has(id)) s.deleted.delete(id);
  }
}

export async function fetchBookmarks(): Promise<void> {
  const s = savedSession();
  if (s.index !== "loaded" || !s.hasMore || s.bookmarks === "loading") return;
  s.bookmarks = "loading";
  touch(useSavedMessages);
  const query: Record<string, string[]> = { limit: ["25"] };
  if (s.before != null) query.before = [s.before];
  try {
    const page = await api<{ results: SavedMessage[]; has_more: boolean }>("GET", `${path}/bookmarks`, undefined, query);
    if (s !== savedSession()) return;
    const cursor = page.results.at(-1)?.save_data.saved_at;
    if (page.has_more && (cursor == null || cursor === s.before)) throw new Error("Missing bookmark cursor");
    batch(() => {
      for (const row of page.results) {
        const id = row.save_data.message_id;
        if (s.bookmarkIds.has(id) && !s.records.has(id)) putSavedRecord(row);
      }
      s.before = cursor;
      s.hasMore = page.has_more;
      s.bookmarks = "loaded";
      touch(useSavedMessages);
    });
  } catch {
    if (s !== savedSession()) return;
    s.bookmarks = "failed";
    touch(useSavedMessages);
  }
}

export type SaveSource = "context_menu" | "for_later_list" | "message_toolbar" | "notifications_inbox";

async function change(channelId: string, id: string, save?: { source: SaveSource; due_at?: string }): Promise<void> {
  const s = savedSession();
  if (s.pending.has(id)) throw new Error("A change to this message is already in progress.");
  const pending = { echoed: false };
  s.pending.set(id, pending);
  touch(useSavedMessages);
  const url = `${path}/${channelId}/${id}`;
  try {
    if (save) {
      const row = await api<SavedMessage>("PUT", url, save);
      if (row.save_data.channel_id !== channelId || row.save_data.message_id !== id) throw new Error("Unexpected saved message");
      if (s === savedSession() && !pending.echoed) emit("SAVED_MESSAGE_CREATE", row);
    } else {
      await api("DELETE", url);
      if (s === savedSession() && !pending.echoed) emit("SAVED_MESSAGE_DELETE", { channel_id: channelId, message_id: id });
    }
  } finally {
    s.pending.delete(id);
    if (s === savedSession()) touch(useSavedMessages);
  }
}

export function saveMessage(channelId: string, messageId: string, source: SaveSource, dueAt?: Date): Promise<void> {
  return change(channelId, messageId, dueAt == null ? { source } : { source, due_at: dueAt.toISOString() });
}

export function unsaveMessage(channelId: string, messageId: string): Promise<void> {
  return change(channelId, messageId);
}
