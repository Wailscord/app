import { useEffect } from "react";
import { getLocale, t } from "@/i18n";
import { snowflake } from "@/utils/snowflake";
import type { ProfileWishlist } from "@/views/profile/contentTypes";
import { defineStore } from "../core";
import { on } from "../dispatcher";
import { getCurrentUserId, useUserStore } from "../user";
import { api } from "./messages";
import { fetchUserProfile, type UserProfile } from "./misc";

export const nitroWishlistSku = "521847234246082599";
interface Settings { id: string; visibility?: number; updatedAt?: string }

export function wishlistSettings(profile: UserProfile): Settings | undefined {
  const lists = profile.wishlist_settings;
  if (lists == null) return;
  if (typeof lists !== "object" || Array.isArray(lists)) throw new Error("Invalid wishlist settings.");
  const first = Object.entries(lists)[0];
  if (!first) return;
  const [id, settings] = first;
  if (!snowflake(id) || !settings || typeof settings !== "object") throw new Error("Invalid wishlist ID.");
  const { visibility, updated_at } = settings;
  return { id, visibility: visibility === 0 || visibility === 1 ? visibility : undefined, updatedAt: typeof updated_at === "string" ? updated_at : undefined };
}

function checkList(value: ProfileWishlist, owner: string, id?: string) {
  if (!snowflake(value?.id) || (id && value.id !== id) || value.user_id !== owner || !Array.isArray(value.wishlist_items) ||
    (value.applications != null && (!Array.isArray(value.applications) || !value.applications.every((app) => snowflake(app?.id) &&
      typeof app.name === "string" && (app.linked_games == null || Array.isArray(app.linked_games))))) ||
    !value.wishlist_items.every((item) => snowflake(item?.sku_id) && typeof item.sku_name === "string" && Number.isInteger(item.sku_product_line) &&
      (item.sku?.id == null || item.sku.id === item.sku_id) && (item.bundle_items == null || Array.isArray(item.bundle_items)))) {
    throw new Error("Discord returned a different wishlist.");
  }
  return value;
}

function countryQuery(): Record<string, string[]> {
  const country = useUserStore.getState().countryCode;
  return country ? { country_code: [country] } : {};
}

export async function requestWishlist(owner: string, id: string): Promise<ProfileWishlist> {
  if (!snowflake(id)) throw new Error("Invalid wishlist ID.");
  const value = await api<ProfileWishlist>("GET", `/wishlists/${id}`, undefined, { source: ["user_profile"], ...countryQuery() });
  return checkList(value, owner, id);
}

interface OwnerState {
  v: number;
  session: object;
  settings?: Settings;
  list?: ProfileWishlist;
  loaded: boolean;
  loading?: Promise<ProfileWishlist | undefined>;
  error?: string;
  pending: boolean;
  version: number;
}
const initial = (): OwnerState => ({ v: 0, session: {}, loaded: false, pending: false, version: 0 });
export const useMyWishlist = defineStore(initial);
const { getState, setState } = useMyWishlist;

on(["READY", "AUTH_SESSION_CHANGE"], () => setState(initial(), true));
on<{ user: { id: string } }>("USER_PROFILE_UPDATE", ({ user }) => {
  if (user.id === getCurrentUserId() && !getState().pending) setState(initial(), true);
});

function assertCurrent(state: OwnerState, owner: string) {
  if (state.session !== getState().session || getCurrentUserId() !== owner) throw new DOMException("The Discord session changed", "AbortError");
}

export function observeMyWishlist(profile: UserProfile) {
  const state = getState();
  if (profile.user.id !== getCurrentUserId() || state.pending || state.loading || state.loaded) return;
  try {
    const settings = wishlistSettings(profile);
    setState({ settings, loaded: !settings, error: undefined });
  } catch { setState({ error: t("F8FvUy") }); }
}

