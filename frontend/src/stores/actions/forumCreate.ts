import { ChannelType, type Channel } from "@/discord/types";
import type { MessageKey } from "@/i18n";
import type { UploadedAttachment } from "@/platform/types";
import { MAX_FILES } from "@/views/forum/files";
import { GAME_INVITES, MAX_POST_TAGS, requiresTag } from "../forum";

export const GAME_DESCRIPTION_LIMIT = 120;
export const gameForum = (channel: Channel) => channel.type === ChannelType.GUILD_FORUM && !!((channel.flags ?? 0) & GAME_INVITES);
export const cleanTitle = (text: string) => text.replaceAll(/\r\n|[\r\n]/g, " ").slice(0, 100);

export function gamePostTitle(description: string) {
  return cleanTitle(description.trim().split("\n", 1)[0].slice(0, 100)).trim();
}

export function forumTagError(parent: Channel, ids: unknown, manage: boolean): MessageKey | undefined {
  if (!Array.isArray(ids) || ids.length > MAX_POST_TAGS) return "4P+Xgt";
  if (requiresTag(parent) && !ids.length) return "JQZ2Gv";
  for (const [index, id] of ids.entries()) {
    const tag = parent.available_tags?.find((item) => item.id === id);
    if (!tag || (tag.moderated && !manage)) return "/YzI63";
    if (ids.indexOf(id) !== index) return "4P+Xgt";
  }
}

export function validForumAttachments(parent: Channel, files: unknown): files is UploadedAttachment[] {
  if (!Array.isArray(files) || files.length > MAX_FILES) return false;
  for (const [index, file] of files.entries()) {
    if (typeof file?.id !== "string" || !/^\d+$/.test(file.id) || typeof file.filename !== "string" || !file.filename.trim() ||
        typeof file.uploaded_filename !== "string" || !file.uploaded_filename.trim() ||
        (file.original_content_type !== undefined && typeof file.original_content_type !== "string") ||
        (file.description !== undefined && typeof file.description !== "string") ||
        (file.is_spoiler !== undefined && typeof file.is_spoiler !== "boolean") ||
        (file.is_thumbnail !== undefined && typeof file.is_thumbnail !== "boolean")) return false;
    for (let i = 0; i < index; i++) {
      if (files[i].id === file.id || files[i].uploaded_filename === file.uploaded_filename) return false;
    }
    if (!file.is_thumbnail) continue;
    if (index !== 0 || parent.type !== ChannelType.GUILD_MEDIA || file.is_spoiler || file.filename.startsWith("SPOILER_")) return false;
    const type = file.original_content_type;
    if (type && type !== "application/octet-stream" ? !/^image\/(jpeg|png|gif|webp)$/i.test(type) :
        !/\.(jpe?g|png|gif|webp)$/i.test(file.filename)) return false;
  }
  return true;
}
