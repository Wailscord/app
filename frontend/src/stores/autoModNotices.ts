import { create } from "zustand";
import { t } from "@/i18n";
import { getChannel, isForumLike, isThread } from "./channel";
import { on } from "./dispatcher";

export interface AutoModNotice { text: string; edit: boolean }

export const useAutoModNotices = create<Record<string, AutoModNotice | undefined>>(() => ({}));

export const isAutoModBlock = (code: number | undefined) => code === 200000 || code === 200001 || code === 200002;

export function autoModText(channelId: string, error: { code?: number; message?: string }, edit = false): string {
  if (error.message) return error.message;
  const channel = getChannel(channelId);
  if (channel && isThread(channel)) return t("DVdG9E");
  if (channel && isForumLike(channel) && !edit) return t("ipgKDg");
  return t(edit ? "bU6o0z" : "zQ69pv");
}

export function setAutoModNotice(messageId: string, notice?: AutoModNotice) {
  if (!notice && !useAutoModNotices.getState()[messageId]) return;
  useAutoModNotices.setState({ [messageId]: notice });
}

on<{ message?: { id: string }; notice: string }>("AUTO_MODERATION_CONTENT_DELETED", ({ message, notice }) => {
  if (message) setAutoModNotice(message.id, { text: notice, edit: false });
});
on(["READY", "LOGOUT"], () => useAutoModNotices.setState({}, true));
