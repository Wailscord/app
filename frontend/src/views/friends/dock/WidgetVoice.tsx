import { useState, type MouseEvent } from "react";
import { getRoute } from "@/router";
import { OverflowCount, Avatar, Popout, Tooltip } from "@/components/common";
import { canonicalGameId, gameIsRestricted } from "@/discord/games";
import { t } from "@/i18n";
import {
  GameControllerIcon, HeadphonesSlashIcon, MicrophoneSlashIcon, PhoneCallIcon, PhoneHangUpIcon, ScreenStreamIcon, VideoIcon,
} from "@/icons";
import { getActivities, getCurrentUser, getMember, getStatus, getUser, getVoiceState, getVoiceStatesForChannel, isFriend, usePresenceStore } from "@/stores";
import { getCachedGame, useCachedGameVersion } from "@/stores/actions/statusGames";
import { getLocalVoiceState, getVoiceSessionId, useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { getApplication, useApplications } from "@/stores/applications";
import { visibleServerTag } from "@/stores/primaryGuild";
import { useStageStore } from "@/stores/stage";
import { currentVoiceParticipant } from "@/stores/voiceInvites";
import { applicationIconURL, displayAvatarURL, snowflake } from "@/utils";
import { runCallShortcut } from "@/views/audio/callShortcuts";
import { joinVoiceShortcut } from "@/views/audio/GuildVoiceJoin";
import { useLiveVoice, useSessionMuted } from "@/views/audio/liveVoice";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";
import { TagLabel } from "@/views/guilds/ServerTag";
import { visibleVoiceGame } from "@/views/guilds/voiceUserActivities";
import { ActivityType } from "@/views/members/activity";
import { UserPopout } from "@/views/profile";
import { boardGameAsset } from "@/views/profile/boardMedia";
import { StyledName } from "@/views/profile/StyledName";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { roomText, visiblePeer, type Occupant, type WidgetRoom } from "./widgetChannelAccess";

function playing(id: string) {
  const status = getStatus(id);
  if (status === "offline" || status === "invisible") return;
  const activity = getActivities(id).find(a => a.application_id && (a.type === ActivityType.PLAYING || a.type === ActivityType.COMPETING));
  if (!activity?.name || !snowflake(activity.application_id)) return;
  const app = getApplication(activity.application_id);
  if (app && !visibleVoiceGame(app)) return;
  const game = getCachedGame(app && canonicalGameId(app) || activity.application_id);
  if (game && gameIsRestricted(game, getCurrentUser()?.nsfw_allowed === true)) return;
  return { name: roomText(activity.name), app, game };
}

export function VoiceSubtitle({ room }: { room: WidgetRoom }) {
  usePresenceStore(state => state.v);
  useApplications(state => state.revision);
  useCachedGameVersion();
  for (const { user } of room.occupants) {
    const game = playing(user.id);
    if (game) return <span className="wc-room-game"><GameControllerIcon size="xxs" /><span>{game.name}</span></span>;
  }
  return room.guild && roomText(room.guild.name);
}

export function VoiceFaces({ room }: { room: WidgetRoom }) {
  const users = room.occupants.toSorted((a, b) => Number(isFriend(b.user.id)) - Number(isFriend(a.user.id)));
  return <span className="wc-room-faces" role="group" aria-label={t("TxqPQR")}>
    {users.slice(0, 4).map(({ user, state }) => <Avatar size={24} key={user.id} aria-hidden
      src={displayAvatarURL(user, getMember(state.guild_id, user.id) ?? state.member, state.guild_id, false, 32)} />)}
    {users.length > 4 && <span className="body-xs/semibold"><OverflowCount count={users.length - 4} /></span>}
  </span>;
}

export function VoiceAction({ room, current, expand }: { room: WidgetRoom; current(): boolean; expand(): void }) {
  const { channel } = room;
  const call = useLiveVoice(state => state.call);
  const sessionId = useVoiceSessionId();
  useStageStore(state => state.v);
  const connected = call?.channelId === channel.id;
  const request = connected ? undefined : voiceJoinRequest(channel.id);
  if (!sessionId || (connected ? getLocalVoiceState(channel.guild_id)?.channel_id !== channel.id : !request)) return null;
  const states = getVoiceStatesForChannel(channel.id);
  function activate(event: MouseEvent) {
    event.stopPropagation();
    if (!event.isTrusted || document.hidden || !document.hasFocus() || !current() || event.detail > 1 || getVoiceSessionId() !== sessionId) return;
    if (connected) {
      if (call === useLiveVoice.getState().call && getLocalVoiceState(channel.guild_id)?.channel_id === channel.id) {
        runCallShortcut("disconnectVoice");
      }
      return;
    }
    if (!request) return;
    const route = getRoute();
    const resolve = () => {
      if (getRoute() !== route || !current() || getVoiceSessionId() !== sessionId) return;
      const live = getVoiceStatesForChannel(channel.id);
      if (states.length !== live.length || states.some(state => {
        const peer = getVoiceState(channel.guild_id, state.user_id);
        return peer?.channel_id !== channel.id || peer.session_id !== state.session_id || !currentVoiceParticipant(peer);
      })) return;
      return request();
    };
    if (!resolve()) return;
    expand();
    joinVoiceShortcut(resolve);
  }
  const label = t(connected ? "6vrfgt" : "S0W8Z5");
  const Icon = connected ? PhoneHangUpIcon : PhoneCallIcon;
  return <Tooltip text={label}><button type="button" className="wc-room-action wc-room-call" aria-label={label}
    data-connected={connected} onClick={activate}><Icon size="sm" /></button></Tooltip>;
}

export function occupantCurrent(occupant: Occupant) {
  const { user, state } = occupant;
  const now = getVoiceState(state.guild_id, user.id);
  return !hidePersonalInformation(useStreamerMode.getState()) && visiblePeer(user.id) && getUser(user.id)?.username === user.username &&
    !!now && now.channel_id === state.channel_id && now.session_id === state.session_id && now.discoverable !== false && currentVoiceParticipant(now);
}

interface RosterProps {
  room: WidgetRoom;
  current(): boolean;
  menu(event: MouseEvent, occupant: Occupant): void;
}

function VoicePeer({ occupant, current, menu }: Pick<RosterProps, "current" | "menu"> & { occupant: Occupant }) {
  const { state, user, name } = occupant;
  const member = getMember(state.guild_id, user.id) ?? state.member;
  const [shown, show] = useState(false);
  const muted = useSessionMuted(state);
  const tag = visibleServerTag(user, member);
  usePresenceStore(state => state.v);
  useApplications(state => state.revision);
  useCachedGameVersion();
  const activity = playing(user.id);
  const icon = activity?.game ? boardGameAsset(activity.game.id, activity.game.media?.icon, 32) :
    activity?.app?.icon && applicationIconURL(activity.app.id, activity.app.icon, 32);
  return <Popout position="right" spacing={24} shouldShow={shown && current() && occupantCurrent(occupant)} onRequestClose={() => show(false)}
    onRequestOpen={() => { if (current() && occupantCurrent(occupant)) show(true); }}
    renderPopout={({ closePopout }) => <UserPopout userId={user.id} guildId={state.guild_id} channelId={state.channel_id} onClose={closePopout} />}>
    <button className="wc-room-peer body-sm/medium" type="button" data-room-target aria-haspopup="dialog"
      onContextMenu={event => menu(event, occupant)} onDoubleClick={event => event.stopPropagation()}>
      <Avatar size={24} src={displayAvatarURL(user, member, state.guild_id, false, 32)} aria-hidden />
      <span className="wc-room-peer-name"><StyledName name={name} styles={member?.display_name_styles ?? user.display_name_styles} animated={false} />
        {tag && <TagLabel tag={tag} />}</span>
      <span className="wc-room-indicators">
        {state.self_stream && <ScreenStreamIcon size="xs" />}
        {state.self_video && <VideoIcon size="xs" />}
        {state.deaf || state.self_deaf ? <HeadphonesSlashIcon data-server={state.deaf} size="xs" /> :
          state.mute || state.suppress || muted ? <MicrophoneSlashIcon data-server={state.mute || state.suppress} size="xs" /> : null}
      </span>
      {icon && <img className="wc-room-game-icon" src={icon} width={16} height={16} alt={activity?.name} />}
    </button>
  </Popout>;
}

export function VoiceRoster({ room, current, menu }: RosterProps) {
  const sorted = room.occupants.toSorted((a, b) => Number(!!b.state.self_stream) - Number(!!a.state.self_stream) ||
    a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.user.id.localeCompare(b.user.id));
  return <div className="wc-room-roster" role="group" aria-label={room.name}>
    {sorted.slice(0, 25).map(peer => <VoicePeer key={peer.user.id + peer.state.session_id} occupant={peer} current={current} menu={menu} />)}
  </div>;
}
