import { useMemo, useState, type ReactNode, type Ref } from "react";
import { Button, Clickable, Modal, Popout, Text, cx, openContextMenu } from "@/components/common";
import type { Channel } from "@/discord/types";
import { ChannelType } from "@/discord/types";
import { Browser } from "@wailsio/runtime";
import { showToast } from "@/extensions/registry";
import { Slot } from "@/extensions/Slot";
import { ChatIcon, GroupIcon, GroupPlusIcon, ChevronSmallRightIcon, UserCircleStatusIcon, PinIcon, TextIcon, TopicsIcon, CircleInformationIcon, CircleQuestionIcon } from "@/icons";
import { t } from "@/i18n";
import { useHeaderShortcut } from "@/keybinds";
import { Markdown, parseTopic } from "@/markdown";
import { usePhone } from "@/platform/phone";
import { channelPath, navigate } from "@/router";
import { hasUnreadPins, isForumLike, isInterviewChannel, isSystemDM, isThread, useActiveThreads, useCan, useChannel, useGuild, useReadStateStore, useUser } from "@/stores";
import { isModeratorReportChannel } from "@/stores/channel";
import { gameForum } from "@/stores/actions/forumCreate";
import { MANAGE_CHANNEL } from "@/stores/actions/channelSettings";
import { setForumGuideHidden, useForumGuideHidden } from "@/stores/forumGuide";
import { useConversationAccess } from "@/stores/conversations";
import { toggleHighlighting, useHighlighting } from "@/views/chat/conversations/visibility";
import { toggleTopics, useCanShowSummaries, useTopicsVisible } from "@/stores/summaries";
import { useWebLabel } from "@/stores/webPresence";
import { WebPresenceLabel } from "@/views/webPresence/WebPresenceLabel";
import { privateChannelName } from "@/utils";
import { useInterview } from "@/views/chat/interview";
import { DirectSafety } from "@/views/chat/safety/DirectSafety";
import { ReviewDecisions } from "@/views/guilds/review/ApplicationDetails";
import { GuildBreadcrumb } from "@/views/favorites/GuildBreadcrumb";
import { VoiceStatus } from "@/views/guilds/VoiceStatus";
import { useFriendsDock } from "@/views/friends/dock/DockPlacement";
import { NewDMModal } from "@/views/guilds/NewDMModal";
import { ChannelContextMenu } from "@/views/menus";
import { NotificationsButton } from "./NotificationsButton";
import { PinsPopout } from "@/views/pins";
import { ChannelSearch } from "@/views/search";
import { ThreadMenuButton, ThreadsButton } from "@/views/threads";
import { useChatSidePanel, useUIState } from "@/views/uiState";
import { AppChannelActions } from "@/views/activities/AppChannelActions";
import { CallActions } from "./CallActions";
import { CallVerifiedShield } from "@/views/audio/VoiceVerification";
import { RoomControls, RoomReturn } from "@/views/audio/living/RoomControls";
import { LinkedChannel, LinkedTopic } from "./LinkedChannel";
import { FollowChannel } from "./FollowChannel";
import { channelTypeIcon } from "@/views/guilds/ChannelIcon";
import { DMTitle } from "./DMTitle";
import { GroupDMTitle } from "./GroupDMTitle";
import { HeaderIcon } from "./HeaderIcon";
import { HeaderMenu } from "./HeaderMenu";
import "./header.css";

const noRooms: [] = [];

function PinsButton({ channel }: { channel: Channel }) {
  const [open, setOpen] = useState(false);
  useReadStateStore((s) => s.v);
  useHeaderShortcut((action) => {
    if (action === "pins") setOpen(!open);
    else if (open && action !== "readTop") setOpen(false);
  });
  return <Popout shouldShow={open} onRequestOpen={() => setOpen(true)} onRequestClose={() => setOpen(false)} align="right" animation="none" autoInvert={false} renderPopout={({ closePopout }) => <PinsPopout channel={channel} onClose={closePopout} />}><HeaderIcon icon={PinIcon} label={t("mp1N/2")} selected={open} aria-haspopup="dialog" badge={hasUnreadPins(channel.id)} /></Popout>;
}

