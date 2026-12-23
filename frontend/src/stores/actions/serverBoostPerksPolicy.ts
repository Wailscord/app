import type { Guild } from "@/discord/types";
import { animatedImage } from "@/utils/imageType";
import { validProfileMedia } from "./serverProfileData";

export const vanityLimit = 25;
export const boostImages = ["banner", "splash"] as const;
export type BoostImage = typeof boostImages[number];

export function validVanityCode(value: unknown): value is string {
  return typeof value === "string" && value.length <= vanityLimit && !/[^a-zA-Z0-9-]/.test(value);
}

export function canChangeBoostImage(guild: Guild, field: BoostImage, value: unknown) {
  if (field === "splash") return guild.features.includes("INVITE_SPLASH");
  return guild.features.includes("BANNER") && (typeof value !== "string" || !animatedImage(value) || guild.features.includes("ANIMATED_BANNER"));
}

export function validBoostImage(value: unknown): value is string | null {
  if (value === null) return true;
  if (typeof value !== "string" || !validProfileMedia(value, undefined)) return false;
  const payload = value.indexOf(",") + 1;
  const header = atob(value.slice(payload, payload + 16));
  if (value.startsWith("data:image/gif;")) return header.startsWith("GIF87a") || header.startsWith("GIF89a");
  if (value.startsWith("data:image/png;")) return header.startsWith("\x89PNG\r\n\x1a\n");
  if (value.startsWith("data:image/jpeg;")) return header.startsWith("\xff\xd8\xff");
  if (value.startsWith("data:image/webp;")) return header.startsWith("RIFF") && header.endsWith("WEBP");
  return header.slice(4, 8) === "ftyp";
}
