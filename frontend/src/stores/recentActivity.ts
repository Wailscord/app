import { isActivityRecord } from "@/discord/embeddedActivities";
import type { MemberActivityEntry } from "@/discord/memberActivity";
import type { Activity } from "@/discord/types";
import { isSharedActivity } from "@/views/chat/accessories/sharedActivity";
import { api } from "./actions/messages";
import { defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { getCurrentUserId } from "./user";

interface Outbox { entries: MemberActivityEntry[]; fetched: number }

const minute = 60_000;
const useOutboxStore = defineStore(() => ({ v: 0, outboxes: new Map<string, Outbox>(), loading: new Set<string>() }));

on(["LOGOUT", "READY", "AUTH_SESSION_CHANGE"], () => useOutboxStore.setState(({ v }) => ({ v: v + 1, outboxes: new Map(), loading: new Set() })));

export async function loadRecentActivity(userId: string) {
  const { outboxes, loading } = useOutboxStore.getState();
  if (loading.has(userId) || Date.now() - (outboxes.get(userId)?.fetched ?? 0) < minute) return;
  loading.add(userId);
  touch(useOutboxStore);
  try {
    const outbox = await api<unknown>("GET", `/content-inventory/users/${userId}/outbox`);
    const entries = isActivityRecord(outbox) && Array.isArray(outbox.entries) ? outbox.entries.filter(isSharedActivity) : [];
    outboxes.set(userId, { entries, fetched: Date.now() });
  } finally {
    loading.delete(userId);
    touch(useOutboxStore);
  }
}

export async function clearRecentActivity({ id }: MemberActivityEntry) {
  const owner = getCurrentUserId();
  const { outboxes } = useOutboxStore.getState();
  await api("DELETE", `/content-inventory/users/@me/outbox/entries/id/${id}/history`);
  const outbox = owner && outboxes.get(owner);
  if (!outbox) return;
  outboxes.set(owner, { ...outbox, entries: outbox.entries.filter((entry) => entry.id !== id) });
  touch(useOutboxStore);
}

export function useRecentActivity(userId: string) {
  useOutboxStore((s) => s.v);
  const { outboxes, loading } = useOutboxStore.getState();
  return { entries: outboxes.get(userId)?.entries, loading: loading.has(userId) };
}

export function recentEntries(entries: readonly MemberActivityEntry[] | undefined, live: readonly Activity[], now: number) {
  return entries?.filter((entry) => {
    if (entry.expires_at && Date.parse(entry.expires_at) < now) return false;
    if (entry.content_type === 5) {
      return entry.extra.entries.length > 0 && !(entry.extra.entries[0]?.media.provider === 1 && live.some(({ party }) => party?.id?.startsWith("spotify:")));
    }
    if (entry.content_type === 2) {
      return !live.some(({ application_id: id, details }) => id === "981509069309354054" && id === entry.extra.application_id && details === entry.extra.media_title);
    }
    return "application_id" in entry.extra;
  }) ?? [];
}
