import { useMemo, type ReactNode } from "react";
import { Scroller, cx } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { applyHooks, useHookRevision } from "@/extensions/hooks";
import { useHistoryShortcut } from "@/keybinds";
import {
  isCompact, useChannel, useChannelMessages, useCurrentUser, useChannelStore, useMessageStore, useOldestUnread,
  useRelationshipStore, useTypingUsers, useUnreadHistory, useUserSetting, type ChannelMessages,
} from "@/stores";
import { useCanReadHistory } from "@/stores/channelAccess";
import type { ClientMessage } from "@/stores/messageList";
import { compareIds } from "@/utils";
import { conversationName } from "@/views/search/resolver";
import { useUIState } from "@/views/uiState";
import { isHistoryMessage, MessageType } from "./constants";
import { buildChannelStream, countUnread, indexOfMessage, type MessageItem } from "./grouping";
import { Message } from "./message/Message";
import { isOfficialMessage, useOfficialMessages } from "./message/official";
import { AnniversaryReminder } from "./message/system/PremiumNotice";
import { ThreadStarter } from "./message/system/ThreadStarter";
import { HistorySkeleton, useSkeletonSpec } from "./list/HistorySkeleton";
import { JumpToBottomButton, JumpToPresentBar, MessagesErrorBar, NewMessagesBar, ReplyReturnBar } from "./list/HistoryBars";
import { MessageDivider } from "./list/MessageDivider";
import { RestrictedGroup } from "./list/RestrictedGroup";
import { handleMessageKey } from "./list/keyboard";
import { DirectGreeting } from "./list/DirectGreeting";
import { PostPrompt } from "./list/PostPrompt";
import { WelcomeHeader } from "./list/WelcomeHeader";
import { PostActions } from "./list/PostActions";
import { GameStarter } from "./list/GameStarter";
import { gameForum } from "@/stores/actions/forumCreate";
import { isForumLike, isMessageRequest, useChannelDetails } from "@/stores/channel";
import { EmojiSourceContext } from "./EmojiSourcePopout";
import { useEmojiPackScope } from "./emojiPackTarget";
import { useHistoryLoading, useHistoryRequests } from "./list/useHistoryLoading";
import { useMessageJump } from "./list/useMessageJump";
import { useClearPublishBumps } from "./accessories/PublishBump";
import { MediaJump } from "./mediaPip/report";
import { useMessageViewport } from "./list/useMessageViewport";
import { useHistoryWindow } from "./list/useHistoryWindow";
import { ConversationBanner, ConversationFocus } from "./conversations/ConversationFocus";
import { useConversationNavigator } from "./conversations/useConversationNavigator";
import { ViewportTopics } from "./conversations/ViewportTopics";
import { TopicsBar, TopicDivider } from "./summaries/TopicsBar";
import { useTopics } from "./summaries/useTopics";
import "./list/list.css";

function useHistoryKeys(channelId: string, oldestUnreadId: string | null, jump: ReturnType<typeof useMessageJump>,
  viewport: ReturnType<typeof useMessageViewport>, conversations: ReturnType<typeof useConversationNavigator>) {
  useHistoryShortcut(channelId, (action) => {
    const scroller = conversations.scroller.current ?? viewport.scroller.current;
    if (scroller == null) return;
    if (action === "present" || action === "firstUnread" && oldestUnreadId != null) conversations.dismiss();
    if (action === "firstUnread") {
      if (oldestUnreadId != null) jump.jump(oldestUnreadId);
    } else if (action === "present") {
      jump.present();
    } else {
      scroller.scrollTop += action === "pageUp" ? -scroller.clientHeight : scroller.clientHeight;
    }
  });
}

function isEstimated(oldestUnreadId: string | null, messages?: readonly MessageItem["message"][]) {
  if (oldestUnreadId == null) return false;
  const first = messages?.find(isHistoryMessage);
  return first != null && compareIds(oldestUnreadId, first.id) <= 0;
}

