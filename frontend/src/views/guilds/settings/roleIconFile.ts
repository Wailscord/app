import { ROLE_ICON_BYTES } from "@/discord/roleIcons";
import { t } from "@/i18n";
import { getEmojis } from "@/stores/guild";
import { emojiURL } from "@/utils/cdn";
import { decodable, detectImageType } from "@/utils/imageType";
import { snowflake } from "@/utils/snowflake";
import { toBase64 } from "@/views/composer/toBase64";

export async function readRoleImage(file: File) {
  if (file.size > ROLE_ICON_BYTES) throw new Error(t("HFyKsa"));
  const type = await detectImageType(file);
  if (type !== "image/jpeg" && type !== "image/png") throw new Error(t("mz++Qq"));
  return decodable(`data:${type};base64,${await toBase64(file)}`);
}

export async function roleEmojiImage(guildId: string, id: string, signal: AbortSignal) {
  const emoji = getEmojis(guildId).find((e) => e.id === id && e.available !== false);
  if (!emoji || !snowflake(id)) throw new Error(t("RW4lJz"));
  const image = new Image();
  image.src = emojiURL(id, false, 48, true);
  await image.decode();
  signal.throwIfAborted();
  if (!getEmojis(guildId).includes(emoji) || emoji.available === false) throw new Error(t("RW4lJz"));
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 128 / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error(t("+ITMYX"));
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}
