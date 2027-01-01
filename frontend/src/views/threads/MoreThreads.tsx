import { useEffect, useRef, useState, type RefObject } from "react";
import { AnchoredLayer, Avatar, Clickable, Modal, Text } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { ForumIcon, ThreadIcon } from "@/icons";
import { channelPath, navigate } from "@/router";
import { can, getActiveThreads, isForumLike, isForumPost, useUser } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { displayAvatarURL, Permissions } from "@/utils";
import { shortMessageAge } from "@/utils/dates";
import { openModal } from "@/views/menus/shared";
import { latestActivity, openListedThread } from "./browser";
import { ThreadsPopout } from "./index";
import { ThreadUnreadDot } from "./ThreadUnreadDot";
import "./moreThreads.css";

function openBrowser(channel: Channel) {
  openModal((close) => <Modal className="threadBrowserModal" size="dynamic" aria-label={t("B2panI")} onClose={close}><ThreadsPopout channel={channel} onClose={close} /></Modal>);
}

function MoreRow({ thread, close }: { thread: Channel; close(): void }) {
  const owner = useUser(thread.owner_id);
  return <Clickable className="moreThreads-row" onClick={(event) => {
    close();
    if (thread.guild_id && thread.parent_id) openListedThread(thread.guild_id, thread.parent_id, thread.id, isForumPost(thread) ? !event.shiftKey : event.shiftKey);
  }}>
    <Avatar size={16} aria-hidden src={displayAvatarURL(owner ?? { id: thread.owner_id ?? "0", discriminator: "0", avatar: null }, undefined, null)} />
    <span className="moreThreads-name body-sm/normal"><ThreadUnreadDot threadId={thread.id} />{thread.name}</span>
    <span className="moreThreads-bullet body-sm/normal" aria-hidden>&bull;</span>
    <span className="moreThreads-time body-sm/normal">{shortMessageAge(thread.last_message_id ?? thread.id)}</span>
  </Clickable>;
}

function MoreList({ channel, threads, close }: { channel: Channel; threads: Channel[]; close(): void }) {
  const forum = isForumLike(channel);
  const Icon = forum ? ForumIcon : ThreadIcon;
  return <div className="moreThreads" data-popout-root>
    <Text variant="body-sm/medium" color="text-muted" className="moreThreads-title">{t(forum ? "ioVdO2" : "VNYs2v")}</Text>
    {threads.slice(0, forum ? 5 : 3).map((thread) => <MoreRow key={thread.id} thread={thread} close={close} />)}
    <Clickable className="moreThreads-row" onClick={() => {
      close();
      if (forum) navigate(channelPath(channel.guild_id ?? null, channel.id));
      else openBrowser(channel);
    }}><Icon size="custom" width={16} height={16} /><span className="moreThreads-name body-sm/normal">{t("4qdZ93")}</span></Clickable>
  </div>;
}

export function MoreThreads({ channel, listed, target }: { channel: Channel; listed: readonly Channel[]; target: RefObject<HTMLDivElement | null> }) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const any = useAccess(() => more(channel, listed).length > 0);
  useEffect(() => {
    const node = target.current?.closest("li");
    if (!node || !any) return;
    const controller = new AbortController();
    const { signal } = controller;
    const later = (value: boolean, delay: number) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setOpen(value), delay);
    };
    node.addEventListener("mouseenter", (event) => { if (!event.buttons) later(true, 200); }, { signal });
    node.addEventListener("mouseleave", () => later(false, 250), { signal });
    node.addEventListener("mousedown", () => { clearTimeout(timer.current); setOpen(false); }, { signal });
    return () => { controller.abort(); clearTimeout(timer.current); };
  }, [any, target]);
  if (!open || !any) return null;
  const close = () => { clearTimeout(timer.current); setOpen(false); };
  return <AnchoredLayer target={target} position="right" spacing={17} clampHeight>
    {() => <div onMouseEnter={() => clearTimeout(timer.current)} onMouseLeave={() => { timer.current = setTimeout(close, 250); }}>
      <MoreList channel={channel} threads={more(channel, listed)} close={close} />
    </div>}
  </AnchoredLayer>;
}

function more(channel: Channel, listed: readonly Channel[]) {
  if (!channel.guild_id) return [];
  return getActiveThreads(channel.guild_id, channel.id)
    .filter((thread) => !listed.some(({ id }) => id === thread.id) && can(Permissions.VIEW_CHANNEL, thread)).sort(latestActivity);
}
