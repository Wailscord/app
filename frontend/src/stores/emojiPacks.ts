import { useEffect } from "react";
import type { Emoji } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { snowflake } from "@/utils/snowflake";
import { api, DiscordAPIError } from "./actions/messages";
import { defineStore, type Versioned } from "./core";
import { on } from "./dispatcher";
import { getUserExperimentBucket, useExperimentBucket } from "./experiments";
import { getCurrentUser, useUserStore } from "./user";

export const packExperiment = "2026-09-default-emojis";
const experimentId = murmurhash3(packExperiment);
export type PackEmoji = Emoji & { id: string; name: string };
export interface EmojiPack {
  id: string;
  name: string;
  available: boolean;
  representative_emoji_id?: string;
  emojis: PackEmoji[];
}
interface Catalog extends Versioned {
  status: "idle" | "pending" | "ready" | "failed";
  packs: EmojiPack[];
  byEmoji: Map<string, EmojiPack>;
}
const empty = (): Catalog => ({ v: 0, status: "idle", packs: [], byEmoji: new Map() });
export const useEmojiPacks = defineStore(empty);

on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE"], () => {
  useEmojiPacks.setState({ ...empty(), v: useEmojiPacks.getState().v + 1 });
});

export function packsEnabled() { return getUserExperimentBucket(experimentId) === 1; }

export function usablePackEmoji(id: string, preview = false) {
  if (!packsEnabled() || (!preview && getCurrentUser()?.premium_type !== 2)) return false;
  const pack = useEmojiPacks.getState().byEmoji.get(id);
  return !!pack?.available && pack.emojis.some((item) => item.id === id && item.available);
}

function index(items: EmojiPack[]) {
  const packs: EmojiPack[] = [], byEmoji = new Map<string, EmojiPack>();
  const seen = new Set<string>();
  for (const raw of items) {
    if (!snowflake(raw?.id) || typeof raw.name !== "string" || !Array.isArray(raw.emojis) || seen.has(raw.id)) continue;
    seen.add(raw.id);
    const pack: EmojiPack = { id: raw.id, name: raw.name, available: raw.available === true, emojis: [],
      representative_emoji_id: snowflake(raw.representative_emoji_id) ? raw.representative_emoji_id : undefined };
    packs.push(pack);
    for (const emoji of raw.emojis) {
      if (!snowflake(emoji?.id) || typeof emoji.name !== "string" || !/^\w{1,32}$/.test(emoji.name) || byEmoji.has(emoji.id)) continue;
      pack.emojis.push({ id: emoji.id, name: emoji.name, available: emoji.available === true, animated: emoji.animated === true });
      byEmoji.set(emoji.id, pack);
    }
  }
  return { packs, byEmoji };
}

export async function loadEmojiPacks() {
  const catalog = useEmojiPacks.getState();
  if (catalog.status !== "idle" || !packsEnabled() || !getCurrentUser()) return;
  useEmojiPacks.setState({ status: "pending" });
  const items = await api<EmojiPack[]>("GET", "/emoji-packs").catch((err: unknown) =>
    err instanceof DiscordAPIError && err.status === 404 ? [] : null);
  if (useEmojiPacks.getState().byEmoji !== catalog.byEmoji) return;
  if (!packsEnabled()) { useEmojiPacks.setState({ status: "idle" }); return; }
  useEmojiPacks.setState(Array.isArray(items) ? { ...index(items), status: "ready", v: catalog.v + 1 } : { status: "failed" });
}

export function useUsablePacks() {
  const eligible = useExperimentBucket(packExperiment) === 1;
  const premium = useUserStore(() => getCurrentUser()?.premium_type === 2);
  return useEmojiPacks((s) => eligible && premium ? s.packs : undefined);
}

export function usePickerPacks(enabled: boolean) {
  const show = useExperimentBucket(packExperiment) === 1 && enabled;
  const catalog = useEmojiPacks((s) => show ? s : undefined);
  useEffect(() => { if (show) void loadEmojiPacks(); }, [show]);
  return catalog;
}
