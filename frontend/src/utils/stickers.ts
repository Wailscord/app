import type { Guild, Message } from "@/discord/types";

export function messageStickers(message: Pick<Message, "sticker_items" | "stickers">) {
  return message.sticker_items?.length ? message.sticker_items : message.stickers;
}

type StickerGuild = Pick<Guild, "features" | "premium_tier">;

export const StickerFormat = { PNG: 1, APNG: 2, LOTTIE: 3, GIF: 4 } as const;

export function stickerFormatFor(contentType: string) {
  switch (contentType) {
    case "image/png": return StickerFormat.PNG;
    case "image/apng": return StickerFormat.APNG;
    case "image/gif": return StickerFormat.GIF;
    case "application/json": return StickerFormat.LOTTIE;
  }
}

export function stickerLimits(guild: StickerGuild, flags = 0) {
  const expanded = guild.features.includes("MORE_STICKERS");
  const tier = expanded ? 3 : guild.premium_tier ?? 0;
  const slots = [5, 15, 30, expanded ? 120 : 60];
  const allowLottie = guild.features.includes("VERIFIED") || guild.features.includes("PARTNERED");
  const staff = (flags & 1) !== 0;
  return { tier, slots, capacity: slots[tier], allowLottie, maxBytes: (staff ? 1536 : 512) * 1024, fileSize: staff ? "1.5 MiB" : "512 KiB" };
}