function TopicModal({ channel, onClose }: { channel: Channel; onClose: () => void }) {
  const nodes = useMemo(() => parseTopic(channel.topic ?? ""), [channel.topic]);
  return <Modal title={t("X8jMDh")} onClose={onClose} size="medium"><Text variant="body-md/normal"><Markdown nodes={nodes} channelId={channel.id} guildId={channel.guild_id} /></Text>
    {channel.linked_lobby?.application_id && <LinkedTopic applicationId={channel.linked_lobby.application_id} />}</Modal>;
}

function Topic({ channel, bar }: { channel: Channel; bar?: boolean }) {
  const [open, setOpen] = useState(false);
  const nodes = useMemo(() => parseTopic(channel.topic ?? ""), [channel.topic]);
  const linked = channel.linked_lobby != null;
  if (!channel.topic && !linked) return null;
  return <><div className={linked || bar ? "topicBar" : "dot"} /><Clickable className="topic expandable" aria-label={t("mKwsSp")}
    onContextMenu={(event) => openContextMenu(event, (close) => <ChannelContextMenu channel={channel} includeTopic onClose={close} />)} onClick={(e) => { if (!(e.target instanceof Element) || e.target.closest("a,.mention,.emojiContainer") == null) setOpen(true); }}><span className="body-sm/medium">{channel.topic ? <Markdown nodes={nodes} channelId={channel.id} guildId={channel.guild_id} /> : t("XJVlf/")}</span></Clickable>
    {open && <TopicModal channel={channel} onClose={() => setOpen(false)} />}</>;
}

function ChannelDetails({ channel }: { channel: Channel }) {
  const web = useWebLabel(channel);
  return <>{web && <WebPresenceLabel channel={channel} />}<Topic channel={channel} bar={web} /></>;
}

function TopicButton({ channel }: { channel: Channel }) {
  const [open, setOpen] = useState(false);
  if (!channel.topic) return null;
  return <><HeaderIcon icon={TextIcon} label={t("X8jMDh")} onClick={() => setOpen(true)} />
    {open && <TopicModal channel={channel} onClose={() => setOpen(false)} />}</>;
}

function ParentButton({ thread }: { thread: Channel }) {
  const parent = useChannel(thread.parent_id);
  if (!parent) return null;
  return <HeaderIcon icon={channelTypeIcon(parent)} label={t("UTypEu", { destination: parent.name ?? "" })} closesMenu
    onClick={() => navigate(channelPath(thread.guild_id ?? null, parent.id))} />;
}

function ThreadParent({ thread }: { thread: Channel }) {
  const parent = useChannel(thread.parent_id);
  const Icon = parent && channelTypeIcon(parent);
  return <>
    {Icon && <div className="iconWrapper channelIcon"><Icon size="refresh_sm" className="icon" /></div>}
    <Clickable className="parentChannel titleWrapper body-md/medium" aria-label={parent?.name ? t("UTypEu", { destination: parent.name }) : t("rzxnQ8")}
      onContextMenu={parent && ((event) => openContextMenu(event, (close) => <ChannelContextMenu channel={parent} title onClose={close} />))}
      onClick={() => navigate(channelPath(thread.guild_id ?? null, thread.parent_id))}>
      {parent?.name ?? t("13/7kX")}
    </Clickable>
    <ChevronSmallRightIcon className="headerCaret" size="custom" width={10} height={24} />
  </>;
}

