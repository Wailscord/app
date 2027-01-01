import { useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { surrogateToName } from "@/markdown/emoji";
import { useUserSettingsStore, type ProtoJSON } from "@/stores";
import { touch } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { packsEnabled, useEmojiPacks } from "@/stores/emojiPacks";
import { useGuildStore } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import type { GatewayGuild, ReadyPayload } from "@/stores/normalize";
import { knownSticker } from "@/stores/stickerAccess";
import { api, loadFrecencySettings, updateFrecencySettings } from "@/stores/actions";
import { stickerCatalogComplete, type ApplicationCommand } from "@/stores/actions/composer";
import { trackUse, type FrecencyEntry } from "@/utils/frecency";
import { emojiFrecency, favoriteKey, favoriteKeys, frecencyKey, type PickerEmoji } from "./emojiData";
import { applyFavoriteGifEdit, gifCategoriesEnabled, type FavoriteGifEdit } from "./gifCategories";
import { favoriteGifKey, type GifFavorites } from "./gifs";

interface Favorites {
  pinnedEmojiPacks?: { packIds?: string[] };
  favoriteEmojis?: { emojis?: string[] };
  favoriteStickers?: { stickerIds?: string[] };
  stickerFrecency?: { stickers?: Record<string, FrecencyEntry> };
  favoriteSoundboardSounds?: { soundIds?: string[]; orderedSoundIds?: string[] };
  playedSoundFrecency?: { playedSounds?: Record<string, FrecencyEntry> };
  favoriteGifs?: GifFavorites;
  applicationFrecency?: { applications?: Record<string, FrecencyEntry> };
  applicationCommandFrecency?: { applicationCommands?: Record<string, FrecencyEntry> };
}

let queue = { pending: Promise.resolve(), loaded: false };

on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE"], () => {
  queue = { pending: Promise.resolve(), loaded: false };
  topByGuild.clear();
});

function enqueue(action?: () => Promise<void>) {
  const session = queue;
  session.pending = session.pending.then(async () => {
    if (session !== queue) return;
    if (!session.loaded) {
      await loadFrecencySettings();
      if (session !== queue) return;
      session.loaded = true;
    }
    await action?.();
  }).catch((err: unknown) => {
    if (session !== queue) return;
    console.error("[expression] settings update failed", err);
    showToast(t("iLdiqY"), { kind: "error" });
  });
}

const EMPTY_SETTINGS: Favorites = {};

function useHydrateSettings(enabled: boolean) {
  useEffect(() => { if (enabled && !queue.loaded) enqueue(); }, [enabled]);
}

export function useFavoriteGif(url: string, inspect: boolean) {
  useHydrateSettings(inspect);
  return useUserSettingsStore((state) => {
    const { favoriteGifs: favorites }: Favorites = state.frecency;
    return !!favorites?.gifs && Object.hasOwn(favorites.gifs, favoriteGifKey(url, favorites));
  });
}

export function usePickerSettings(enabled = true): Favorites {
  useHydrateSettings(enabled);
  return useUserSettingsStore((s) => enabled ? s.frecency : EMPTY_SETTINGS);
}

function update(field: keyof Favorites | "emojiFrecency", change: (data: Favorites) => ProtoJSON | null) {
  enqueue(async () => {
    const owner = queue;
    const before = useUserSettingsStore.getState().frecency;
    const next = change(before);
    if (next == null) return;
    const request = updateFrecencySettings({ [field]: next });
    const optimistic = useUserSettingsStore.getState().frecency[field];
    try {
      await request;
    } catch (error) {
      const current = useUserSettingsStore.getState().frecency;
      if (queue !== owner || current[field] !== optimistic) return;
      const frecency = { ...current };
      if (Object.hasOwn(before, field)) frecency[field] = before[field];
      else delete frecency[field];
      useUserSettingsStore.setState({ frecency });
      touch(useUserSettingsStore);
      throw error;
    }
  });
}

export function recordAppCommand(command: ApplicationCommand) {
  const id = command.guild_id ? `${command.id}:${command.guild_id}` : command.id;
  const now = Date.now();
  enqueue(async () => {
    const before: Favorites = useUserSettingsStore.getState().frecency;
    const applications = trackUse(before.applicationFrecency?.applications ?? {}, command.application_id, now);
    const applicationCommands = trackUse(before.applicationCommandFrecency?.applicationCommands ?? {}, id, now);
    const entry = applicationCommands[id];
    const score = (entry.score ?? 0) / 100;
    entry.score = Math.trunc(score);
    entry.frecency = Math.ceil(entry.totalUses * score / entry.recentUses.length);
    await updateFrecencySettings({ applicationFrecency: { applications }, applicationCommandFrecency: { applicationCommands } });
  });
}

