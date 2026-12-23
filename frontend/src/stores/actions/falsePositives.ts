import { defineStore, touch, type Versioned } from "../core";
import { on } from "../dispatcher";
import { timestampFromId } from "@/utils/snowflake";
import { api } from "./messages";

interface Refused { attachments: { id: string; filename: string }[]; reported: boolean }
const useRefusedMedia = defineStore<Versioned & { messages: Map<string, Refused> }>(() => ({ v: 0, messages: new Map() }));

export function rememberRefusedMedia(messageId: string, attachments: unknown) {
  if (!Array.isArray(attachments)) return;
  const files = attachments.flatMap((file: { id?: unknown; filename?: unknown }) => typeof file?.id === "string" && typeof file.filename === "string"
    ? [{ id: file.id, filename: file.filename }] : []);
  if (!files.length) return;
  useRefusedMedia.getState().messages.set(messageId, { attachments: files, reported: false });
  touch(useRefusedMedia);
}
on("READY", () => { useRefusedMedia.getState().messages.clear(); touch(useRefusedMedia); });

const reportWindow = 14 * 86_400_000;

export function canReportRefusedMedia(messageId: string) {
  const { messages } = useRefusedMedia.getState();
  const refused = messages.get(messageId);
  if (!refused || refused.reported) return false;
  if (Date.now() - timestampFromId(messageId) < reportWindow) return true;
  messages.set(messageId, { ...refused, reported: true });
  touch(useRefusedMedia);
  return false;
}

export const useSenderFalsePositive = (messageId: string) => useRefusedMedia((state) => state.messages.get(messageId));

export function reportFalsePositive(channelId: string, messageId: string, attachmentIds: string[], embedIds: string[]) {
  return api<void>("POST", "/attachments/report-false-positive", { channel_id: channelId, message_id: messageId, attachment_ids: attachmentIds, embed_ids: embedIds });
}

export async function reportSenderFalsePositive(channelId: string, messageId: string) {
  const { messages } = useRefusedMedia.getState();
  const refused = messages.get(messageId);
  if (!refused || refused.reported) return;
  await api("POST", "/attachments/sender-report-false-positive", { channel_id: channelId, message_id: messageId,
    attachment_ids: refused.attachments.map(({ id }) => id), filenames: refused.attachments.map(({ filename }) => filename) });
  if (messages.get(messageId) !== refused) return;
  messages.set(messageId, { ...refused, reported: true });
  touch(useRefusedMedia);
}
