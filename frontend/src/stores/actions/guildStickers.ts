import type { Sticker } from "@/discord/types";
import { t } from "@/i18n";
import { DiscordService } from "@/platform/native";
import type { UploadStickerInput } from "@/platform/types";
import { stickerLimits } from "@/utils/stickers";
import { emit } from "../dispatcher";
import { getStickers } from "../guild";
import { expressionAccess } from "./guildExpressions";
import { api, responseInSession } from "./messages";

type StickerFields = Pick<UploadStickerInput, "name" | "tags" | "description">;

export function validStickerFields({ name, tags, description }: StickerFields) {
  return name.trim().length >= 2 && name.length <= 30 && tags.trim() !== "" &&
    (!description || (description.trim().length >= 2 && description.length <= 100));
}

export function getGuildStickerAccess(guildId: string) {
  const access = expressionAccess(guildId);
  if (!access) return null;
  const { guild, me } = access;
  const limits = stickerLimits(guild, me.flags);
  const stickers = getStickers(guildId);
  return {
    ...limits, stickers, accountId: me.id,
    canUpload: access.canUpload && stickers.length < limits.capacity,
    canEdit: (sticker: Sticker) => access.canEdit(sticker.user?.id ?? sticker.user_id),
  };
}

function editableSticker(guildId: string, id: string) {
  const access = getGuildStickerAccess(guildId);
  const sticker = access?.stickers.find((s) => s.id === id);
  if (!sticker || !access?.canEdit(sticker)) throw new Error(t("RW4lJz"));
  return sticker;
}

function publish(guildId: string, stickers: Sticker[]) {
  emit("GUILD_STICKERS_UPDATE", { guild_id: guildId, stickers });
}

function validResponse(s: Sticker, guildId: string) {
  return !!s?.id && !!s.name && typeof s.tags === "string" && (s.guild_id == null || s.guild_id === guildId);
}

export async function fetchGuildStickers(guildId: string) {
  const access = getGuildStickerAccess(guildId);
  if (!access) throw new Error(t("RW4lJz"));
  const stickers = await api<Sticker[]>("GET", `/guilds/${guildId}/stickers`);
  if (!Array.isArray(stickers) || stickers.some((s) => !validResponse(s, guildId))) throw new Error(t("4sILBU"));
  if (getGuildStickerAccess(guildId)?.stickers === access.stickers) publish(guildId, stickers);
}

export async function createGuildSticker(guildId: string, input: UploadStickerInput) {
  const access = getGuildStickerAccess(guildId);
  if (!access?.canUpload) throw new Error(t("RW4lJz"));
  if (!validStickerFields(input)) throw new Error(t("/WIYNX"));
  if (!access.allowLottie && input.file.contentType === "application/json") throw new Error(t("RNNjy6"));
  const { body } = await responseInSession(DiscordService.uploadSticker(access.accountId, guildId, input));
  if (!validResponse(body, guildId)) throw new Error(t("4sILBU"));
  const current = getGuildStickerAccess(guildId);
  if (!current || current.accountId !== access.accountId) return;
  const existing = current.stickers.find((s) => s.id === body.id);
  if (!existing) publish(guildId, [...current.stickers, { ...body, user_id: access.accountId }]);
  else if (!existing.user && !existing.user_id) {
    publish(guildId, current.stickers.map((s) => s === existing ? { ...s, user_id: access.accountId } : s));
  }
}

export async function editGuildSticker(guildId: string, id: string, fields: StickerFields) {
  const previous = editableSticker(guildId, id);
  if (!validStickerFields(fields)) throw new Error(t("/WIYNX"));
  const { name, tags, description } = fields;
  const saved = await api<Sticker>("PATCH", `/guilds/${guildId}/stickers/${id}`, { name, tags, description });
  if (!validResponse(saved, guildId) || saved.id !== id) throw new Error(t("4sILBU"));
  const stickers = getGuildStickerAccess(guildId)?.stickers;
  const current = stickers?.find((s) => s.id === id);
  if (!stickers || !current || current.name !== previous.name || current.tags !== previous.tags || current.description !== previous.description) return;
  publish(guildId, stickers.map((s) => s === current ? { ...s, name: saved.name, tags: saved.tags, description: saved.description } : s));
}

export async function deleteGuildSticker(guildId: string, id: string) {
  editableSticker(guildId, id);
  await api<void>("DELETE", `/guilds/${guildId}/stickers/${id}`);
  const stickers = getStickers(guildId);
  if (stickers.some((s) => s.id === id)) publish(guildId, stickers.filter((s) => s.id !== id));
}