export function pinEmojiPack(id: string, pinned: boolean) {
  const catalog = useEmojiPacks.getState();
  if (catalog.status !== "ready" || !packsEnabled()) return;
  update("pinnedEmojiPacks", ({ pinnedEmojiPacks }) => {
    if (!packsEnabled() || catalog !== useEmojiPacks.getState()) return null;
    const ids = pinnedEmojiPacks?.packIds ?? [];
    if (pinned === ids.includes(id)) return null;
    if (!pinned) return { packIds: ids.filter((entry) => entry !== id) };
    const available = new Set(catalog.packs.filter((p) => p.available).map((p) => p.id));
    return available.has(id) ? { packIds: [...ids.filter((entry) => available.has(entry)), id] } : null;
  });
}

export function recordUse(emoji: PickerEmoji) {
  update("emojiFrecency", () => ({ emojis: trackUse(emojiFrecency(), frecencyKey(emoji)) }));
}

export function toggleFavoriteEmoji(emoji: PickerEmoji) {
  update("favoriteEmojis", ({ favoriteEmojis }) => {
    const keys = favoriteKeys(favoriteEmojis?.emojis ?? []);
    const key = favoriteKey(emoji);
    if (!keys.delete(key)) {
      if (keys.size >= 250) {
        showToast(t("JaIyFi", { count: 250 }), { kind: "error" });
        return null;
      }
      keys.add(key);
    }
    return { emojis: [...keys] };
  });
}

export async function loadPickerSettings(): Promise<void> {
  enqueue();
  await queue.pending;
}

export function moveFavoriteEmoji(key: string, target: string) {
  update("favoriteEmojis", ({ favoriteEmojis }) => {
    const emojis = [...favoriteKeys(favoriteEmojis?.emojis ?? [])];
    const from = emojis.indexOf(key), to = emojis.indexOf(target);
    if (from < 0 || to < 0 || from === to) return null;
    emojis.splice(from, 1);
    emojis.splice(to, 0, key);
    return { emojis };
  });
}

export function orderFavoriteEmojis(order: readonly string[]) {
  update("favoriteEmojis", ({ favoriteEmojis }) => {
    const keys = [...favoriteKeys(favoriteEmojis?.emojis ?? [])];
    const known = new Set(keys);
    const moved = new Set([...favoriteKeys([...order])].filter((key) => known.has(key)));
    const next = moved.values();
    const emojis = keys.map((key) => moved.has(key) ? next.next().value ?? key : key);
    return emojis.every((key, index) => key === keys[index]) ? null : { emojis };
  });
}

let partialStickerGuilds: Set<string> | undefined;
function noteStickerSnapshot({ id, stickers, data_mode, unavailable }: GatewayGuild) {
  if (!unavailable && data_mode !== "partial" && (Array.isArray(stickers) || stickers?.op === "full_sync" || stickers?.items != null)) {
    partialStickerGuilds?.delete(id);
  } else {
    partialStickerGuilds?.add(id);
  }
}
on<ReadyPayload>("READY", ({ guilds }) => {
  partialStickerGuilds = new Set();
  guilds.forEach(noteStickerSnapshot);
});
on("LOGOUT", () => { partialStickerGuilds = undefined; });
on<GatewayGuild>("GUILD_CREATE", noteStickerSnapshot);
on<{ guild_id: string }>("GUILD_STICKERS_UPDATE", ({ guild_id }) => { partialStickerGuilds?.delete(guild_id); });
on<GatewayGuild>("GUILD_DELETE", ({ id, unavailable }) => { if (!unavailable) partialStickerGuilds?.delete(id); });

