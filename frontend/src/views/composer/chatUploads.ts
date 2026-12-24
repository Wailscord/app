import type { Channel } from "@/discord/types";
import { UploadRefused } from "@/platform/uploadRefused";
import { getChannel, isThread } from "@/stores";
import { getChatUpload, useChatUploads, type ChatUpload } from "@/stores/chatUploads";
import { uploadDenied, uploadFiles, type Source } from "./fileTransfer";
import { openUploadError, uploadProblem } from "./uploadErrors";

export function addChatUpload(channel: Channel, nonce: string, files: Source[], maxMB: number, restore?: () => void) {
  let transfer = new AbortController();
  let canceled = false;
  const patch = (change: Partial<ChatUpload>) => useChatUploads.setState((s) => {
    const upload = s[nonce];
    return upload ? { [nonce]: { ...upload, ...change } } : s;
  });
  const check = () => {
    const denied = uploadDenied(channel.id);
    if (denied) throw new Error(denied);
  };
  const cancel = () => {
    canceled = true;
    transfer.abort();
  };
  async function send() {
    transfer = new AbortController();
    const { signal } = transfer;
    patch({ sentBytes: 0, cancel });
    try {
      const attachments = await uploadFiles(getChannel(channel.id) ?? channel, files, "message", { signal, check, advance: (sentBytes) => patch({ sentBytes }) });
      signal.throwIfAborted();
      return attachments;
    } catch (error) {
      if (canceled) {
        if (getChatUpload(nonce)) restore?.();
        return null;
      }
      const refused = uploadProblem(error instanceof UploadRefused ? error.code : undefined, maxMB);
      if (refused) openUploadError(refused);
      throw error;
    } finally {
      patch({ cancel: undefined });
    }
  }
  useChatUploads.setState({ [nonce]: {
    places: [channel.id, channel.guild_id, isThread(channel) ? channel.parent_id : null],
    filenames: files.map(({ filename, file }) => filename?.trim() || file.name),
    sentBytes: 0,
    totalBytes: files.reduce((total, { file }) => total + file.size, 0),
    send,
    stop: () => transfer.abort(),
  } });
}
