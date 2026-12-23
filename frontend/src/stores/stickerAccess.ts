import { hasNitroPerk } from "@/discord/nitroPerk";
import { ChannelType, type Channel, type Sticker, type StickerItem } from "@/discord/types";
import { applyHooks } from "@/extensions/hooks";
import { getLocale } from "@/i18n";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import type { StickerPack } from "./actions/composer";
import { getChannel, isMessageRequest, isPrivateChannel, isSystemDM, isThread } from "./channel";
import { canInteractInThread, canViewGuildContent, channelBarrier } from "./channelAccess";
import { getGuilds, getStickers, isJoinedGuild, isLurkingGuild } from "./guild";
import { canSendMessages } from "./guildVerification";
import { getMember } from "./member";
import { can } from "./permission";
import { isBlocked } from "./relationship";
import { getRolePreview } from "./rolePreview";
import { getCurrentUser, getCurrentUserId } from "./user";

let standard: { locale: string; items: Map<string, Sticker> } | undefined;

export function validSticker(item: StickerItem | null | undefined): item is StickerItem {
  return !!item && snowflake(item.id) && typeof item.name === "string" && !!item.name.trim() &&
    Number.isInteger(item.format_type) && item.format_type >= 1 && item.format_type <= 4;
}

export function indexStickerPacks(packs?: StickerPack[]) {
  if (!packs) {
    standard = undefined;
    return;
  }
  const items = new Map<string, Sticker>();
  for (const pack of packs) for (const sticker of pack.stickers) items.set(sticker.id, sticker);
  standard = { locale: getLocale(), items };
}

function standardSticker(id: string) {
  return standard?.locale === getLocale() ? standard.items.get(id) : undefined;
}

export function canBrowseGuildStickers(id: string) {
  const member = getMember(id, getCurrentUserId());
  return !!member && !member.pending && isJoinedGuild(id) && !isLurkingGuild(id) && !getRolePreview(id) && canViewGuildContent(id);
}

export function guildSticker(item: Sticker, guildId: string) {
  return validSticker(item) && item.type === 2 && item.guild_id === guildId && item.pack_id == null &&
    typeof item.tags === "string" && item.available !== false;
}

export function knownSticker(id: string) {
  const item = standardSticker(id);
  if (item) return item;
  for (const { id: guildId, stickers } of getGuilds()) {
    const sticker = stickers?.find((s) => s.id === id);
    if (sticker && guildSticker(sticker, guildId) && canBrowseGuildStickers(guildId)) return sticker;
  }
}

export function canPostExpression(channel: Channel | undefined): channel is Channel {
  if (!channel || !getCurrentUserId() || channelBarrier(channel, channel.guild_id ?? null) ||
    getRolePreview(channel.guild_id) || isLurkingGuild(channel.guild_id) || isMessageRequest(channel) || isSystemDM(channel)) return false;
  if (!isPrivateChannel(channel)) return canSendMessages(channel) && canInteractInThread(channel) &&
    (!isThread(channel) || can(Permissions.SEND_MESSAGES_IN_THREADS, channel));
  return channel.type !== ChannelType.DM || !isBlocked(channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id ?? "");
}

export type StickerAvailability = "ready" | "nitro" | "unavailable";

export function stickerSourceAccess(channel: Channel, source: string): StickerAvailability {
  if (!canBrowseGuildStickers(source)) return "unavailable";
  if (source === channel.guild_id) return "ready";
  if (channel.guild_id && !can(Permissions.USE_EXTERNAL_STICKERS, channel)) return "unavailable";
  return hasNitroPerk(getCurrentUser(), 3) ? "ready" : "nitro";
}

export function stickerAvailability(channelId: string, sticker: StickerItem): StickerAvailability {
  const channel = getChannel(channelId);
  if (!canPostExpression(channel) || !validSticker(sticker)) return "unavailable";
  const item: StickerItem & Partial<Pick<Sticker, "type" | "available" | "guild_id" | "pack_id">> = sticker;
  if (item.type === 1 && item.available !== false && item === standardSticker(item.id)) return "ready";
  const source = item.guild_id;
  if (!source || item.type !== 2 || item.available === false || item.pack_id != null ||
    !getStickers(source).some((live) => live === item && guildSticker(live, source))) return "unavailable";
  return stickerSourceAccess(channel, source);
}

export function stickerText(channelId: string, sticker: StickerItem): string | undefined {
  return stickerAvailability(channelId, sticker) === "nitro" ? applyHooks("sticker.text", undefined, { channelId, sticker }) : undefined;
}

export function canSendSticker(channelId: string, sticker: StickerItem) {
  return stickerAvailability(channelId, sticker) === "ready";
}