function HeaderTitle({ channel, icon, voiceChat }: ChannelHeaderProps) {
  const recipient = channel.recipients?.[0];
  const user = useUser(channel.recipient_ids?.[0] ?? recipient?.id) ?? recipient;
  const parent = useChannel(channel.parent_id);
  const Icon = channelTypeIcon(channel);
  const phone = usePhone();
  const guild = useGuild(channel.guild_id);
  if (channel.type === ChannelType.DM && user) return <div className="children"><DMTitle channel={channel} user={user} /></div>;
  const name = channel.type === ChannelType.GUILD_DIRECTORY && guild?.features.includes("HUB") ? t("Dy2aht", { guildName: channel.name ?? "" })
    : channel.guild_id == null ? privateChannelName(channel, channel.recipients ?? []) : channel.name;
  const post = isThread(channel) && parent != null && isForumLike(parent);
  const call = voiceChat?.call;
  if (call && channel.type === ChannelType.GUILD_STAGE_VOICE) return <div className="children" ref={call.title} />;
  const title = <>
    {!(post && !phone) && <div className="iconWrapper channelIcon">{icon ?? <Icon size="refresh_sm" className="icon" />}</div>}
    <LinkedChannel channel={channel}><div className="titleWrapper"><h1 className="title body-md/medium" onContextMenu={(event) => openContextMenu(event, (close) => <ChannelContextMenu channel={channel} title onClose={close} />)}>
      {name}
      {voiceChat?.room && ` \xB7 ${t("wRLmM0")}`}
    </h1>{call?.joined && !!channel.status && <VoiceStatus id={channel.id} rooms={noRooms} collapsed={false} />}</div></LinkedChannel>
  </>;
  return <div className="children">
    <GuildBreadcrumb guildId={channel.guild_id} channelId={channel.id} />
    {!phone && isThread(channel) && channel.parent_id != null && <ThreadParent thread={channel} />}
    {call?.joined && voiceChat?.room ? <RoomReturn channel={channel}>{title}</RoomReturn> : title}
    {channel.type === ChannelType.GUILD_VOICE && <CallVerifiedShield channelId={channel.id} />}
    {call && <div className="callHeaderTitle" ref={call.title} />}
    {!phone && channel.type === ChannelType.GUILD_ANNOUNCEMENT && <FollowChannel key={channel.id} channel={channel} />}
    {voiceChat?.full ? <Button size="small" variant="secondary" onClick={() => voiceChat.showChat?.(false)}>{t("vLgj1J")}</Button> : !phone && <ChannelDetails channel={channel} />}
  </div>;
}

function AddFriendsButton({ channel }: { channel: Channel }) {
  const [open, setOpen] = useState(false);
  const group = channel.type === ChannelType.GROUP_DM;
  const recipient = useUser(channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id) ?? channel.recipients?.[0];
  if (!group && (channel.type !== ChannelType.DM || recipient == null || recipient.bot)) return null;
  return <>
    <HeaderIcon icon={GroupPlusIcon} label={t(group ? "NB5DFD" : "PWkO7+")} selected={open} onClick={() => setOpen(true)} />
    {open && <NewDMModal channel={channel} location="DM Channel" onClose={() => setOpen(false)} />}
  </>;
}

function MemberToggle({ channel, voiceChat, profileDisabled }: ChannelHeaderProps) {
  const panel = useChatSidePanel(channel);
  const dm = channel.type === ChannelType.DM;
  const forum = isForumLike(channel);
  const preference = useUIState((s) => dm ? s.dmProfileVisible : s.memberListVisible);
  const dock = useFriendsDock();
  const visible = !profileDisabled && (!dock || dock.collapsed) && (panel ? panel.kind === (dm ? "profile" : "members") : !forum && preference);
  function toggle() {
    if (profileDisabled) return;
    if (voiceChat) return voiceChat.toggle();
    const ui = useUIState.getState();
    if (!visible) dock?.onCollapse(true);
    if (forum) return ui.setSidePanel(channel.id, visible ? undefined : { kind: "members" });
    if (panel) ui.setSidePanel(channel.id, undefined);
    if (visible === preference) {
      if (dm) ui.toggleDMProfile();
      else ui.toggleMemberList();
    }
  }
  useHeaderShortcut((action) => {
    if (action === "members") toggle();
  });
  if (voiceChat) return <HeaderIcon icon={ChatIcon} label={t(channel.type === ChannelType.GUILD_APP ? voiceChat.open ? "5MstTl" : "kkKapG" : voiceChat.open ? "nthdxB" : "5KxXrK")} selected={voiceChat.open} aria-expanded={voiceChat.open} onClick={toggle} />;
  const label = profileDisabled ? "YneDgF" : dm ? visible ? "niD64e" : "+FAsHq" : visible ? "Axvx8c" : "gxChDx";
  return <HeaderIcon icon={dm ? UserCircleStatusIcon : GroupIcon} label={t(label)} disabled={profileDisabled} closesMenu
    selected={visible} aria-expanded={visible} onClick={toggle} />;
}

