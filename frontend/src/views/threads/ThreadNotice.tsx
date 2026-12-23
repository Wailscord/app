import { useState } from "react";
import { Button, Text } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { isArchivedThread, isForumPost, useChannel } from "@/stores";
import { archiveThread, canLockThread, setThreadLocked } from "@/stores/actions/channels";
import { useAccess } from "@/stores/channelAccess";
import { showActionError } from "@/views/menus/alert";

export function ThreadNotice({ thread }: { thread: Channel }) {
  const parent = useChannel(thread.parent_id);
  const manager = useAccess(() => canLockThread(thread));
  const [busy, setBusy] = useState(false);
  if (!thread.thread_metadata?.locked || thread.type === ChannelType.MEDIA_THREAD) return null;
  const post = isForumPost(thread, parent);
  const archived = isArchivedThread(thread);
  const change = async () => {
    setBusy(true);
    try { await (archived ? archiveThread(thread, false) : setThreadLocked(thread, false)); }
    catch (error) { showActionError(error); }
    finally { setBusy(false); }
  };
  return <div className="threadNotice">
    <Text variant="body-sm/normal">{t(archived ? post ? "833FDn" : "rEeodK" : post ? "E7oO8u" : "V/JF2N")}</Text>
    {manager && <Button variant="secondary" size="small" submitting={busy} onClick={() => void change()}>{t(archived ? "0dvvEi" : "zA9d1J")}</Button>}
  </div>;
}
