import { lazy, Suspense, type MouseEvent, type ReactNode } from "react";
import { ChannelType, type Channel, type Message } from "@/discord/types";
import { PencilIcon, PinIcon, PollsIcon, ThreadIcon } from "@/icons";
import { Clickable, Popout, Tag, openContextMenu } from "@/components/common";
import { PinsPopout } from "@/views/pins";
import { BoostGem } from "@/views/party/Cannon";
import { openBoostPerks } from "@/views/guildSpace/boosts/BoostPerks";
import { boostLevelName } from "@/views/guildSpace/boosts/model";
import { ThreadsPopout } from "@/views/threads";
import { useUIState } from "@/views/uiState";
import { t, tx, type FormatValues, type MessageKey } from "@/i18n";
import { PollResult } from "./PollResult";
import { GreetingCTA } from "./GreetingCTA";
import { AutoModerationMessage, IncidentMessage } from "./AutoModerationMessage";
import { DiscoveryNotice, ReportOutcome } from "./ServerNotices";
import { StageSystemMessage } from "./StageSystemMessage";
import { VoiceSessionMessage } from "./VoiceSessionMessage";
import { FriendAcceptedMessage } from "./FriendAcceptedMessage";
import { ApplicationSystemMessage } from "./ApplicationSystemMessage";
import { GameChatMessage } from "./GameChatMessage";
import { RoleSubscriptionMessage } from "./RoleSubscriptionMessage";
import { PurchaseNotification } from "./PurchaseNotification";
import { PremiumNotice } from "./PremiumNotice";
import { PremiumGroupInvite } from "./PremiumGroupInvite";
import { PremiumReferral } from "./PremiumReferral";
import { GuildSpaceSystemMessage } from "./GuildSpaceSystemMessage";
import { getMember, isInterviewChannel, isThread, useCall, useCurrentUser, useGuild, useMember, useChannel, useVoiceStateStore } from "@/stores";
import { assetURL, displayName } from "@/utils";
import { useCallURL } from "@/views/audio/calls";
import { EditGroupModal } from "@/views/channelHeader/GroupDMTitle";
import { groupDMName } from "@/views/menus/groupDM";
import { openModal } from "@/views/menus/shared";
import { CallJoinLink } from "@/views/channelHeader/CallActions";
import { callHistory } from "../presentation";
import { channelPath, navigate } from "@/router";
import { ChannelContextMenu } from "@/views/menus";
import { MessageType } from "../../constants";
import { useInterview, useInterviewGuild } from "../../interview";
import { Username } from "../Header";
import { joinMessageKey } from "./replyCopy";
import { SystemRow } from "./SystemRow";

const ServerProfile = lazy(() => import("@/views/guilds/ServerProfile"));
const joinIcon = <img src={assetURL("8b9de960da063cb9.svg")} alt="" />;
const leaveIcon = <img src={assetURL("53e42368b1409f1a.svg")} alt="" />;

function CallMessage({ message, channel, values, compact }: { message: Message; channel: Channel; values: FormatValues; compact: boolean }) {
  const me = useCurrentUser();
  const call = useCall(channel.id);
  const joined = useVoiceStateStore((s) => me && s.states.get("@me")?.get(me.id)?.channel_id);
  const { missed, joinable, duration } = callHistory(message, call, me?.id, joined);
  const url = useCallURL(channel);
  const key = missed ? duration == null ? "43phHx" : "AcqBmO" : duration == null ? "LuB5RD" : "7TeC1P";
  const icon = <img src={assetURL(missed ? "6f076a64de25de4b.svg" : "61ccab047dad737a.svg")} alt="" />;
  return <SystemRow message={message} compact={compact} icon={icon}>
    {tx(key, { ...values, callDuration: duration })}
    {joinable && url && <> <CallJoinLink channel={channel} url={url} /></>}
  </SystemRow>;
}

function InterviewNotification({ channelId, label, fallback }: { channelId: string; label: MessageKey; fallback: MessageKey }) {
  const { request } = useInterview(channelId);
  const { guild, joined } = useInterviewGuild(request?.guild_id);
  if (!request || !guild) return t(fallback);
  return tx(label, {
    username: request.user.username,
    usernameHook: (children, key) => <span className="username" key={key}>{children}</span>,
    guildName: guild.name,
    $link: (children, key) => joined
      ? <a key={key} href={channelPath(guild.id)} onClick={(event) => { event.preventDefault(); navigate(channelPath(guild.id)); }}>{children}</a>
      : <span key={key}>{children}</span>,
  });
}