interface ChannelHeaderProps {
  channel: Channel;
  icon?: ReactNode;
  profileDisabled?: boolean;
  voiceChat?: {
    open: boolean; toggle: () => void; room?: boolean; full?: boolean; showChat?(full: boolean): void;
    call?: { joined: boolean; title: Ref<HTMLDivElement>; tools: Ref<HTMLDivElement> };
  };
}

function HighlightToggle({ channelId }: { channelId: string }) {
  const available = useConversationAccess(channelId);
  const enabled = useHighlighting();
  if (available !== "highlights") return null;
  return <HeaderIcon icon={ChatIcon} label={enabled ? "Hide Highlights" : "Highlight Conversations"} role="switch" closesMenu
    selected={enabled} aria-checked={enabled} onClick={toggleHighlighting} />;
}

function TopicsToggle({ channelId }: { channelId: string }) {
  const available = useCanShowSummaries(channelId);
  const visible = useTopicsVisible();
  if (!available) return null;
  return <HeaderIcon icon={TopicsIcon} label={t(visible ? "nGs3kO" : "bIm2sF")} selected={visible} aria-expanded={visible} closesMenu onClick={toggleTopics} />;
}

function ForumHelp({ channel }: { channel: Channel }) {
  const manage = useCan(MANAGE_CHANNEL, channel);
  const hidden = useForumGuideHidden(channel.id);
  const media = channel.type === ChannelType.GUILD_MEDIA;
  const posts = useActiveThreads(channel.guild_id ?? "", channel.id).length > 0;
  const guide = manage && !isModeratorReportChannel(channel) && !(media && posts);
  return <>
    {gameForum(channel) && <HeaderIcon icon={CircleQuestionIcon} label={t("pdipXI")} onClick={() => void Browser.OpenURL("https://support.discord.com/hc/articles/41832532728215").catch((error: unknown) => showToast(String(error), { kind: "error" }))} />}
    {guide && <HeaderIcon icon={CircleInformationIcon} selected={!hidden} closesMenu label={t(hidden ? media ? "WP/IE1" : "zfq9V4" : media ? "p60yF1" : "SNOqYC")}
      onClick={() => setForumGuideHidden(channel.id, !hidden)} />}
  </>;
}

function InterviewButtons({ channelId }: { channelId: string }) {
  const { request, canDecide } = useInterview(channelId);
  if (!request || !canDecide) return null;
  return <><ReviewDecisions request={request} compact /><div className="divider" /></>;
}

function HeaderToolbar({ channel, voiceChat, profileDisabled }: ChannelHeaderProps) {
  const dm = channel.guild_id == null;
  const forum = isForumLike(channel);
  const thread = isThread(channel);
  const parent = useChannel(thread ? channel.parent_id : null);
  const browser = thread ? parent : channel;
  if (isSystemDM(channel)) return <div className="toolbar"><ChannelSearch channel={channel} /></div>;
  if (channel.type === ChannelType.GUILD_DIRECTORY) return <div className="toolbar">
    <MemberToggle channel={channel} />
    <ChannelSearch channel={channel} />
  </div>;
  return (
    <div className="toolbar">
      {voiceChat?.call && <div className="callHeaderTools" ref={voiceChat.call.tools} />}
      {isInterviewChannel(channel) && <InterviewButtons key={`interview-${channel.id}`} channelId={channel.id} />}
      {dm ? <CallActions key={`call-${channel.id}`} channel={channel} />
        : !voiceChat && browser && !isForumLike(browser) && <ThreadsButton key={channel.id} channel={browser} />}
      {voiceChat?.room && <RoomControls channel={channel} />}
      {forum && <ForumHelp channel={channel} />}
      {!dm && <NotificationsButton channel={channel} />}
      {!forum && <PinsButton key={`pins-${channel.id}`} channel={channel} />}
      {(channel.type === ChannelType.GUILD_TEXT || channel.type === ChannelType.GUILD_ANNOUNCEMENT) && <HighlightToggle channelId={channel.id} />}
      {dm && <AddFriendsButton key={channel.id} channel={channel} />}
      {!(thread && channel.thread_metadata?.archived) && <MemberToggle channel={channel} voiceChat={voiceChat} profileDisabled={profileDisabled} />}
      {channel.type === ChannelType.GUILD_TEXT && <TopicsToggle channelId={channel.id} />}
      {channel.type === ChannelType.DM && !!channel.safety_warnings?.length && <DirectSafety key={`safety-${channel.id}`} channel={channel} header />}
      {thread && <ThreadMenuButton thread={channel} split={false} />}
      {channel.type === ChannelType.GUILD_APP && <AppChannelActions channel={channel} expandChat={voiceChat?.open && !voiceChat.full ? () => voiceChat.showChat?.(true) : undefined} />}
      <Slot name="channel.header.toolbar" props={{ channel }} />
      <ChannelSearch channel={channel} />
    </div>
  );
}

