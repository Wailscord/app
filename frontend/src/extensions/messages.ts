import { t } from "@/i18n";
import { UploadRefused } from "@/platform/uploadRefused";
import { getChannel, getCurrentUser, getGuild } from "@/stores";
import { sendMessage } from "@/stores/actions/messages";
import { fetchReactionUsers } from "@/stores/actions/reactions";
import { codedLinkSession } from "@/stores/codedLinks";
import { uploadFiles } from "@/views/composer/fileTransfer";
import { uploadDenied } from "@/views/composer/submit";
import { uploadProblem } from "@/views/composer/uploadErrors";
import { fileLimitMB } from "@/views/forum/files";
import type { ExtensionContext, UploadInput } from "./api";

function writable(id: string) {
  const channel = getChannel(id);
  if (!channel) throw new Error(t("IYKTTc"));
  return channel;
}

async function upload(channelId: string, files: UploadInput[]) {
  const channel = writable(channelId);
  const check = () => {
    const denied = uploadDenied(channelId);
    if (denied) throw new Error(denied);
  };
  try {
    return await uploadFiles(channel, files, "message", { check, signal: codedLinkSession() });
  } catch (error) {
    if (!(error instanceof UploadRefused)) throw error;
    const problem = uploadProblem(error.code, fileLimitMB(getCurrentUser()?.premium_type, getGuild(channel.guild_id)));
    throw new Error(problem ? `${problem.title} ${problem.help}` : t("AUIsQU"));
  }
}

export const messages: Pick<ExtensionContext["discord"], "upload" | "sendMessage" | "getReactionUsers"> = {
  upload,
  sendMessage: async (channelId, { content = "", files = [], replyTo }) => {
    const channel = writable(channelId);
    const attachments = files.length ? await upload(channelId, files) : undefined;
    const sent = await sendMessage(channelId, content, {
      attachments, messageReference: replyTo ? { guild_id: channel.guild_id, channel_id: channelId, message_id: replyTo } : undefined,
    });
    if (!sent) throw new Error("Discord didn't accept the message.");
    return sent;
  },
  getReactionUsers: (message, emoji, { burst = false, limit = 100, after } = {}) => fetchReactionUsers(message, emoji, burst, limit, after),
};