export function loadMyWishlist(): Promise<ProfileWishlist | undefined> {
  const owner = getCurrentUserId();
  const state = getState();
  if (!owner) return Promise.reject(new Error("Not signed in."));
  if (state.loading) return state.loading;
  if (state.loaded) return Promise.resolve(state.list);
  const loading = (async () => {
    try {
      const settings = state.settings ?? wishlistSettings(await fetchUserProfile(owner));
      assertCurrent(state, owner);
      const list = settings && await requestWishlist(owner, settings.id);
      assertCurrent(state, owner);
      setState({ settings, list, loaded: true, loading: undefined, error: undefined });
      return list;
    } catch (error) {
      assertCurrent(state, owner);
      setState({ loading: undefined, error: t("F8FvUy") });
      throw error;
    }
  })();
  setState({ loading, error: undefined });
  return loading;
}

export function useOwnerWishlist() {
  const state = useMyWishlist();
  const owner = useUserStore((s) => s.currentUserId);
  useEffect(() => {
    if (owner && !state.loaded && !state.loading && !state.error) void loadMyWishlist().catch(() => undefined);
  }, [owner, state.session, state.loaded, state.loading, state.error]);
  return state;
}

export type WishlistChange = { kind: "visibility"; visibility: 0 | 1 } | { kind: "add" | "remove"; sku: string } |
  { kind: "move"; sku: string; target: string };

function itemPath(list: ProfileWishlist, sku: string) { return `/users/@me/wishlists/${list.id}/items/${sku}`; }

function move(list: ProfileWishlist, sku: string, target: string) {
  const from = list.wishlist_items.findIndex((item) => item.sku_id === sku);
  const to = list.wishlist_items.findIndex((item) => item.sku_id === target);
  if (from < 0 || to < 0 || from === to) throw new Error("Invalid wishlist move.");
  const items = [...list.wishlist_items];
  items.splice(to, 0, ...items.splice(from, 1));
  return { preview: { ...list, wishlist_items: items }, previous_sku_id: items[to - 1]?.sku_id ?? null, next_sku_id: items[to + 1]?.sku_id ?? null };
}

function prepare(list: ProfileWishlist | undefined, change: WishlistChange) {
  const code = useUserStore.getState().countryCode;
  const country = code ? { country_code: code } : {};
  if (change.kind === "visibility") {
    if (!list) throw new Error("Missing wishlist.");
    return { send: () => api<ProfileWishlist>("PATCH", `/users/@me/wishlists/${list.id}`, { visibility: change.visibility, ...country }) };
  }
  if (!snowflake(change.sku)) throw new Error("Invalid SKU.");
  const sku = change.sku;
  const present = list?.wishlist_items.some((item) => item.sku_id === sku);
  if (change.kind === "add") {
    if (present) throw new Error("Already on your wishlist.");
    return { send: () => api<ProfileWishlist>("POST", "/users/@me/wishlist/items", { sku_id: sku, ...country }) };
  }
  if (!list || !present) throw new Error("Not on your wishlist.");
  const path = itemPath(list, sku);
  if (change.kind === "move") {
    const { preview, ...neighbors } = move(list, sku, change.target);
    return { preview, send: () => api<ProfileWishlist>("PATCH", path, { ...neighbors, ...country }) };
  }
  const preview = { ...list, wishlist_items: list.wishlist_items.filter((item) => item.sku_id !== sku) };
  return { preview, send: () => api<ProfileWishlist>("DELETE", path, undefined, countryQuery()) };
}