function useMessageRenderer(channel: Channel, guildId: string | null, compact: boolean, pinnedId: string | undefined, highlighted: string | null,
  topics: ReturnType<typeof useTopics>, conversations: ReturnType<typeof useConversationNavigator>) {
  const official = useOfficialMessages(channel.guild_id);
  const editingId = useUIState((s) => s.editing[channel.id]);
  const selected = topics.selected && topics.selected.count > 1 ? topics.selected : undefined;
  const { selected: conversation, colors } = conversations;
  return (row: MessageItem, revealed = false) => {
    const color = revealed ? undefined : colors?.get(row.key);
    const body = <Message message={row.message} channel={channel} guildId={guildId} groupStart={row.groupId === row.key || row.message.type === 19}
      official={official && isOfficialMessage(row.message, channel) ? official : undefined}
      compact={compact} highlighted={highlighted === row.key} isEditing={editingId === row.key} pinnedGamePost={row.key === pinnedId} />;
    return <li className={cx("messageListItem", revealed && "revealedGroup")} id={`chat-messages-${channel.id}-${row.key}`} key={row.key} aria-setsize={-1}
      style={color ? { backgroundColor: color } : undefined}>
      {!revealed && selected && row.key === selected.startId && <TopicDivider row={selected} />}
      {!revealed && conversation?.startId === row.key && <ConversationBanner row={conversation} onToggle={() => void conversations.choose(conversation.id)} />}
      {row.message.type === MessageType.THREAD_STARTER_MESSAGE
        ? <ThreadStarter message={row.message} highlighted={highlighted === row.key} fallback={body} /> : body}
      {!revealed && selected && row.key === selected.endId && <TopicDivider row={selected} end />}
    </li>;
  };
}

function PostStarter({ row, post, parent, prompt, last, jump, render }: {
  row: MessageItem; post: Channel; parent: Channel; prompt: boolean; last: boolean; jump(id: string): void; render(row: MessageItem): ReactNode;
}) {
  return <>
    {render(row)}
    <PostActions post={post} parent={parent} starter={row.message} jump={jump} />
    {prompt && <PostPrompt post={post} last={last} />}
  </>;
}

function mostlyCollapsed(rows: ReturnType<typeof buildChannelStream>, loaded: number) {
  if (loaded <= 1 || loaded >= 120) return false;
  let hidden = 0, shown = 0;
  for (const row of rows) {
    if (row.kind === "restricted") hidden += row.messages.length;
    else if (row.kind === "message") shown++;
  }
  return hidden > shown;
}

function LoadMore({ channelId, rows, load }: { channelId: string; rows: ReturnType<typeof buildChannelStream>; load: ReturnType<typeof useHistoryRequests>["load"] }) {
  const history = useChannelMessages(channelId);
  if (!history || !mostlyCollapsed(rows, history.messages.length)) return null;
  const loading = history.loading != null;
  const label = t(loading ? "hC8KHg" : "XBlaiC");
  return <li><button type="button" className="loadMoreMessages wc-focus-ring" aria-disabled={loading} onClick={() => {
    const first = history.messages.find(isHistoryMessage);
    if (first && !loading) void load({ before: first.id });
  }}>{label}</button></li>;
}

function useChannelRows(channel: Channel, messages: ChannelMessages | undefined, oldestUnreadId: string | null, pinnedId: string | undefined) {
  const details = useChannelDetails(channel);
  const relationships = useRelationshipStore((s) => s.v);
  const revision = useHookRevision();
  const { id } = channel, { hasMoreBefore = false, hasMoreAfter = false } = messages ?? {};
  const shown = useMemo(() => applyHooks("messages.list", messages?.messages ?? [], { channelId: id, hasMoreBefore, hasMoreAfter }) as readonly ClientMessage[],
    [messages?.messages, id, hasMoreBefore, hasMoreAfter, revision]);
  const rows = useMemo(() => buildChannelStream(shown, details, oldestUnreadId, pinnedId),
    [shown, details, oldestUnreadId, relationships, pinnedId]);
  return { details, relationships, rows };
}