function recipientCopy(message: Message, channel: Channel, values: FormatValues): ReactNode {
  const added = message.type === MessageType.RECIPIENT_ADD;
  if (isThread(channel)) return tx(added ? "tusv2h" : "32QI5/", {
    actorName: values.username, actorHook: values.usernameHook,
    targetName: values.otherUsername, targetHook: values.otherUsernameHook,
  });
  const removedOther = message.mentions[0] != null && message.mentions[0].id !== message.author.id;
  return tx(added ? "MMN2Jq" : removedOther ? "L2FyVq" : "5v2xa8", values);
}

function editGroup(channel: Channel): FormatValues {
  const open = () => openModal((close) => <EditGroupModal channel={channel} fallback={groupDMName({ ...channel, name: null })} onClose={close} />);
  return {
    editGroupButton: t("5Q9+/L"), onEditGroup: "",
    $link: (children, key) => <a key={key} className="systemEditGroup" role="button" tabIndex={0} onClick={open}>{children}</a>,
  };
}

function pollTitle(message: Message) {
  const title = message.embeds[0]?.fields?.find((field) => field.name === "poll_question_text")?.value ?? "";
  const letters = [...title];
  return letters.length > 50 ? `${letters.slice(0, 49).join("").replace(/[\s.]+$/, "")}\u2026` : title;
}

function ThreadLink({ id, channel, children }: { id?: string; channel: Channel; children: ReactNode }) {
  const thread = useChannel(id);
  const open = (event: MouseEvent) => {
    if (!id) return;
    if (event.shiftKey) navigate(channelPath(channel.guild_id ?? null, id));
    else useUIState.getState().setSidePanel(channel.id, { kind: "thread", panel: { parentChannelId: channel.id, threadId: id } });
  };
  return <a role="button" tabIndex={0} onClick={open} onContextMenu={(event) => {
    if (thread && isThread(thread) && thread.parent_id === channel.id) openContextMenu(event, (close) => <ChannelContextMenu channel={thread} onClose={close} />);
  }}>{thread?.name ?? children}</a>;
}

function FollowedServer({ id, children }: { id?: string; children: ReactNode }) {
  if (!id) return children;
  return <Popout position="right" renderPopout={({ closePopout }) => <Suspense fallback={null}><ServerProfile id={id} close={closePopout} /></Suspense>}>
    <a role="button" tabIndex={0}>{children}</a>
  </Popout>;
}

