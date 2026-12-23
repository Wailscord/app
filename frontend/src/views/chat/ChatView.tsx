import { Activity, useLayoutEffect, useRef, useState } from "react";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { isMessageRequest, isThread, useChannel } from "@/stores";
import { RequestControls } from "@/screens/AppShell/MessageRequests";
import { IncomingCallBar } from "@/views/audio/IncomingCalls";
import { JoinedCall, useJoinedCall } from "@/views/audio/JoinedCall";
import { ChannelHeader } from "@/views/channelHeader";
import { GroupDMMemberList } from "@/views/channelHeader/GroupDMMemberList";
import { Composer } from "@/views/composer";
import { useFriendsDock } from "@/views/friends/dock/DockPlacement";
import { FriendsDockPanel } from "@/views/friends/dock/FriendsEntry";
import { MemberList } from "@/views/members";
import { useModView } from "@/views/guilds/modView/state";
import { DMProfilePanel } from "@/views/profile";
import { SearchResultsPanel } from "@/views/search";
import { conversationName } from "@/views/search/resolver";
import { useEscapeLayer } from "@/components/common";
import { usePhone } from "@/platform/phone";
import { useSideOpener } from "@/router/panes";
import { ThreadLoader, ThreadPanel } from "@/views/threads";
import { CreateThreadPanel } from "@/views/threads/CreateThreadPanel";
import { NewMemberActionBar } from "@/views/guilds/NewMemberActionBar";
import { ThreadNotice } from "@/views/threads/ThreadNotice";
import { useChatSidePanel, useUIState } from "@/views/uiState";
import { ChannelListNotice } from "./ChannelListNotice";
import { GroupWarning } from "./GroupWarning";
import { MessageList } from "./MessageList";
import { DirectSafety } from "./safety/DirectSafety";
import "./chat.css";

const showMembers = () => useUIState.setState({ memberListVisible: true });
const showProfile = () => useUIState.setState({ dmProfileVisible: true });

function sideOpener(channel: Channel, profileDisabled: boolean) {
  if (channel.type === ChannelType.DM) return profileDisabled ? undefined : showProfile;
  if (channel.type === ChannelType.GROUP_DM) return showMembers;
  if (isThread(channel)) return channel.thread_metadata?.archived ? undefined : showMembers;
  return channel.type === ChannelType.GUILD_TEXT || channel.type === ChannelType.GUILD_ANNOUNCEMENT ? showMembers : undefined;
}

function ChatSidePanel({ channel, guildId, profileDisabled }: { channel: Channel; guildId: string | null; profileDisabled: boolean }) {
  const panel = useChatSidePanel(channel);
  const membersVisible = useUIState((s) => s.memberListVisible);
  const profileVisible = useUIState((s) => s.dmProfileVisible);
  const reviewing = useModView(({ target }) => !target?.host && target?.review.guildId === guildId);
  const dock = useFriendsDock();
  const phone = usePhone();
  const dm = channel.type === ChannelType.DM;
  useEscapeLayer(() => {
    if (panel) useUIState.getState().setSidePanel(channel.id, undefined);
    else useUIState.setState(dm ? { dmProfileVisible: false } : { memberListVisible: false });
  }, phone && (!!panel || !profileDisabled && (dm ? profileVisible : membersVisible)));
  useSideOpener(phone && !panel && !reviewing && (!dock || dock.collapsed) ? sideOpener(channel, profileDisabled) : undefined);
  if (reviewing || dock && !dock.collapsed) return null;
  if (panel?.kind === "thread") return <ThreadPanel {...panel.panel} />;
  if (panel?.kind === "createThread") return <CreateThreadPanel key={JSON.stringify(panel.origin)} channelId={channel.id} origin={panel.origin} account={panel.account} />;
  if (panel?.kind === "search") return <SearchResultsPanel channelId={channel.id} search={panel} />;
  if (profileDisabled) return null;
  if (panel?.kind === "profile") return <DMProfilePanel userId={panel.userId} />;
  if (isThread(channel) && channel.thread_metadata?.archived) return null;
  if (membersVisible || panel?.kind === "members") {
    if (channel.type === ChannelType.GROUP_DM) return <GroupDMMemberList channel={channel} />;
    if (guildId != null && (channel.type === ChannelType.GUILD_TEXT || channel.type === ChannelType.GUILD_ANNOUNCEMENT || isThread(channel))) {
      return <MemberList guildId={guildId} channelId={channel.id} />;
    }
  }
  const recipientId = channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id;
  if (channel.type === ChannelType.DM && profileVisible && recipientId != null) {
    return <DMProfilePanel userId={recipientId} />;
  }
  return null;
}

function chatLabel(channel: Channel) {
  const key = channel.type === ChannelType.GUILD_VOICE ? "pnnyFZ" : channel.type === ChannelType.GUILD_STAGE_VOICE ? "YInSkq" : isThread(channel) ? "OkzL+Q" : "UbNmGc";
  return t(key, { channelName: conversationName(channel) });
}

export function ChatView({ channelId, guildId }: { channelId: string; guildId: string | null }) {
  const channel = useChannel(channelId);
  const joined = useJoinedCall(guildId == null ? channel : undefined);
  const page = useRef<HTMLElement>(null);
  const dm = channel?.type === ChannelType.DM;
  const [wide, setWide] = useState(false);
  const phone = usePhone();
  useLayoutEffect(() => {
    if (phone) useUIState.setState({ memberListVisible: false, dmProfileVisible: false });
  }, [phone, channelId]);
  useLayoutEffect(() => {
    if (!dm) return;
    const base = page.current?.closest(".lay_base");
    if (!base) return;
    setWide(base.clientWidth >= 1132);
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= 1132));
    observer.observe(base);
    return () => observer.disconnect();
  }, [dm]);
  const profileDisabled = dm && (!wide && !phone || !!joined);
  if (channel == null) {
    return guildId == null ? null : <section className="chatPage container">
      <ThreadLoader key={channelId} threadId={channelId} guildId={guildId} />
    </section>;
  }
  return <>
    <section className="chatPage container" ref={page} aria-label={chatLabel(channel)}>
      {guildId == null && channel.type === ChannelType.GROUP_DM && <GroupWarning key={channel.id} channel={channel} />}
      {!joined?.expanded && <ChannelHeader channel={channel} profileDisabled={profileDisabled} />}
      {joined ? <JoinedCall key={channel.id} {...joined} /> : guildId == null && <IncomingCallBar />}
      <Activity mode={joined?.expanded ? "hidden" : "visible"}>
        <div className="content">
          <div className="chat">
            <h2 className="hiddenVisually">{t("eTzKkx", { channelName: conversationName(channel) })}</h2>
            {dm && !!channel.safety_warnings?.length && <DirectSafety key={channel.id} channel={channel} />}
            {isThread(channel) && <ThreadNotice key={channel.id} thread={channel} />}
            <ChannelListNotice channel={channel} />
            <MessageList channelId={channelId} guildId={guildId} />
            {isMessageRequest(channel) ? <RequestControls key={channel.id} channel={channel} />
              : <><NewMemberActionBar channel={channel} /><Composer channel={channel} /></>}
          </div>
          <ChatSidePanel channel={channel} guildId={guildId} profileDisabled={profileDisabled} />
        </div>
      </Activity>
    </section>
    {!joined?.expanded && <FriendsDockPanel />}
  </>;
}
