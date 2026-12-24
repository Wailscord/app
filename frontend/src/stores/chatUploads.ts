import { create } from "zustand";
import type { UploadedAttachment } from "@/platform/types";
import { on } from "./dispatcher";

export interface ChatUpload {
  places: (string | null | undefined)[];
  filenames: string[];
  sentBytes: number;
  totalBytes: number;
  send(): Promise<UploadedAttachment[] | null>;
  cancel?(): void;
  stop(): void;
}

export const useChatUploads = create<Record<string, ChatUpload | undefined>>(() => ({}));

export const getChatUpload = (nonce: string) => useChatUploads.getState()[nonce];

export function dropChatUpload(nonce: string) {
  const { [nonce]: dropped, ...rest } = useChatUploads.getState();
  if (!dropped) return;
  useChatUploads.setState(rest, true);
  dropped.stop();
}

on<{ nonce?: string | number | null }>("MESSAGE_CREATE", ({ nonce }) => { if (nonce != null) dropChatUpload(String(nonce)); });

on<{ id: string }>("MESSAGE_DELETE", ({ id }) => dropChatUpload(id));

on<{ id: string; unavailable?: boolean }>(["CHANNEL_DELETE", "THREAD_DELETE", "GUILD_DELETE"], ({ id, unavailable }) => {
  if (unavailable) return;
  for (const [nonce, upload] of Object.entries(useChatUploads.getState())) if (upload?.places.includes(id)) dropChatUpload(nonce);
});

on("AUTH_SESSION_CHANGE", () => {
  for (const upload of Object.values(useChatUploads.getState())) upload?.stop();
});

on("LOGOUT", () => {
  for (const nonce of Object.keys(useChatUploads.getState())) dropChatUpload(nonce);
});