export function toggleFavoriteSticker(id: string, desired?: boolean) {
  update("favoriteStickers", ({ favoriteStickers }) => {
    const ids = favoriteStickers?.stickerIds ?? [];
    const favorite = ids.includes(id);
    if (favorite === desired || !knownSticker(id)) return null;
    const prune = partialStickerGuilds?.size === 0 && useLurkingStore.getState().connected &&
      !useGuildStore.getState().unavailable.size && stickerCatalogComplete();
    const stickerIds = ids.filter((entry) => entry !== id && (!prune || knownSticker(entry) != null));
    if (!favorite) {
      if (stickerIds.length >= 250) {
        showToast(t("JaIyFi", { count: 250 }), { kind: "error" });
        return null;
      }
      stickerIds.push(id);
    }
    return { stickerIds };
  });
}

export function recordStickerUse(id: string) {
  const now = Date.now();
  update("stickerFrecency", ({ stickerFrecency }) => {
    const stickers = trackUse(stickerFrecency?.stickers ?? {}, id, now);
    const ids = Object.keys(stickers);
    if (ids.length > 100) {
      ids.sort((a, b) => Number(stickers[a].recentUses?.at(-1) ?? 0) - Number(stickers[b].recentUses?.at(-1) ?? 0));
      for (let i = 0; i < ids.length - 100; i++) delete stickers[ids[i]];
    }
    return { stickers };
  });
}

on<{ stickerIds: string[] }>("STICKER_TRACK_USAGE", ({ stickerIds }) => stickerIds.forEach(recordStickerUse));

export function recordSoundUse(id: string) {
  const now = Date.now();
  update("playedSoundFrecency", ({ playedSoundFrecency }) => ({
    playedSounds: trackUse(playedSoundFrecency?.playedSounds ?? {}, id, now),
  }));
}

export function toggleFavoriteSound(id: string, current: () => boolean) {
  update("favoriteSoundboardSounds", ({ favoriteSoundboardSounds }) => {
    if (!current()) return null;
    const { soundIds = [], orderedSoundIds } = favoriteSoundboardSounds ?? {};
    if (soundIds.includes(id)) return {
      soundIds: soundIds.filter((value) => value !== id),
      orderedSoundIds: orderedSoundIds?.filter((value) => value !== id) ?? [],
    };
    if (soundIds.length >= 250) {
      showToast(t("JaIyFi", { count: 250 }), { kind: "error" });
      return null;
    }
    return { ...favoriteSoundboardSounds, soundIds: [...soundIds, id] };
  });
}

export const useFirstFavoriteGifs = create(() => ({ added: 0 }));

export function editFavoriteGifs(edit: FavoriteGifEdit, current?: () => boolean): void {
  update("favoriteGifs", ({ favoriteGifs = {} }) => {
    if (current && !current()) return null;
    if (edit.kind !== "remove" && !(edit.kind === "add" && edit.categoryId == null) && !gifCategoriesEnabled()) return null;
    const next = applyFavoriteGifEdit(favoriteGifs, edit);
    if (next === "full") {
      showToast(t("YSDH9n"), { kind: "error" });
      return null;
    }
    if (next && edit.kind === "add" && Object.keys(next.gifs ?? {}).length <= 2) {
      useFirstFavoriteGifs.setState(({ added }) => ({ added: added + 1 }));
    }
    return next;
  });
}

interface RankedEmoji { emoji_id: string; emoji_rank: number }
const topByGuild = new Map<string, { expires: number; request: Promise<string[]> }>();

function topEmojis(guildId: string): Promise<string[]> {
  const cached = topByGuild.get(guildId);
  if (cached != null && cached.expires > Date.now()) return cached.request;
  const request = api<{ items: RankedEmoji[] }>("GET", `/guilds/${guildId}/top-emojis`)
    .then(({ items }) => items.sort((a, b) => a.emoji_rank - b.emoji_rank).map(({ emoji_id }) => surrogateToName(emoji_id) ?? emoji_id))
    .catch((error: unknown) => {
      if (topByGuild.get(guildId)?.request === request) topByGuild.delete(guildId);
      console.error("[emoji] top emoji load failed", error);
      return [];
    });
  topByGuild.set(guildId, { expires: Date.now() + 86_400_000, request });
  return request;
}

export function useTopEmojis(guildId: string | null | undefined) {
  const [top, setTop] = useState<{ guildId: string; keys: string[] }>();
  useEffect(() => {
    if (guildId == null) return;
    let live = true;
    void topEmojis(guildId).then((keys) => {
      if (live) setTop({ guildId, keys });
    });
    return () => { live = false; };
  }, [guildId]);
  return useMemo(() => top != null && top.guildId === guildId ? top.keys : [], [guildId, top]);
}
