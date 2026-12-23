import type { Sticker, StickerItem } from "@/discord/types";
import { fetchStickerPacks, readStickerPack, type StickerPack } from "@/stores/actions/composer";
import { validSticker } from "@/stores/stickerAccess";
import { api } from "@/stores/actions/messages";
import { getGuild, getGuilds, isJoinedGuild } from "@/stores/guild";
import { snowflake } from "@/utils/snowflake";
import { readEmojiSource } from "../emojiSource";

interface StickerGuild {
  id: string;
  name: string;
  icon?: string;
  discoverable: boolean;
  online?: number;
  stickers: StickerItem[];
}

export type StickerSource =
  | { type: "pack"; pack: StickerPack; listed: boolean }
  | { type: "guild"; guild: StickerGuild };

function guildSource(id: string, stickerId: string, guild: { stickers?: Sticker[] } | null): StickerSource | null {
  const source = readEmojiSource({ type: "GUILD", guild });
  if (source?.type !== "GUILD" || source.id !== id || (!source.discoverable && !isJoinedGuild(id))) return null;
  const stickers: StickerItem[] = [];
  if (source.discoverable && !isJoinedGuild(id) && Array.isArray(guild?.stickers)) {
    const seen = new Set([stickerId]);
    for (const item of guild.stickers.slice(0, 13)) {
      if (!validSticker(item) || seen.has(item.id) || item.available === false || item.pack_id != null ||
          (item.guild_id != null && item.guild_id !== id) || (item.type != null && item.type !== 2)) continue;
      seen.add(item.id);
      stickers.push(item);
      if (stickers.length === 12) break;
    }
  }
  return { type: "guild", guild: { ...source, stickers } };
}

export async function lookupStickerSource(id: string, signal: AbortSignal, current: () => boolean): Promise<StickerSource | null> {
  const active = () => !signal.aborted && current();
  if (!snowflake(id) || !active()) return null;
  const local = getGuilds().find((guild) => guild.stickers?.some((item) => item.id === id));
  const item = local ? undefined : await api<Sticker>("GET", `/stickers/${id}`, undefined, undefined, undefined, signal);
  if (!active()) return null;
  if (!local && (!validSticker(item) || item.id !== id)) return null;
  if (item?.type === 1 && snowflake(item.pack_id) && item.guild_id == null) {
    const packId = item.pack_id;
    const packs = await fetchStickerPacks();
    if (!active()) return null;
    const catalog = packs.find((pack) => pack.id === packId);
    const pack = catalog ?? readStickerPack(await api<StickerPack>("GET", `/sticker-packs/${packId}`, undefined, undefined, undefined, signal));
    if (!active() || pack?.id !== packId) return null;
    const member = pack.stickers.find((sticker) => sticker.id === id);
    if (!member) return null;
    return { type: "pack", pack, listed: !!catalog && member.available !== false && item.available !== false };
  }
  const guildId = local?.id ?? (item?.type === 2 && item.pack_id == null ? item.guild_id : undefined);
  if (!snowflake(guildId)) return null;
  const joined = isJoinedGuild(guildId) ? getGuild(guildId) : undefined;
  if (joined && !joined.features.includes("DISCOVERABLE")) return guildSource(guildId, id, joined);
  const guild = await api<{ stickers?: Sticker[] }>("GET", `/stickers/${id}/guild`, undefined, undefined, undefined, signal).catch(() => null);
  if (!active()) return null;
  return guildSource(guildId, id, guild) ?? (joined && isJoinedGuild(guildId) ? guildSource(guildId, id, joined) : null);
}
