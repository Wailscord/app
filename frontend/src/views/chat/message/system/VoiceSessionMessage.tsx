import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Popout, Scroller, Text, Tooltip } from "@/components/common";
import { ChannelType, type Channel, type Message, type User } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ScreenStreamIcon, ScreenXIcon, VoiceNormalIcon } from "@/icons";
import { watchAfterVoiceJoin } from "@/markdown/voiceInvite";
import { channelPath, getRoute, navigate } from "@/router";
import { getVoiceSessionId, useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { useAccess } from "@/stores/channelAccess";
import { useGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { getMember, useMemberStore } from "@/stores/member";
import { getMessage } from "@/stores/message";
import { useActivities } from "@/stores/presence";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { useSelectedGuildId } from "@/stores/selected";
import { useStage } from "@/stores/stage";
import { useUserStore } from "@/stores/user";
import { liveInviteStream, useVoiceInviteState, voiceInviteChannel, type VoiceInviteTarget } from "@/stores/voiceInvites";
import { getVoiceState } from "@/stores/voiceState";
import { displayAvatarURL, guildIconURL } from "@/utils/cdn";
import { displayName } from "@/utils/names";
import { joinVoiceShortcut } from "@/views/audio/GuildVoiceJoin";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";
import { useWatchLabels } from "@/views/audio/watchLabels";
import { useWatching, watchStream } from "@/views/audio/watchStream";
import { channelTypeIcon } from "@/views/guilds/ChannelIcon";
import { guildAcronym } from "@/views/guilds/ordering";
import { UserPopout } from "@/views/profile";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { MessageType } from "../../constants";
import { Username } from "../Header";
import { SystemRow } from "./SystemRow";
import { guildStreamData, voiceSessionChannel, voiceSessionData, guildNoticeAccount } from "./voiceSessionCopy";
import "./voiceSession.css";

type Props = { message: Message; channel: Channel; compact: boolean };
type RoomProps = { message: Message; channel: Channel; account: string; target: VoiceInviteTarget };

function ParticipantList({ users, channel }: { users: User[]; channel: Channel }) {
  return <Scroller className="voiceSessionParticipants" role="list" aria-label={t("jNqDh/")} onClick={(event) => event.stopPropagation()}>
    {users.map((user) => {
      const member = getMember(channel.guild_id, user.id);
      return <div key={user.id} role="listitem">
        <Popout position="left" renderPopout={({ closePopout }) => <UserPopout userId={user.id} guildId={channel.guild_id} channelId={channel.id} onClose={closePopout} />}>
          <button type="button" className="voiceSessionParticipant">
            <img width={24} height={24} src={displayAvatarURL(user, member, channel.guild_id, false, 24)} alt="" />
            <Text variant="body-sm/semibold" lineClamp={1}>{displayName(user, member)}</Text>
          </button>
        </Popout>
      </div>;
    })}
  </Scroller>;
}

function LiveParticipants({ users, channel }: { users: User[]; channel: Channel }) {
  if (!users.length) return null;
  const overflow = users.length > 6 ? users.length - 5 : 0;
  return <div className="voiceSessionFaces" role="group" aria-label={t("jNqDh/")}>
    {(overflow ? users.slice(0, 5) : users).map((user) => {
      const member = getMember(channel.guild_id, user.id);
      const name = displayName(user, member);
      return <Tooltip key={user.id} text={name}>
        <img width={32} height={32} src={displayAvatarURL(user, member, channel.guild_id, false, 32)} alt={name} />
      </Tooltip>;
    })}
    {overflow > 0 && <Popout renderPopout={() => <ParticipantList users={users} channel={channel} />}>
      <button type="button" aria-label={t("R8Z8Qr", { count: overflow })} className="body-sm/medium">{overflow > 99 ? ">99" : `+${overflow}`}</button>
    </Popout>}
  </div>;
}

function useRoomActions({ message, channel, account, target }: RoomProps, close?: () => void) {
  const state = useVoiceInviteState(target);
  const stage = useStage(target.channelId);
  const room = state.channel;
  const stageRoom = target.channelType === ChannelType.GUILD_STAGE_VOICE;
  const owner = target.streamUserId ?? state.participants.find((user) => getVoiceState(target.guildId, user.id)?.self_stream)?.id;
  const playback = useWatching(s => s.streams.find(w => w.ownerId === owner));
  const streamTarget = owner && { ...target, streamUserId: owner };
  const stream = target.streamUserId ? state.stream : streamTarget ? liveInviteStream(streamTarget) : undefined;
  const own = stream?.user_id === account;
  const watching = stream && state.connected && playback?.account === account && playback.channelId === target.channelId &&
    playback.ownerId === stream.user_id && playback.sessionId === stream.session_id;
  const sessionId = getVoiceSessionId();
  const { authSession } = useUserStore.getState();
  const { generation } = useLurkingStore.getState();
  const request = room && !state.connected && state.canJoin && (!stageRoom || stage?.guild_id === target.guildId) && voiceJoinRequest(room.id);

  function activate(watch: boolean, add = false) {
    let origin = getRoute();
    function current() {
      const latest = getMessage(channel.id, message.id);
      return getRoute() === origin && authSession === useUserStore.getState().authSession && generation === useLurkingStore.getState().generation &&
        sessionId === getVoiceSessionId() && !hidePersonalInformation(useStreamerMode.getState()) &&
        latest?.type === message.type && latest.author.id === message.author.id && latest.call?.ended_timestamp == null &&
        !isBlockedOrIgnored(latest.author.id) && guildNoticeAccount(latest, channel) === account &&
        voiceSessionChannel(latest, channel)?.id === target.channelId && !!voiceInviteChannel(target);
    }
    if (!sessionId || !current() || (!state.connected && (!request || !request()))) return;
    if (watch && (!streamTarget || !stream || liveInviteStream(streamTarget)?.session_id !== stream.session_id)) return;
    close?.();
    navigate(channelPath(target.guildId, target.channelId));
    origin = getRoute();
    if (state.connected) {
      if (watch && stream && !own && !watching && current()) watchStream(target.channelId, stream, add);
      return;
    }
    if (!request) return;
    if (watch && streamTarget && stream) {
      void watchAfterVoiceJoin(streamTarget, stream, sessionId, current, new AbortController().signal,
        (valid) => joinVoiceShortcut(() => valid() ? request() : undefined));
    } else joinVoiceShortcut(() => current() ? request() : undefined);
  }

  return { room, state, stream, own, watching, request, stageRoom, activate };
}

function RoomPreview({ close, ...props }: RoomProps & { close(): void }) {
  const { room, state, stream, own, watching, request, stageRoom, activate } = useRoomActions(props, close);
  const { label, description, blocked } = useWatchLabels({ channel: room, own, watching: !!watching, connected: state.connected, canJoin: !!request });
  const guild = useGuild(props.target.guildId);
  const selected = useSelectedGuildId();
  if (!room || !guild) return null;
  const otherGuild = selected !== guild.id;
  const Icon = channelTypeIcon(room, guild);
  const name = <div className="voiceSessionName">
    <Icon size={otherGuild ? "xxs" : "sm"} color="var(--icon-voice-connected)" />
    <Text variant={otherGuild ? "body-xs/medium" : "body-sm/medium"} color={otherGuild ? "text-muted" : "text-strong"} lineClamp={1}>{room.name}</Text>
  </div>;
  return <div className="voiceSessionPreview">
    <div className="voiceSessionHeader">{otherGuild ? <>
      <span aria-hidden>{guild.icon ? <img width={32} height={32} src={guildIconURL(guild, 64)} alt="" /> : guildAcronym(guild.name)}</span>
      <div><Text variant="body-xs/medium" lineClamp={1}>{guild.name}</Text>{name}</div>
    </> : name}</div>
    <div className="voiceSessionBody">
      {stream && <section>
        <Text variant="body-xs/medium" color="text-muted">{t("HV97U/")}</Text>
        <button type="button" className="voiceSessionStream" disabled={blocked || !state.connected && (!request || own)} aria-label={description} onClick={event => activate(true, event.shiftKey)}>
          <ScreenStreamIcon size="md" /><Text variant="body-sm/semibold">{label}</Text>
        </button>
      </section>}
      <section>
        <Text variant="body-xs/medium" color="text-muted">{t(stageRoom ? "QygGCN" : "msxteM")}</Text>
        <LiveParticipants users={state.participants} channel={room} />
      </section>
      <Button fullWidth size="small" variant={state.connected ? "secondary" : "success"} disabled={!state.connected && !request} onClick={() => activate(false)}>
        {t(state.connected ? "3xjX0U" : "VJlc0S")}
      </Button>
    </div>
  </div>;
}

function RoomTrigger({ children, label, ...props }: RoomProps & { children: ReactNode; label?: string }) {
  const [shown, setShown] = useState(false);
  const timer = useRef<number>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  function toggle(open: boolean, delay = 0) {
    clearTimeout(timer.current);
    if (delay) timer.current = window.setTimeout(() => setShown(open), delay);
    else setShown(open);
  }
  return <Popout shouldShow={shown} onRequestOpen={() => toggle(true)} onRequestClose={() => toggle(false)}
    renderPopout={({ closePopout }) => <div onMouseEnter={() => toggle(true)} onMouseLeave={() => toggle(false, 175)}
      onFocus={() => toggle(true)} onClick={(event) => event.stopPropagation()}>
      <RoomPreview {...props} close={closePopout} />
    </div>}>
    <button type="button" className={label ? "voiceSessionIcon" : "voiceSessionLink"} aria-label={label} onMouseEnter={() => toggle(true, 50)} onMouseLeave={() => toggle(false, 175)}>{children}</button>
  </Popout>;
}

function GuildStream(props: RoomProps & { compact: boolean; username: string }) {
  const { message, channel, compact, username } = props;
  const { state, stream, own, request, activate } = useRoomActions(props);
  const activity = useActivities(message.author.id).find((a) => a.type === 0);
  if (!stream) return null;
  const join = !own && (state.connected || !!request);
  return <SystemRow message={message} compact={compact} icon={<ScreenStreamIcon size="sm" />}>
    {tx("FKXvaI", { username, activityName: activity?.name ?? "unknown", onJoinStream: "watch",
      usernameHook: (_text, key) => <Username key={key} user={message.author} channel={channel} />,
      $link: (text, key) => join && <button type="button" className="voiceSessionLink" key={key} onClick={event => activate(true, event.shiftKey)}>{text}</button>,
    })}
  </SystemRow>;
}

export function VoiceSessionMessage({ message, channel, compact }: Props) {
  const account = useAccess(() => guildNoticeAccount(message, channel));
  const room = useAccess(() => voiceSessionChannel(message, channel));
  const hidden = useStreamerMode(hidePersonalInformation);
  useVoiceSessionId();
  useLurkingStore((s) => s.generation);
  useUserStore((s) => s.authSession);
  useMemberStore((s) => s.v);
  useRelationshipStore((s) => s.v);
  useUserStore((s) => s.v);
  if (!account || isBlockedOrIgnored(message.author.id)) return null;
  if (message.type === MessageType.GUILD_STREAM) {
    if (!room?.guild_id || hidden) return null;
    const target = { guildId: room.guild_id, channelId: room.id, channelType: room.type, streamUserId: message.author.id };
    const values = guildStreamData(message, channel);
    if (!values) return null;
    if (values.duration == null) {
      return <GuildStream message={message} channel={channel} account={account} target={target} username={values.username} compact={compact} />;
    }
    return <SystemRow message={message} compact={compact} icon={<ScreenXIcon size="custom" width={20} height={20} />}>
      {tx("NEFxtd", { ...values, channelName: room.name ?? "",
        usernameHook: (_text, key) => <Username key={key} user={message.author} channel={channel} />,
      })}
    </SystemRow>;
  }
  const { users, values } = voiceSessionData(message, channel, room);
  const target = !hidden && room?.guild_id && message.call?.ended_timestamp == null
    ? { guildId: room.guild_id, channelId: room.id, channelType: room.type } : null;
  const active = target && voiceInviteChannel(target) ? { message, channel, account, target } : null;
  const icon = <VoiceNormalIcon size="md" color="var(--status-positive)" />;
  const profile = (index: number) => (_children: ReactNode, key: string) => users[index] && <Username key={key} user={users[index]} channel={channel} />;
  return <SystemRow message={message} compact={compact} icon={active ? <RoomTrigger {...active} label={room?.name ?? t("msxteM")}>{icon}</RoomTrigger> : icon}>
    {values.duration == null ? tx("eX6e/3", {
      username: values.username, usernameHook: profile(0),
      channelHook: (children, key) => active ? <RoomTrigger key={key} {...active}>{children}</RoomTrigger> : children,
    }) : tx("YUbgR8", {
      ...values, usernameHook: profile(0), username2Hook: profile(1), username3Hook: profile(2),
      othersHook: (children, key) => <Popout key={key} renderPopout={() => <ParticipantList users={users} channel={channel} />}>
        <button type="button" className="voiceSessionLink">{children}</button>
      </Popout>,
    })}
  </SystemRow>;
}