function systemCopy(message: Message, channel: Channel, values: FormatValues): [ReactNode, ReactNode] | null {
  function interview(label: MessageKey, fallback: MessageKey): ReactNode {
    return isInterviewChannel(channel) && message.channel_id === channel.id
      ? <InterviewNotification channelId={channel.id} label={label} fallback={fallback} />
      : t(fallback);
  }
  const reference = message.message_reference;
  const jump = () => { if (reference?.message_id != null) navigate(channelPath(reference.guild_id ?? channel.guild_id ?? null, reference.channel_id ?? channel.id, reference.message_id)); };
  const link = (children: ReactNode, key: string, action?: string) => {
    if (action === "pins") return <Popout key={key} position="bottom" align="right" renderPopout={({ closePopout }) => <PinsPopout channel={channel} onClose={closePopout} />}><a role="button" tabIndex={0}>{children}</a></Popout>;
    if (action === "threads") return <Popout key={key} position="bottom" align="right" renderPopout={({ closePopout }) => <ThreadsPopout channel={channel} onClose={closePopout} />}><a role="button" tabIndex={0}>{children}</a></Popout>;
    if (action === "thread") return <ThreadLink key={key} id={reference?.channel_id} channel={channel}>{children}</ThreadLink>;
    return <a key={key} role="button" tabIndex={0} onClick={jump}>{children}</a>;
  };
  switch (message.type) {
    case MessageType.USER_JOIN:
      return [message.author.bot ? tx(message.actor ? "/qIck6" : "LlJum4", { username: message.actor && displayName(message.actor, getMember(channel.guild_id, message.actor.id)),
        usernameHook: (_children, key) => message.actor && <Username key={key} user={message.actor} channel={channel} />, appName: values.username, appNameHook: (_children, key) => <span key={key}><Username user={message.author} channel={channel} /><Tag type="APP" verified={((message.author.public_flags ?? 0) & 65536) !== 0} className="botTag botTagCozy" /></span> }) : tx(joinMessageKey(message.id), { ...values, $link: values.usernameHook }), joinIcon];
    case MessageType.RECIPIENT_ADD:
    case MessageType.RECIPIENT_REMOVE:
      return [recipientCopy(message, channel, values), message.type === MessageType.RECIPIENT_ADD ? joinIcon : leaveIcon];
    case MessageType.CHANNEL_NAME_CHANGE: {
      const key = channel.type === ChannelType.GROUP_DM ? message.content === "" ? "AI1ZZr" : "geP3rU" : channel.parent_id != null ? "8qFYH7" : "oItgEw";
      return [tx(key, { ...values, ...editGroup(channel), channelName: message.content }), <PencilIcon size="xs" />];
    }
    case MessageType.CHANNEL_ICON_CHANGE:
      return [tx("4wLp25", { ...values, ...editGroup(channel) }), <PencilIcon size="xs" />];
    case MessageType.CHANNEL_PINNED_MESSAGE:
      return [tx(reference != null ? "yIDvPL" : "R7vZGZ", { ...values, messageOnClick: "message", pinsActionOnClick: "pins", $link: link }), <PinIcon size="sm" />];
    case MessageType.GUILD_BOOST:
    case MessageType.GUILD_BOOST_TIER_1:
    case MessageType.GUILD_BOOST_TIER_2:
    case MessageType.GUILD_BOOST_TIER_3: {
      const multiple = Number(message.content) > 1;
      const tier = message.type > 8 && values.guildName != null;
      const boost = () => { if (channel.guild_id) openBoostPerks(channel.guild_id); };
      const copy = tx(tier ? multiple ? "PO9uJD" : "cUfTTE" : multiple ? "yfC9ds" : "57St/7", { ...values, numSubscriptions: Number(message.content) || 1, newTierName: boostLevelName(message.type - 8) });
      return [<span className="systemBoost" onClick={(event) => { if (event.target === event.currentTarget) boost(); }}>{copy}</span>,
        <Clickable aria-label={t("Gb+BJD")} onClick={boost}><BoostGem /></Clickable>];
    }
    case MessageType.CHANNEL_FOLLOW_ADD:
      return [tx("47CZc2", { ...values, webhookName: message.content, webhookNameHook: (children, key) => <FollowedServer key={key} id={reference?.guild_id}>{children}</FollowedServer> }), joinIcon];
    case MessageType.THREAD_CREATED:
      return [tx("cZ9Uf2", { ...values, actorName: values.username, actorHook: values.usernameHook, threadName: message.content, threadOnClick: "thread", viewThreadsOnClick: "threads", $link: link }), <ThreadIcon size="md" />];
    case MessageType.THREAD_STARTER_MESSAGE:
      return [t(message.referenced_message === null ? "mE3KJN" : "OCs36J"), <ThreadIcon size="md" />];
    case MessageType.GUILD_JOIN_REQUEST_ACCEPT_NOTIFICATION:
      return [interview("21R6Ch", "2VLV0d"), joinIcon];
    case MessageType.GUILD_JOIN_REQUEST_REJECT_NOTIFICATION:
      return [interview("Bz/QC2", "FVF6qU"), leaveIcon];
    case MessageType.GUILD_JOIN_REQUEST_WITHDRAWN_NOTIFICATION:
      return [interview("Kpkesg", "BMlbE7"), leaveIcon];
    case MessageType.POLL_RESULT:
      return [tx("VJcK41", { ...values, title: pollTitle(message), titleOnClick: "message", $link: link }), <PollsIcon size="xs" />];
    default:
      return null;
  }
}

