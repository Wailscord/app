import { useEffect } from "react";
import type { Guild } from "@/discord/types";
import { api } from "@/stores/actions/messages";
import { canViewGuildContent, useAccess } from "@/stores/channelAccess";
import { queueCodedLink } from "@/stores/codedLinks";
import { defineStore, touch } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { getGuild, isJoinedGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { getSelectedGuildId, useSelectedGuildId } from "@/stores/selected";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";
import { loadServerProduct, loadShopSummary, serverShopFeatures, type GuildProduct, type ShopSummary } from "./data";

type Result = GuildProduct | ShopSummary | null;
interface Entry {
  guild: Guild;
  controller: AbortController;
  pending: Promise<Result>;
  result?: Result;
}
const cacheKey = (guildId: string, productId?: string) => productId ? `${guildId}:${productId}` : guildId;
const initial = () => ({ v: 0, entries: new Map<string, Entry>(), shops: new Set<string>() });
const usePreviews = defineStore(initial);

function eligible(guildId: string, productId?: string) {
  const guild = getGuild(guildId);
  if (!guild || !isJoinedGuild(guildId) || !canViewGuildContent(guildId)) return;
  const { products, subscriptions } = serverShopFeatures(guild);
  if (productId ? products && getSelectedGuildId() === guildId : products || subscriptions) return guild;
}

on(["LOGOUT", "READY", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => {
  for (const entry of usePreviews.getState().entries.values()) entry.controller.abort();
  usePreviews.setState(initial(), true);
});
function invalidate(key: string) {
  const { entries } = usePreviews.getState();
  const entry = entries.get(key);
  if (!entry) return;
  entries.delete(key);
  entry.controller.abort();
  touch(usePreviews);
}
on<{ id: string }>("GUILD_DELETE", ({ id }) => {
  for (const [key, entry] of usePreviews.getState().entries) if (entry.guild.id === id) invalidate(key);
});
export function invalidateProductPreview(guildId: string, productId: string) {
  invalidate(cacheKey(guildId, productId));
}

export async function loadShopPreview(guildId: string, productId?: string): Promise<Result> {
  const account = getCurrentUserId();
  if (!account || !useUserStore.getState().authSession || !useLurkingStore.getState().connected || !snowflake(guildId) ||
    productId != null && !snowflake(productId)) return null;
  const guild = eligible(guildId, productId);
  if (!guild) return null;
  const key = cacheKey(guildId, productId);
  const { entries, shops } = usePreviews.getState();
  const previous = entries.get(key);
  if (previous?.guild === guild) return previous.pending;
  if (previous) invalidate(key);
  if (!productId) {
    if (!shops.has(guildId) && shops.size >= 50) return null;
    shops.add(guildId);
  }
  const controller = new AbortController();
  const { signal } = controller;
  const current = () => !signal.aborted && getCurrentUserId() === account && eligible(guildId, productId) === guild;
  function read(path: string) {
    return queueCodedLink(signal, async () => {
      if (!current()) throw new DOMException("Server Shop access changed", "AbortError");
      return api<unknown>("GET", path, undefined, undefined, undefined, signal);
    });
  }
  const pending: Promise<Result> = (productId ? loadServerProduct(guildId, productId, account, signal, read) : loadShopSummary(guildId, account, signal, read))
    .catch(() => null).then((result) => {
      if (signal.aborted) return null;
      if (!current()) { invalidate(key); return null; }
      entries.set(key, { guild, controller, pending, result });
      touch(usePreviews);
      return result;
    });
  entries.set(key, { guild, controller, pending });
  touch(usePreviews);
  return pending;
}

export function useShopPreview(guildId: string, productId?: string) {
  const selected = useSelectedGuildId();
  const session = useLurkingStore((state) => state.connected ? state.generation : null);
  const auth = useUserStore((state) => state.authSession);
  const guild = useAccess(() => session != null && auth && (!productId || selected === guildId) ? eligible(guildId, productId) : undefined);
  const key = cacheKey(guildId, productId);
  const entry = usePreviews((state) => state.entries.get(key));
  const limited = usePreviews((state) => !productId && !state.shops.has(guildId) && state.shops.size >= 50);
  useEffect(() => {
    if (guild && !limited && entry?.guild !== guild) void loadShopPreview(guildId, productId);
  }, [guild, guildId, productId, limited, entry, session, auth]);
  if (!guild || limited) return null;
  return { guild, data: entry?.guild === guild ? entry.result : undefined };
}