function PhoneToolbar({ channel, voiceChat, profileDisabled }: ChannelHeaderProps) {
  useReadStateStore((s) => s.v);
  const dm = channel.guild_id == null;
  const forum = isForumLike(channel);
  const thread = isThread(channel);
  const parent = useChannel(thread ? channel.parent_id : null);
  const browser = thread ? parent : channel;
  const directory = channel.type === ChannelType.GUILD_DIRECTORY;
  const text = channel.type === ChannelType.GUILD_TEXT || channel.type === ChannelType.GUILD_ANNOUNCEMENT;
  const members = !(thread && channel.thread_metadata?.archived) && <MemberToggle channel={channel} voiceChat={voiceChat} profileDisabled={profileDisabled} />;
  return <div className="toolbar">
    {dm && <CallActions key={`call-${channel.id}`} channel={channel} />}
    {channel.type === ChannelType.DM && !!channel.safety_warnings?.length && <DirectSafety key={`safety-${channel.id}`} channel={channel} header />}
    {!dm && members}
    <ChannelSearch channel={channel} />
    {!directory && <HeaderMenu key={channel.id} badge={!forum && hasUnreadPins(channel.id)}>
      {isInterviewChannel(channel) && <InterviewButtons channelId={channel.id} />}
      {dm && members}
      {thread && <ParentButton thread={channel} />}
      {!voiceChat?.full && <TopicButton channel={channel} />}
      {!dm && !voiceChat && browser && !isForumLike(browser) && <ThreadsButton channel={browser} />}
      {voiceChat?.room && <RoomControls channel={channel} />}
      {forum && <ForumHelp channel={channel} />}
      {!dm && <NotificationsButton channel={channel} />}
      {!forum && <PinsButton channel={channel} />}
      {text && <HighlightToggle channelId={channel.id} />}
      {dm && <AddFriendsButton channel={channel} />}
      {channel.type === ChannelType.GUILD_TEXT && <TopicsToggle channelId={channel.id} />}
      {channel.type === ChannelType.GUILD_ANNOUNCEMENT && <FollowChannel channel={channel} />}
      {thread && <ThreadMenuButton thread={channel} split={false} />}
      {channel.type === ChannelType.GUILD_APP && <AppChannelActions channel={channel} expandChat={voiceChat?.open && !voiceChat.full ? () => voiceChat.showChat?.(true) : undefined} />}
      <Slot name="channel.header.toolbar" props={{ channel }} />
    </HeaderMenu>}
  </div>;
}

export function ChannelHeader({ channel, voiceChat, profileDisabled, icon }: ChannelHeaderProps) {
  const Toolbar = usePhone() ? PhoneToolbar : HeaderToolbar;
  return <section className={cx("channelHeader container themed", voiceChat?.call?.joined && "callHeader theme-dark theme-midnight images-dark")} aria-label={t("BIYAqa")}>
    <div className="upperContainer">
      {channel.type === ChannelType.GROUP_DM ? <GroupDMTitle key={channel.id} channel={channel} /> : <HeaderTitle channel={channel} icon={icon} voiceChat={voiceChat} />}
      <Toolbar channel={channel} voiceChat={voiceChat} profileDisabled={profileDisabled} />
    </div>
  </section>;
}

export { HeaderIcon } from "./HeaderIcon";
