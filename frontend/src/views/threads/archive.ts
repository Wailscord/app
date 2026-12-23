import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { getCurrentUserId, isArchivedThread, isForumLike, useCan, useChannel } from "@/stores";
import { Permissions } from "@/utils/permissions";

export function canChangeArchive(archived: boolean, locked: boolean, manager: boolean, owner: boolean, canReply: boolean) {
  return manager || (!locked && (archived ? canReply : owner));
}

export function useThreadArchive(thread: Channel) {
  const parent = useChannel(thread.parent_id);
  const post = parent != null && isForumLike(parent);
  const archived = isArchivedThread(thread);
  const locked = thread.thread_metadata?.locked === true;
  const manager = useCan(Permissions.MANAGE_THREADS, thread);
  const canReply = useCan(Permissions.SEND_MESSAGES_IN_THREADS, thread);
  const owner = thread.owner_id != null && thread.owner_id === getCurrentUserId();
  return {
    archived,
    allowed: canChangeArchive(archived, locked, manager, owner, canReply),
    label: archived ? t(post ? "cnRubV" : "S9E4G7") : t(post ? "BTs4Kb" : "wiIevd"),
  };
}
