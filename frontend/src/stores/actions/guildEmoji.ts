import type { Emoji, Guild } from "@/discord/types";
import { announce } from "@/components/common/announce";
import { t } from "@/i18n";
import { toBase64 } from "@/views/composer/toBase64";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { expressionAccess } from "./guildExpressions";
import { DiscordAPIError, api } from "./messages";

export const EMOJI_MAX_KB = 256;
export const EMOJI_MIME_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"];

export type EmojiUploadFailure = "size" | "type" | "resize" | "rate" | "slots" | "animatedSlots";

class EmojiFileError extends Error {
  constructor(readonly kind: EmojiUploadFailure, message: string, options?: ErrorOptions) { super(message, options); }
}

export function emojiUploadFailure(error: unknown): EmojiUploadFailure | undefined {
  if (error instanceof EmojiFileError) return error.kind;
  if (!(error instanceof DiscordAPIError)) return;
  if (error.status === 429) return "rate";
  switch (error.code) {
    case 30008: return "slots";
    case 30018: return "animatedSlots";
    case 50045: return "size";
    case 50138: return "resize";
  }
}

export function emojiSlots(guild: Guild) {
  const { additional_emoji_slots: extra = 0 } = (guild.premium_features ?? {}) as { additional_emoji_slots?: number };
  return Math.max(guild.features.includes("MORE_EMOJI") ? 200 : 50, 50 + extra);
}

export function emojiAlias(value: string) {
  return value.replaceAll(/\W/g, "").slice(0, 32).padEnd(2, "_");
}

export function emojiNameError(name: string) {
  if (name.length < 2 || name.length > 32) return t("ONSqYd", { min: 2, max: 32 });
  return /^\w+$/.test(name) ? undefined : t("8Vr5Qd");
}

export function getGuildEmojiAccess(guildId: string) {
  const access = expressionAccess(guildId);
  if (!access) return null;
  return {
    emojis: access.guild.emojis,
    canUpload: access.canUpload,
    canEdit: (emoji: Emoji) => !!emoji.id && !emoji.managed && access.canEdit(emoji.user?.id),
  };
}

function editableEmoji(guildId: string, id: string) {
  const access = getGuildEmojiAccess(guildId);
  const emoji = access?.emojis.find((e) => e.id === id);
  if (!emoji || !access?.canEdit(emoji)) throw new Error(t("RW4lJz"));
  return emoji;
}

function publish(guildId: string, emojis: Emoji[]) {
  emit("GUILD_EMOJIS_UPDATE", { guild_id: guildId, emojis });
}

export async function fetchGuildEmojis(guildId: string) {
  const access = getGuildEmojiAccess(guildId);
  if (!access) throw new Error(t("RW4lJz"));
  const emojis = await api<Emoji[]>("GET", `/guilds/${guildId}/emojis`);
  if (!Array.isArray(emojis) || emojis.some((emoji) => typeof emoji?.id !== "string")) throw new Error(t("4sILBU"));
  if (getGuildEmojiAccess(guildId)?.emojis === access.emojis) publish(guildId, emojis);
}

const imageBytes = (url: string) => Math.floor((url.length - url.indexOf(",") - 1) * 3 / 4);

function shrink(image: HTMLImageElement) {
  const scale = Math.min(1, 128 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}

export async function readEmoji(file: File) {
  if (!file.size) throw new Error(t("vBtxEK"));
  const extension = file.name.split(".").at(-1)?.toLowerCase();
  const type = file.type || `image/${extension === "jpg" ? "jpeg" : extension}`;
  if (!EMOJI_MIME_TYPES.includes(type)) throw new EmojiFileError("type", t("azO1Pe"));
  const tooBig = () => new EmojiFileError("size", t("9xM4Xr", { maxSize: EMOJI_MAX_KB }));
  const limit = EMOJI_MAX_KB * 1024, large = file.size > limit;
  if (large && (type === "image/gif" || type === "image/webp" || type === "image/avif")) throw tooBig();
  const image = new Image();
  image.src = `data:${type};base64,${await toBase64(file)}`;
  await image.decode().catch((cause: unknown) => { throw new EmojiFileError("type", t("+ITMYX"), { cause }); });
  if (!large) return image.src;
  const small = shrink(image);
  if (imageBytes(small) > limit) throw tooBig();
  return small;
}

export function validateEmojiUpload(name: string, image: string) {
  const error = emojiNameError(name);
  if (error) throw new Error(error);
  const prefix = /^data:([^;]+);base64,/.exec(image);
  if (!prefix || !EMOJI_MIME_TYPES.includes(prefix[1])) throw new Error(t("azO1Pe"));
  const length = image.length - prefix[0].length;
  if (!length || length % 4) throw new Error(t("azO1Pe"));
  const bytes = length / 4 * 3 - (image.endsWith("==") ? 2 : image.endsWith("=") ? 1 : 0);
  if (bytes > EMOJI_MAX_KB * 1024) throw new Error(t("9xM4Xr", { maxSize: EMOJI_MAX_KB }));
}

export async function createGuildEmoji(guildId: string, name: string, image: string) {
  if (!getGuildEmojiAccess(guildId)?.canUpload) throw new Error(t("RW4lJz"));
  validateEmojiUpload(name, image);
  const emoji = await api<Emoji>("POST", `/guilds/${guildId}/emojis`, { name, image });
  if (!emoji?.id || !emoji.name) throw new Error(t("4sILBU"));
  const emojis = getGuild(guildId)?.emojis;
  if (emojis && !emojis.some((e) => e.id === emoji.id)) publish(guildId, [...emojis, emoji]);
  return emoji.id;
}

export async function renameGuildEmoji(guildId: string, id: string, name: string) {
  const previous = editableEmoji(guildId, id);
  const error = emojiNameError(name);
  if (error) throw new Error(error);
  if (name === previous.name) return;
  const saved = await api<Emoji>("PATCH", `/guilds/${guildId}/emojis/${id}`, { name });
  if (saved?.id !== id || !saved.name) throw new Error(t("4sILBU"));
  const emojis = getGuild(guildId)?.emojis;
  const current = emojis?.find((e) => e.id === id);
  if (emojis && current && current.name === previous.name) {
    publish(guildId, emojis.map((e) => e === current ? { ...e, name: saved.name } : e));
  }
}

export async function deleteGuildEmoji(guildId: string, id: string, replacedBy?: string) {
  editableEmoji(guildId, id);
  await api<void>("DELETE", `/guilds/${guildId}/emojis/${id}`, replacedBy ? { replaced_by: replacedBy } : undefined);
  announce(t("L3UUha"));
  const emojis = getGuild(guildId)?.emojis;
  if (emojis?.some((e) => e.id === id)) publish(guildId, emojis.filter((e) => e.id !== id));
}
