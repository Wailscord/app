import { DiscordService, ExtensionService } from "@/platform/native";
import { getCurrentUserId } from "@/stores/user";
import { refreshAttachmentURLs } from "@/markdown/AttachmentLink";
import { base64 } from "@/utils/mediaBytes";
import type { ExtensionContext } from "./api";

export const files: ExtensionContext["files"] = {
  save: async (file) => ExtensionService.saveFile(file.name, base64(new Uint8Array(await file.arrayBuffer()))),
  refreshUrls: refreshAttachmentURLs,
  saveAttachments: async ({ channelId, messageId, attachmentIds, askForFolder = false }) => {
    const account = getCurrentUserId();
    if (!account) throw new Error("Nobody is signed in.");
    return await DiscordService.saveAttachments(account, channelId, messageId, attachmentIds, askForFolder) ?? undefined;
  },
};
