import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { Button, Modal } from "@/components/common";
import { t } from "@/i18n";
import { can, getActiveThreadsForGuild, getChannel, getGuild } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { useUserStore } from "@/stores/user";
import { Permissions } from "@/utils/permissions";
import { openModal } from "@/views/menus/shared";
import { latestActivity, openListedThread, visibleThread } from "./browser";
import { ThreadRow } from "./ThreadRow";
import "./threads.css";

export function canListActiveThreads(guildId: string) {
  return can(Permissions.MANAGE_THREADS, getGuild(guildId)) && getActiveThreadsForGuild(guildId).size > 0;
}

export function activeGuildThreads(guildId: string) {
  const threads = [];
  for (const [parentId, ids] of getActiveThreadsForGuild(guildId)) {
    for (const id of ids) {
      const thread = getChannel(id);
      if (visibleThread(thread, guildId, parentId)) threads.push(thread);
    }
  }
  return threads.sort(latestActivity);
}

function ActiveThreads({ guildId, close }: { guildId: string; close(): void }) {
  const select = useShallow(() => activeGuildThreads(guildId));
  const threads = useAccess(() => select(undefined));
  const allowed = useAccess(() => can(Permissions.MANAGE_THREADS, getGuild(guildId)));
  useEffect(() => { if (!allowed) close(); }, [allowed, close]);
  return <Modal title={t("dOWb+f")} onClose={close} footer={<Button onClick={close}>{t("cpT0Cq")}</Button>}>
    {threads.map((thread) => <ThreadRow key={thread.id} thread={thread} channelName={getChannel(thread.parent_id)?.name} open={(shift) => {
      close();
      if (thread.parent_id) openListedThread(guildId, thread.parent_id, thread.id, shift);
    }} />)}
  </Modal>;
}

export function openActiveThreads(guildId: string) {
  const { authSession } = useUserStore.getState();
  const close = openModal(() => <ActiveThreads guildId={guildId} close={end} />);
  const off = useUserStore.subscribe((state) => { if (state.authSession !== authSession) end(); });
  function end() {
    off();
    close();
  }
}
