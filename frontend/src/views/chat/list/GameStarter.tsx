import { useEffect, useState, type ReactNode } from "react";
import { Button, Scroller, Text } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { useMessage, useUserStore, type ChannelMessages } from "@/stores";
import { loadGameStarter } from "@/stores/actions/channels";
import { GameVoice } from "@/views/audio/GameVoice";
import { gameThreadVoice } from "@/views/audio/threadVoice";
import { PostTags } from "@/views/forum/PostTags";
import { GameInvitation } from "../accessories/GameInvitation";
import { showsEmbeds } from "../constants";
import type { MessageItem } from "../grouping";
import { messageRestriction } from "../restrictions";
import { handleMessageKey } from "./keyboard";
import { PostActions } from "./PostActions";
import { RestrictedGroup } from "./RestrictedGroup";
import "./gameStarter.css";

interface Props {
  thread: Channel;
  parent: Channel;
  history?: ChannelMessages;
  compact: boolean;
  editing: boolean;
  renderMessage(row: MessageItem, revealed?: boolean): ReactNode;
}

function usePinnedMessage(threadId: string, parentId: string, history?: ChannelMessages) {
  const session = useUserStore((s) => s.authSession);
  const starter = useMessage(threadId, threadId);
  const [failed, setFailed] = useState(false);
  const ready = history?.ready && !history.cached;
  const missing = ready && history.hasMoreBefore && !starter && history.gameStarter === undefined;
  useEffect(() => {
    if (!missing || failed) return;
    const controller = new AbortController();
    void loadGameStarter(parentId, threadId, controller.signal).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [session, parentId, threadId, missing, failed]);
  return { starter, loading: !ready || missing && !failed, retry: missing && failed ? () => setFailed(false) : undefined };
}

export function GameStarter({ thread, parent, history, compact, editing, renderMessage }: Props) {
  const { starter, loading, retry } = usePinnedMessage(thread.id, parent.id, history);
  const reason = starter && messageRestriction(starter);
  const row: MessageItem | undefined = starter && { kind: "message", message: starter, key: starter.id, groupId: starter.id };
  const invite = !reason && starter && !editing && starter.activity_instance == null && showsEmbeds(starter.flags) &&
    (starter.activity?.type === 1 || starter.activity?.type === 5);
  if (loading) return null;
  return <div className="gameStarter chatMessageList">
    <Scroller className="gameStarterScroll" onKeyDown={(event) => handleMessageKey(event, thread)} tabIndex={0} aria-label={thread.name ?? t("fkY5+l")}>
      <ol data-list-id="game-starter">
        {row && (reason ? <RestrictedGroup key={reason} group={{ kind: "restricted", key: row.key, reason, messages: [row], unread: null }}
          compact={compact} jump={false} renderMessage={renderMessage} /> : renderMessage(row))}
        <li className="gameStarterDetails">
          {!starter && <Text variant="body-sm/normal" color="text-muted">{t(retry ? "wU1tN4" : "mE3KJN")}</Text>}
          {retry && <Button variant="secondary" size="small" onClick={retry}>{t("w3ND8L")}</Button>}
          <PostTags post={thread} parent={parent} manage />
          {invite && <GameInvitation channel={thread} message={starter} hideBanner />}
        </li>
        <PostActions post={thread} parent={parent} starter={reason ? undefined : starter} />
        {gameThreadVoice(thread, parent) && <li className="gameStarterVoice"><GameVoice thread={thread} /></li>}
      </ol>
    </Scroller>
  </div>;
}