export function SystemMessage({ message, channel, compact }: { message: Message; channel: Channel; compact: boolean }) {
  const guild = useGuild(channel.guild_id);
  const member = useMember(channel.guild_id, message.author.id) ?? message.member;
  const parent = useChannel(channel.parent_id);
  const other = message.mentions[0];
  const values: FormatValues = { username: displayName(message.author, member), guildName: guild?.name, usernameHook: (_children, key) => <Username key={key} user={message.author} channel={channel} />, otherUsername: other == null ? "" : displayName(other), otherUsernameHook: (_children, key) => other == null ? null : <Username key={key} user={other} channel={channel} /> };
  const type = message.type;
  if (type === MessageType.PREMIUM_REFERRAL) return <PremiumReferral message={message} channel={channel} compact={compact} />;
  if (type === MessageType.PREMIUM_GROUP_INVITE) return <PremiumGroupInvite message={message} channel={channel} compact={compact} />;
  if (type >= MessageType.GUILD_DISCOVERY_DISQUALIFIED && type <= MessageType.GUILD_DISCOVERY_GRACE_PERIOD_FINAL_WARNING) {
    return <DiscoveryNotice message={message} channel={channel} compact={compact} />;
  }
  if (type >= MessageType.STAGE_START && type <= MessageType.STAGE_TOPIC) {
    return <StageSystemMessage message={message} channel={channel} compact={compact} />;
  }
  if (type >= MessageType.GUILD_INCIDENT_ALERT_MODE_ENABLED && type <= MessageType.GUILD_INCIDENT_REPORT_FALSE_ALARM) {
    return <IncidentMessage message={message} channel={channel} compact={compact} values={values} />;
  }
  if (type >= MessageType.REPORT_TO_MOD_DELETED_MESSAGE && type <= MessageType.REPORT_TO_MOD_CLOSED_REPORT) {
    return <ReportOutcome message={message} channel={channel} values={values} compact={compact} />;
  }
  if (type === MessageType.GUILD_STREAM || type === MessageType.VOICE_SESSION) {
    return <VoiceSessionMessage message={message} channel={channel} compact={compact} />;
  }
  if (type === MessageType.NITRO_NOTIFICATION || type === MessageType.GIFTING_PROMPT) {
    return <PremiumNotice message={message} channel={channel} compact={compact} />;
  }
  if (type === MessageType.CHANNEL_LINKED_TO_LOBBY || type === MessageType.IN_GAME_MESSAGE_NUX) {
    return <GameChatMessage message={message} channel={channel} compact={compact} />;
  }
  if (type === MessageType.FRIEND_REQUEST_ACCEPTED) return <FriendAcceptedMessage message={message} channel={channel} compact={compact} />;
  if (message.type === MessageType.CALL) return <CallMessage message={message} channel={channel} values={values} compact={compact} />;
  if (message.type === MessageType.AUTO_MODERATION_ACTION) return <AutoModerationMessage message={message} channel={channel} compact={compact} />;
  if (message.type === MessageType.ROLE_SUBSCRIPTION_PURCHASE) return <RoleSubscriptionMessage message={message} channel={channel} compact={compact} />;
  if (message.type === MessageType.PURCHASE_NOTIFICATION) return <PurchaseNotification message={message} channel={channel} compact={compact} />;
  if (message.type === MessageType.GUILD_SPACE_MESSAGE) return <GuildSpaceSystemMessage message={message} channel={channel} compact={compact} />;
  if (message.type === MessageType.GUILD_APPLICATION_PREMIUM_SUBSCRIPTION ||
    message.type === MessageType.PRIVATE_CHANNEL_INTEGRATION_ADDED ||
    message.type === MessageType.PRIVATE_CHANNEL_INTEGRATION_REMOVED) {
    return <ApplicationSystemMessage message={message} channel={channel} compact={compact} />;
  }
  const result = systemCopy(message, channel, values);
  if (result == null) return null;
  const renamedPost = message.type === MessageType.CHANNEL_NAME_CHANGE && (parent?.type === ChannelType.GUILD_FORUM || parent?.type === ChannelType.GUILD_MEDIA);
  return <>
    <SystemRow message={message} compact={compact} icon={result[1]} accessory={message.type === MessageType.POLL_RESULT ? <PollResult message={message} /> : undefined}>
      {renamedPost ? tx("SOQ4hJ", { ...values, channelName: message.content }) : result[0]}
    </SystemRow>
    {message.type === MessageType.USER_JOIN && !message.author.bot && message.channel_id === channel.id && <GreetingCTA key={message.id} message={message} />}
  </>;
}
