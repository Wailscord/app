import { useEffect } from "react";
import { getLocale, useLocale } from "@/i18n";
import { fetchProfileItem, type ShopItem } from "@/stores/actions/shop";
import { queueCodedLink, visibleLinkLookups } from "@/stores/codedLinks";
import { defineStore, touch } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { getCurrentUserId } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";
import type { ActiveItem } from "./look";

type Entry = { item: ShopItem } | { retryAt: number; delay: number };
const pending = visibleLinkLookups();
const useItems = defineStore(() => ({ v: 0, entries: new Map<string, Entry>() }));
on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => useItems.setState({ entries: new Map() }));

export function watchProfileItem(id: string, visible: () => boolean) {
  const viewer = getCurrentUserId();
  if (!viewer || !snowflake(id) || !visible()) return;
  const locale = getLocale();
  const key = `${locale}:${id}`;
  const { entries } = useItems.getState();
  const cached = entries.get(key);
  if (cached && ("item" in cached || cached.retryAt > Date.now())) return;
  return pending.watch(key, visible, async (signal, current) => {
    const active = () => current() && viewer === getCurrentUserId() && getLocale() === locale;
    let entry: Entry;
    try {
      const item = await queueCodedLink(signal, async () => active() ? fetchProfileItem(id, signal) : undefined);
      if (!item) return;
      entry = { item };
    } catch {
      const delay = Math.min(600_000, cached ? cached.delay * 2 : 10_000);
      entry = { delay, retryAt: Date.now() + delay };
    }
    if (!active()) return;
    if (entries.size >= 512 && !cached) {
      const oldest = entries.keys().next().value;
      if (oldest) entries.delete(oldest);
    }
    entries.set(key, entry);
    touch(useItems);
  });
}

export function useProfileItem(slot: ActiveItem | undefined, current?: () => boolean) {
  const locale = useLocale();
  const id = slot?.id, expires = slot?.expires;
  const entry = useItems((s) => id ? s.entries.get(`${locale}:${id}`) : undefined);
  useEffect(() => {
    if (id && expires) return watchProfileItem(id, () => expires > Date.now() && (!current || current()));
  }, [id, expires, locale, current]);
  if (entry && "item" in entry && entry.item.type === slot?.kind) return entry.item;
}
