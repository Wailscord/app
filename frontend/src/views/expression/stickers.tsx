import { useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import type { Sticker } from "@/discord/types";
import { useHasHook, useHookRevision } from "@/extensions/hooks";
import { t, useLocale } from "@/i18n";
import { nameToSurrogate, surrogateToName } from "@/markdown/emoji";
import { fetchStickerPacks, type StickerPack } from "@/stores/actions/composer";
import { orderedFolders } from "@/stores/actions/guildFolderOrder";
import { getChannel, useChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { getGuild, getGuilds, useGuildStore } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { can } from "@/stores/permission";
import { useRelationshipStore } from "@/stores/relationship";
import { canPostExpression, guildSticker, stickerSourceAccess, stickerText } from "@/stores/stickerAccess";
import { useUserStore } from "@/stores/user";
import { getGuildFolders, getGuildPositions, useUserSettingsStore } from "@/stores/userSettings";
import { Permissions } from "@/utils/permissions";
import { frecencyScore, frecencyValue, type FrecencyEntry } from "@/utils/frecency";
import { usePickerSettings } from "./pickerSettings";
import { StickerImage } from "./StickerImage";

export interface StickerSection extends StickerPack {
  kind: "guild" | "pack" | "recent" | "favorite" | "search";
  locked?: boolean;
}

interface Selection {
  sticker: Sticker;
  section: StickerSection;
}

type History = Record<string, FrecencyEntry>;
const empty: StickerSection[] = [];

function useCatalog(enabled: boolean) {
  const session = useUserStore((s) => enabled ? s.authSession : null);
  const account = useUserStore((s) => enabled ? s.currentUserId : null);
  const generation = useLurkingStore((s) => enabled && s.connected ? s.generation : null);
  const locale = useLocale();
  const [attempt, setAttempt] = useState(0);
  const scope = useMemo(() => account && generation != null ? { session, account, generation, locale, attempt } : null,
    [session, account, generation, locale, attempt]);
  const [catalog, setCatalog] = useState<{ scope: typeof scope; packs: StickerPack[]; failed?: boolean }>();
  useEffect(() => {
    if (!scope) return;
    let live = true;
    void fetchStickerPacks().then((packs) => { if (live) setCatalog({ scope, packs }); }, (err: unknown) => {
      if (live && !(err instanceof DOMException && err.name === "AbortError")) setCatalog({ scope, packs: [], failed: true });
    });
    return () => { live = false; };
  }, [scope]);
  const active = catalog?.scope === scope ? catalog : undefined;
  return { packs: active?.packs, loading: !!scope && !active, failed: active?.failed, retry: () => setAttempt((n) => n + 1) };
}

function useGuildSections(channelId: string, enabled: boolean, searching: boolean) {
  const channel = useChannel(enabled ? channelId : undefined);
  const home = channel?.guild_id;
  const others = useAccess(() => !!channel && (searching || !home || can(Permissions.USE_EXTERNAL_EMOJIS, channel)));
  const guilds = useGuildStore(() => enabled ? getGuilds() : null);
  const order = useUserSettingsStore((s) => enabled && others ? s.settings.guildFolders : null);
  const ids = useMemo(() => {
    const result = home ? [home] : [];
    if (guilds && others) for (const folder of orderedFolders(guilds.map((g) => g.id), getGuildFolders(), getGuildPositions())) {
      for (const id of folder.guildIds) if (id !== home) result.push(id);
    }
    return result;
  }, [guilds, home, order, others]);
  const states = useShallow(() => channel ? ids.map((id) => stickerSourceAccess(channel, id)) : []);
  const access = useAccess(() => states(undefined));
  return useMemo(() => {
    if (!channel || !guilds) return empty;
    const sections: StickerSection[] = [];
    for (const [i, id] of ids.entries()) {
      const guild = getGuild(id);
      if (!guild || access[i] === "unavailable") continue;
      const stickers = guild.stickers?.filter((s) => guildSticker(s, id));
      if (stickers?.length) sections.push({ kind: "guild", id, name: guild.name, stickers, locked: access[i] === "nitro" });
    }
    return sections;
  }, [ids, access, guilds, channel]);
}

function useInventory(channelId: string, enabled: boolean, searching: boolean) {
  const active = () => enabled && canPostExpression(getChannel(channelId));
  useRelationshipStore(active);
  const visible = useAccess(active);
  const { packs, ...status } = useCatalog(visible);
  const guilds = useGuildSections(channelId, visible, searching);
  const inventory = useMemo(() => {
    if (!packs) return guilds;
    const sections = guilds.slice();
    for (const pack of packs) {
      const stickers = pack.stickers.filter((s) => s.available !== false);
      if (stickers.length) sections.push({ ...pack, stickers, kind: "pack" });
    }
    return sections;
  }, [packs, guilds]);
  return { inventory, ...status };
}

function match(text: string, query: string, substring = true) {
  const value = text.trim().toLocaleLowerCase();
  return value === query ? 10 : value.startsWith(query) ? 7 : substring && value.includes(query) ? 5 : 0;
}

export function searchStickers(sections: readonly StickerSection[], query: string, history?: History, locked = false): Selection[] {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return [];
  const matches: (Selection & { score: number })[] = [];
  const emoji = nameToSurrogate(q);
  const now = Date.now();
  for (const section of sections) {
    if (section.locked && !locked) continue;
    const source = match(section.name, q) * 8;
    for (const sticker of section.stickers) {
      let score = Math.max(source, match(sticker.name, q) * 11);
      if (sticker.type === 2) {
        const tag = sticker.tags.trim().toLocaleLowerCase();
        score = Math.max(score, match(tag, q, false));
        if (tag && (nameToSurrogate(tag) === q || (emoji && (emoji === tag || emoji === nameToSurrogate(tag))))) score = Math.max(score, 60);
        else if (tag && !score) {
          const alias = surrogateToName(tag);
          if (alias) score = match(alias, q, false) * 6;
        }
      }
      if (!score) continue;
      const usage = history?.[sticker.id];
      if (usage) score *= frecencyScore(usage, now) / 100;
      if (score > 0) matches.push({ sticker, section, score });
    }
  }
  return matches.sort((a, b) => b.score - a.score);
}

export function useStickerSections(channelId: string, query: string | null): StickerPack[] {
  const { inventory } = useInventory(channelId, !!query, true);
  const history = usePickerSettings(!!query).stickerFrecency?.stickers;
  return useMemo(() => {
    if (!query) return empty;
    const groups: StickerPack[] = [];
    for (const { sticker, section } of searchStickers(inventory, query, history)) {
      const last = groups.at(-1);
      if (last?.id === section.id) last.stickers.push(sticker);
      else groups.push({ id: section.id, name: section.name, stickers: [sticker] });
    }
    return groups;
  }, [inventory, query, history]);
}

function recentStickers(index: Map<string, Selection>, history?: History) {
  if (!history) return [];
  const now = Date.now();
  return Object.entries(history).flatMap(([id, entry]) => {
    const item = index.get(id);
    const rank = item && frecencyValue(entry, now);
    return item && rank ? [{ sticker: item.sticker, rank }] : [];
  }).sort((a, b) => b.rank - a.rank).slice(0, 20).map(({ sticker }) => sticker);
}

function searchSections(hits: Selection[]): StickerSection[] {
  const ready: Sticker[] = [];
  const locked: Sticker[] = [];
  for (const { sticker, section } of hits) (section.locked ? locked : ready).push(sticker);
  const groups: StickerSection[] = [];
  if (ready.length) groups.push({ id: "SEARCH_RESULTS", name: t("R5nQkS"), kind: "search", stickers: ready });
  if (locked.length) groups.push({ id: "sticker-search-nitro", name: t("pAF6xE"), kind: "search", stickers: locked, locked: true });
  return groups;
}

function useUnlockedSections(channelId: string, sections: StickerSection[], asText: boolean) {
  const unlocking = useHasHook("sticker.text") && asText;
  const revision = useHookRevision();
  return useMemo(() => unlocking ? sections.map((section) => section.locked && section.stickers.every((item) => stickerText(channelId, item) !== undefined)
    ? { ...section, locked: false } : section) : sections, [channelId, sections, unlocking, revision]);
}

export function useStickerPicker(channelId: string, query: string, favorites: string[], history?: History, emptyGuild?: string, asText = false) {
  const { inventory: found, ...status } = useInventory(channelId, true, !!query);
  const inventory = useUnlockedSections(channelId, found, asText);
  const index = useMemo(() => {
    const result = new Map<string, Selection>();
    for (const section of inventory) for (const sticker of section.stickers) result.set(sticker.id, { section, sticker });
    return result;
  }, [inventory]);
  const results = useMemo(() => query ? searchSections(searchStickers(inventory, query, history, true)) : undefined, [query, inventory, history]);
  const rail = useMemo(() => {
    const result: StickerSection[] = [];
    const saved: Sticker[] = [];
    for (const id of favorites) {
      const item = index.get(id);
      if (item) saved.push(item.sticker);
    }
    if (saved.length) result.push({ kind: "favorite", id: "FAVORITE", name: t("y3LQCG"), stickers: saved });
    const recent = recentStickers(index, history);
    if (recent.length) result.push({ kind: "recent", id: "RECENT", name: t("6hjpXW"), stickers: recent });
    const guild = getGuild(emptyGuild);
    if (guild && !inventory.some((s) => s.id === guild.id)) result.push({ kind: "guild", id: guild.id, name: guild.name, stickers: [] });
    return result.concat(inventory);
  }, [inventory, index, history, favorites, emptyGuild]);
  return { ...status, index, rail, sections: results ?? rail };
}

export function StickerPreview({ sticker, size }: { sticker: Sticker; size: number }) {
  return <StickerImage sticker={sticker} size={size} play={false} />;
}
