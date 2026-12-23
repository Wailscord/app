import { getChannel, getGuild } from "@/stores";
import { getDraft, setDraft, useDraftStore } from "@/stores/local";
import { getCurrentUser } from "@/stores/user";
import { hasComposer, insertComposerText, useComposerStore } from "@/views/composer/store";
import { fileLimitMB } from "@/views/forum/files";
import type { ExtensionContext } from "./api";

const limit = (channelId: string) => fileLimitMB(getCurrentUser()?.premium_type, getGuild(getChannel(channelId)?.guild_id));

export const composer: ExtensionContext["composer"] = {
  getDraft,
  getDrafts: () => useDraftStore.getState().drafts,
  setDraft,
  onDraftsChange: (fn) => useDraftStore.subscribe(fn),
  insert: (channelId, text) => {
    if (!hasComposer(channelId)) return false;
    insertComposerText({ channelId, plainText: text });
    return true;
  },
  addFiles: (channelId, files) => useComposerStore.getState().addUploads(channelId, files, limit(channelId)),
  replaceFile: (channelId, file, next) => useComposerStore.getState().replaceUpload(channelId, file, next, limit(channelId)),
};