export async function changeWishlist(state: OwnerState, change: WishlistChange) {
  const owner = getCurrentUserId();
  if (!owner || getState() !== state || !state.loaded || state.pending || (state.list && state.list.user_id !== owner)) {
    throw new DOMException("The wishlist changed", "AbortError");
  }
  if (change.kind === "visibility" && (state.settings?.visibility !== 0 && state.settings?.visibility !== 1)) throw new Error("Unknown wishlist visibility.");
  const { preview, send } = prepare(state.list, change);
  setState({ pending: true, list: preview ?? state.list });
  let confirmed: ProfileWishlist | undefined;
  try {
    const result = await send();
    assertCurrent(state, owner);
    const list = checkList(result, owner, state.list?.id);
    if ((change.kind === "add" || change.kind === "remove") && list.wishlist_items.some((item) => item.sku_id === change.sku) !== (change.kind === "add")) {
      throw new Error("Discord did not apply this wishlist change.");
    }
    confirmed = list;
    if (change.kind === "move" && preview && list.wishlist_items.findIndex((item) => item.sku_id === change.sku) !==
      preview.wishlist_items.findIndex((item) => item.sku_id === change.sku)) throw new Error("Discord returned a different wishlist order.");
    let settings = state.settings;
    if (!state.list || change.kind === "visibility") {
      const profile = await fetchUserProfile(owner);
      assertCurrent(state, owner);
      settings = wishlistSettings(profile);
      if (settings?.id !== list.id || (change.kind === "visibility" && settings.visibility !== change.visibility)) {
        throw new Error("Discord did not confirm the wishlist settings.");
      }
    }
    setState({ list, settings, pending: false, version: state.version + Number(change.kind !== "visibility") });
  } catch (error) {
    assertCurrent(state, owner);
    if (confirmed) setState({ pending: false, loaded: false, list: confirmed, settings: undefined, error: t("F8FvUy") });
    else setState({ pending: false, list: state.list });
    throw error;
  }
}

export interface WishlistRecommendations<Sku> {
  skus: Sku[];
  applications?: ProfileWishlist["applications"];
  skus_to_user_and_reason?: Record<string, Record<string, string>>;
}

export function requestRecommendations<Sku>(owner: string, applicationIds: string[], count: number, signal?: AbortSignal) {
  return api<WishlistRecommendations<Sku>>(
    "GET", "/wishlist/gift-recommendations", undefined, {
      application_ids: applicationIds, user_ids: [owner], max_recommendations: [String(count)], localize: ["true"], ...countryQuery(),
    }, undefined, signal);
}

interface Recommendation { id: string; application_id: string; name: string; product_line: number; [key: string]: unknown }
type Suggestions = Pick<ProfileWishlist, "wishlist_items" | "applications">;
const limit = 15;
let cache: { session: object; key: string; expires: number; request: Promise<Suggestions> } | undefined;
on(["LOGOUT", "READY", "AUTH_SESSION_CHANGE"], () => { cache = undefined; });

export function wishlistSuggestions(applicationIds: string[]): Promise<Suggestions> {
  const owner = getCurrentUserId();
  if (!owner || !applicationIds.length || !applicationIds.every(snowflake)) return Promise.reject(new Error("Missing recommendation scope."));
  const state = getState();
  const ids = [...new Set(applicationIds)].sort();
  const key = `${getLocale()}:${ids.join(",")}`;
  if (cache && cache.session === state.session && cache.key === key && cache.expires > Date.now()) return cache.request;
  const request = requestRecommendations<Recommendation>(owner, ids, limit).then(({ skus, applications }) => {
    assertCurrent(state, owner);
    if (!Array.isArray(skus) || (applications != null && !Array.isArray(applications))) throw new Error("Invalid wishlist recommendations.");
    const seen = new Set([nitroWishlistSku]);
    const wishlist_items: ProfileWishlist["wishlist_items"] = [
      { sku_id: nitroWishlistSku, sku_name: t("lG6a5x"), sku_product_line: 1, sku: { id: nitroWishlistSku } },
    ];
    for (const sku of skus) {
      if (!snowflake(sku?.id) || seen.has(sku.id) || !ids.includes(sku.application_id) || typeof sku.name !== "string" ||
        (sku.product_line !== 14 && sku.product_line !== 7)) continue;
      seen.add(sku.id);
      wishlist_items.push({ sku_id: sku.id, sku_name: sku.name, sku_product_line: sku.product_line, sku });
    }
    if (cache?.request === request && skus.length < limit) cache = undefined;
    return { wishlist_items, applications: applications?.filter((app) => snowflake(app?.id) && typeof app.name === "string") };
  }).catch((error: unknown) => {
    if (cache?.request === request) cache = undefined;
    throw error;
  });
  cache = { session: state.session, key, expires: Date.now() + 30 * 60_000, request };
  return request;
}
