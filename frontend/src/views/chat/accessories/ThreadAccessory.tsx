import type { KeyboardEvent, MouseEvent } from "react";
import { Clickable, openContextMenu, Text } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { getThreadPreview, isArchivedThread, useChannel, useMessageStore, type ClientMessage } from "@/stores";
import { channelPath, navigate } from "@/router";
import { relativeTime, timestampFromId } from "@/utils";
import { compareIds } from "@/utils/snowflake";
import { ThreadSnippet } from "@/views/threads/ThreadRow";
import { ThreadUnreadDot } from "@/views/threads/ThreadUnreadDot";
import { ChannelContextMenu } from "@/views/menus";
import { openMessageThread } from "../message/dialogs";
import "@/views/threads/threads.css";
import "./threadAccessory.css";

export function threadMessageCount(id: string, count: number | undefined): string {
  if (!count || count < 0) return t("eXHkhl");
  const label = compareIds("992549565104128000", id) > 0 && count >= 50 ? "50+" : count >= 100_000 ? "100k+" : null;
  const text = t("rfAXDV", { count });
  return label ? text.replace(/\d(?:[\d\s.,’]*\d)?/, label) : text;
}

function LastActivity({ thread }: { thread: Channel }) {
  const message = useMessageStore(() => getThreadPreview(thread.id));
  if (isArchivedThread(thread)) return t("ZTo4HS");
  if (!thread.message_count) return t("HYtNyE");
  const time = thread.last_message_id ? timestampFromId(thread.last_message_id) : thread.thread_metadata?.create_timestamp ?? timestampFromId(thread.id);
  return <>
    {message ? <span className="threadAccessorySnippet"><ThreadSnippet message={message} thread={thread} /></span> : <span>{t("ZTo4HS")}</span>}
    <span className="threadAccessoryTime">{relativeTime(time)}</span>
  </>;
}

export function ThreadAccessory({ message, channel }: { message: ClientMessage; channel: Channel }) {
  const stored = useChannel(message.id);
  const thread = stored ?? message.thread;
  if (!thread) return null;
  const open = (event: MouseEvent | KeyboardEvent) => {
    event.stopPropagation();
    if (event.shiftKey) navigate(channelPath(thread.guild_id ?? null, thread.id));
    else openMessageThread(message, channel);
  };
  return <Clickable className="threadAccessory" aria-roledescription={t("8ipxiY")} onClick={open}
    onContextMenu={(event) => openContextMenu(event, (close) => <ChannelContextMenu channel={thread} onClose={close} />)}>
    <span className="threadAccessoryTop">
      <ThreadUnreadDot threadId={thread.id} />
      <Text tag="span" variant="body-sm/semibold" color="text-strong" className="threadAccessoryName">{thread.name}</Text>
      <Text tag="span" variant="body-sm/semibold" color="text-link" className="threadAccessoryCount" aria-hidden={!thread.message_count}>{threadMessageCount(thread.id, thread.message_count)}</Text>
    </span>
    <Text tag="span" variant="body-sm/normal" className="threadAccessoryBottom" aria-hidden><LastActivity thread={thread} /></Text>
  </Clickable>;
}
