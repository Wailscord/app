import type { Attachment } from "@/discord/types";
import { t } from "@/i18n";
import type { UploadedAttachment } from "@/platform/types";
import { emit, getChannel, getCurrentUserId, getMessage, isActiveThread, isArchivedThread, type ClientMessage } from "@/stores";
import { api } from "@/stores/actions/messages";
import { archiveThread } from "@/stores/actions/channels";
import { canReadHistory } from "@/stores/channelAccess";
import { AttachmentFlags, hasFlag, MessageFlags } from "../constants";
import { canMarkMessageUnread } from "./actions";

export function canEditAttachments(message: ClientMessage) {
  return message.author.id === getCurrentUserId() && !message.poll && !message.message_snapshots?.length &&
    !((message.flags ?? 0) & (MessageFlags.IS_COMPONENTS_V2 | MessageFlags.IS_VOICE_MESSAGE | MessageFlags.HAS_SNAPSHOT)) &&
    canMarkMessageUnread(message) && canReadHistory(getChannel(message.channel_id));
}

export function canRemoveAttachment(message: ClientMessage, file: Attachment) {
  return !!message.content || message.attachments.some((other) => other.id !== file.id && !hasFlag(other.flags, AttachmentFlags.IS_THUMBNAIL));
}

export function attachmentTarget(original: ClientMessage, file: Attachment) {
  const message = getMessage(original.channel_id, original.id);
  if (!message || original.author.id !== message.author.id || !canEditAttachments(message)) return;
  const current = message.attachments.find((item) => item.id === file.id);
  if (current && !hasFlag(current.flags, AttachmentFlags.IS_THUMBNAIL) && current.url === file.url &&
      current.filename === file.filename && current.flags === file.flags && current.description === file.description) return message;
}

export async function addAttachments(original: ClientMessage, files: UploadedAttachment[]) {
  const { channel_id, id } = original;
  function target() {
    const message = getMessage(channel_id, id);
    if (!message || message.author.id !== original.author.id || !canEditAttachments(message)) throw new Error(t("zl4Weq"));
    return message;
  }
  const channel = getChannel(channel_id);
  target();
  if (channel && isArchivedThread(channel)) await archiveThread(channel, false);
  const message = target();
  const updated = await api<ClientMessage>("PATCH", `/channels/${channel_id}/messages/${id}`, {
    attachments: [...message.attachments.map((file) => ({ id: file.id })), ...files],
  });
  if (getMessage(channel_id, id)?.attachments !== message.attachments) return;
  emit("MESSAGE_UPDATE", { channel_id, id, attachments: updated.attachments, edited_timestamp: updated.edited_timestamp });
}

type FileEdit = { description: string; spoiler: boolean };
const pending = new Set<string>();

export async function patchAttachment(original: ClientMessage, file: Attachment, edit: FileEdit | null) {
  const { channel_id, id } = original;
  function target() {
    const message = attachmentTarget(original, file);
    if (!message || (!edit && !canRemoveAttachment(message, file))) throw new Error(t("zl4Weq"));
    return message;
  }
  if (pending.has(id)) throw new Error(t("+c5sxg"));
  let message = target();
  const channel = getChannel(channel_id);
  if (!channel) throw new Error(t("U8Rr2l"));
  if (edit && (edit.description.length > 1024 || (!edit.spoiler && file.filename.startsWith("SPOILER_")))) throw new Error(t("zl4Weq"));
  pending.add(id);
  try {
    if (isArchivedThread(channel)) {
      await archiveThread(channel, false);
      if (!isActiveThread(channel)) throw new Error(t("zl4Weq"));
      message = target();
    }
    const attachments: { id: string; description?: string; is_spoiler?: boolean }[] = [];
    for (const item of message.attachments) {
      if (item.id !== file.id) attachments.push({ id: item.id });
      else if (edit) attachments.push({ id: file.id, description: edit.description, is_spoiler: edit.spoiler });
    }
    const updated = await api<ClientMessage>("PATCH", `/channels/${channel_id}/messages/${id}`, { attachments });
    const latest = getMessage(channel_id, id);
    if (latest?.attachments !== message.attachments) return;
    emit("MESSAGE_UPDATE", { channel_id, id, attachments: updated.attachments,
      edited_timestamp: latest.edited_timestamp === message.edited_timestamp ? updated.edited_timestamp : latest.edited_timestamp });
  } finally {
    pending.delete(id);
  }
}