function BottomBar({ messages, requests, jump, atBottom }: {
  messages?: ChannelMessages; requests: ReturnType<typeof useHistoryRequests>; jump: ReturnType<typeof useMessageJump>; atBottom: boolean;
}) {
  const loading = messages?.loading != null;
  if (messages?.error || requests.error) return <MessagesErrorBar loading={loading} onRetry={() => void requests.retry()} error={requests.error} />;
  if (!messages?.hasMoreAfter) return messages?.ready && !atBottom && <JumpToBottomButton onJump={jump.present} />;
  return jump.returnTo ? <ReplyReturnBar onJump={jump.returnTo} /> : <JumpToPresentBar loading={loading} onJump={jump.present} />;
}

function ChannelMessageList({ channel, guildId, readable, cozy }: { channel: Channel; guildId: string | null; readable: boolean; cozy?: boolean }) {
  const channelId = channel.id;
  const messages = useChannelMessages(channelId);
  const parent = useChannel(channel.type === ChannelType.PUBLIC_THREAD || channel.type === ChannelType.MEDIA_THREAD ? channel.parent_id : null);
  const forum = parent && parent.guild_id === guildId && isForumLike(parent) ? parent : undefined;
  const pinned = readable && channel.type === ChannelType.PUBLIC_THREAD && forum && gameForum(forum) ? forum : undefined;
  const pinnedId = pinned ? channelId : undefined;
  useClearPublishBumps(channelId);
  const oldestUnreadId = useOldestUnread(channelId);
  const hasUnread = useUnreadHistory(channelId);
  const compact = useUserSetting(isCompact) && !cozy;
  const editingStarter = useUIState((s) => !!pinned && s.editing[channelId] === channelId);
  const usersTyping = useTypingUsers(channelId);
  const currentUser = useCurrentUser();
  const typing = usersTyping.some((id) => id !== currentUser?.id);
  const spec = useSkeletonSpec(compact);
  const top = messages?.hasMoreBefore !== false;
  const bottom = messages?.hasMoreAfter === true;
  const { details, relationships, rows } = useChannelRows(channel, messages, oldestUnreadId, pinnedId);
  const viewport = useMessageViewport(channelId, messages, oldestUnreadId, rows);
  const requests = useHistoryRequests(channelId);
  const jump = useMessageJump(channelId, messages, viewport, requests.load, requests.ensure, pinnedId);
  useHistoryWindow(channelId, messages, viewport.scroller);
  const jumpIndex = jump.requestedId ? indexOfMessage(rows, jump.requestedId) : -1;
  const topics = useTopics(channelId, relationships, jump.jump);
  const conversations = useConversationNavigator(channel, messages, jump.jump);
  const { focused } = conversations;
  const maybeLoad = useHistoryLoading(channelId, messages, viewport.scroller, { topPlaceholderHeight: top ? spec.height : 0, bottomPlaceholderHeight: bottom ? spec.height : 0, hasUnread }, requests.load, requests.error);
  const unreadCount = hasUnread ? countUnread(messages?.messages ?? [], oldestUnreadId) : 0;
  const estimated = bottom || top && isEstimated(oldestUnreadId, messages?.messages);
  const unreadBar = oldestUnreadId != null && unreadCount > 0 && !viewport.unreadVisible;
  const scroll = () => { viewport.remember(); maybeLoad(); };
  useHistoryKeys(channelId, oldestUnreadId, jump, viewport, conversations);
  const renderMessage = useMessageRenderer(details, guildId, compact, pinnedId, jump.highlighted, topics, conversations);
  const name = useChannelStore(() => conversationName(channel));
  const history = <div className="chatMessageList messagesWrapper" data-history-channel={channelId}>
    {channel.type === ChannelType.DM && messages?.ready && !bottom && <AnniversaryReminder channel={channel} />}
    <Scroller ref={viewport.scroller} className="scroller" type="auto" fade onScroll={scroll} onKeyDown={(event) => handleMessageKey(event, channel)}
      tabIndex={0} inert={!!focused} aria-label={t("fkY5+l")}>
      <div className="scrollerContent" ref={viewport.content}>
        <ol className="scrollerInner" data-list-id="chat-messages" role="list" aria-label={t("XarRiL", { channelName: name })}
          aria-describedby="messagesNavigationDescription" aria-busy={!messages?.ready || messages.loading != null}>
          {top ? <><div className="topBuffer" aria-hidden="true" /><HistorySkeleton compact={compact} spec={spec} />
            <LoadMore channelId={channelId} rows={rows} load={requests.load} /></> : !pinned && messages?.ready && <WelcomeHeader channel={channel} />}
          {!pinned && forum && top && messages?.ready && <PostActions post={channel} parent={forum} jump={jump.jump} />}
          {rows.map((row, i) => {
            if (row.kind === "message") {
              if (!forum || top || row.key !== channelId) return renderMessage(row);
              return <PostStarter key={row.key} row={row} post={channel} parent={forum} prompt={!pinned} last={i === rows.length - 1 && !bottom} jump={jump.jump} render={renderMessage} />;
            }
            if (row.kind === "restricted") return <RestrictedGroup key={`${row.reason}-${row.key}`} group={row}
              compact={compact} jump={jumpIndex === i} renderMessage={renderMessage} />;
            const next = rows[i + 1];
            return <MessageDivider key={row.key} item={row} beforeGroup={next?.kind === "message" && next.groupId === next.key} />;
          })}
          {bottom && <HistorySkeleton compact={compact} spec={spec} />}
          {!bottom && channel.type === ChannelType.DM && <DirectGreeting channel={channel} />}
          <li className="messagesNavigationHelp" id="messagesNavigationDescription" aria-hidden>{t("Spb3s/")}</li>
        </ol>
        <div className={cx("scrollerSpacer", rows.length === 0 && "empty", forum && !top && rows.length === 1 && rows[0].key === channelId && "emptyForum")} aria-hidden="true" />
      </div>
    </Scroller>
    <div className={cx("chatGradientBase", typing ? viewport.atBottom ? "chatTypingGradientAtBottom" : "chatTypingGradientNotAtBottom" : "chatGradient")} />
    {!focused && (topics.enabled && guildId
      ? <TopicsBar channelId={channelId} guildId={guildId} topics={topics} scroller={viewport.scroller}
          unread={unreadBar ? unreadCount : 0} oldestUnreadId={oldestUnreadId} estimated={estimated} jump={jump.jump} />
      : unreadBar && <NewMessagesBar channelId={channelId} oldestUnreadId={oldestUnreadId} count={unreadCount} estimated={estimated} onJump={() => jump.jump(oldestUnreadId)} />)}
    {!focused && <BottomBar messages={messages} requests={requests} jump={jump} atBottom={viewport.atBottom} />}
    {focused && <ConversationFocus key={focused.id} row={focused} channel={channel} history={messages?.messages} target={conversations.target}
      scroller={conversations.scroller} collapse={conversations.collapse} onJump={(id) => { conversations.dismiss(); jump.jump(id); }} />}
    {conversations.enabled && messages?.ready && !messages.cached && !messages.liveOnly &&
      <ViewportTopics channel={channel} viewport={viewport} navigator={conversations} />}
  </div>;
  return <MediaJump value={jump.jump}>
    {pinned && <GameStarter thread={channel} parent={pinned} history={messages} compact={compact} editing={editingStarter} renderMessage={renderMessage} />}
    {history}
  </MediaJump>;
}

export function MessageList({ channelId, guildId, cozy }: { channelId: string; guildId: string | null; cozy?: boolean }) {
  const channel = useChannel(channelId);
  const readable = useCanReadHistory(channel);
  const generation = useMessageStore((s) => s.generation);
  const scope = useEmojiPackScope(channelId, channel?.guild_id);
  if (!channel) return null;
  return <EmojiSourceContext value={readable && !isMessageRequest(channel) ? scope : null}>
    <ChannelMessageList key={`${channelId}:${generation}:${readable}`} channel={channel} guildId={guildId} readable={readable} cozy={cozy} />
  </EmojiSourceContext>;
}
