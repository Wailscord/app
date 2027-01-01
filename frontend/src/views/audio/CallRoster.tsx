import { useContext, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Avatar, Button, Heading, Tooltip, openContextMenu } from "@/components/common";
import { useConfettiWhen, useVoiceShake } from "@/views/party/triggers";
import { ChannelType, type Channel, type User, type VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { ChevronSmallDownIcon, GroupIcon, MoreHorizontalIcon, SoundboardDenyIcon, VideoSlashIcon } from "@/icons";
import { getCurrentUserId, useCall, useRelationship, useRelationshipStore, useUserStore } from "@/stores";
import { useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { noRooms, useChannelRooms } from "@/stores/channelRooms";
import { useParticipantAudio } from "@/stores/participantAudio";
import { cameraHidden, setVideosOnly, useParticipantVideo, videoParticipants } from "@/stores/participantVideo";
import { defaultAvatarURL, displayAvatarURL, displayName } from "@/utils";
import { rgbHex } from "@/utils/profileColors";
import { UserContextMenu } from "@/views/profile/UserContextMenu";
import { useAvatarPalette } from "@/views/profile/useAvatarPalette";
import { StreamGame, TileGame, TileGift } from "@/views/gameProfile/commerce/CallGift";
import { ActivityTile } from "./ActivityTile";
import { BackgroundWarning, CameraTile } from "./CallCamera";
import { automaticFocus, callTileWidth } from "./callGrid";
import { canJoinCall } from "./calls";
import { detached } from "./detached/target";
import { useDetached } from "./detached/windows";
import { useLiveVoice, useSessionMuted } from "./liveVoice";
import { openParticipantMenuAt, participantMenuProps } from "./ParticipantMenu";
import type { PictureFocus } from "./pictureSource";
import { useScreenShare } from "./shareScreen";
import { useSpeakingProps } from "./speaking";
import { CallHeaderContext } from "./CallHeaderSlots";
import { HeaderSpeakers } from "./HeaderSpeakers";
import { isStreamOwner, StreamTile, useTileIdentity } from "./StreamTile";
import { WatchingIndicator } from "./StreamViewers";
import { TileButton } from "./TileButton";
import { CameraIndicator } from "./VideoMenu";
import { voiceStatusOf } from "./voiceStatusOf";
import { VoiceEffectTarget, type VoiceEffectTargets } from "./VoiceEffectLayer";
import { VerifiedShield } from "./VoiceVerification";
import { useWatching } from "./watchStream";
import "./callRoster.css";

function TileStatus({ state }: { state: VoiceState }) {
  const audio = useParticipantAudio((s) => s.users.get(state.user_id));
  const status = voiceStatusOf({ ...state, self_mute: useSessionMuted(state) }, !!audio?.muted) ??
    (audio?.soundboardMuted ? { icon: SoundboardDenyIcon, label: "9bJYWN" as const } : undefined);
  if (!status) return null;
  const { icon: Icon, label } = status;
  return <span role="img" aria-label={t(label)} className="tileStatus tileSound"><Icon size="xs" /></span>;
}

interface TileProps {
  channel: Channel;
  state: VoiceState;
  compact: boolean;
  focused: boolean;
  targets?: VoiceEffectTargets;
  detachedTile?: boolean;
  select(): void;
}

export function CallTile({ channel, state, compact, focused, targets, detachedTile, select }: TileProps) {
  const id = state.user_id;
  const { member, user, name } = useTileIdentity(channel, state);
  const speech = useSpeakingProps(id, channel.id);
  const hidden = cameraHidden(id);
  const avatar = user ? displayAvatarURL(user, member, channel.guild_id) : defaultAvatarURL(id);
  const [color] = useAvatarPalette(compact ? undefined : avatar);
  const action = t(focused ? "3jrUBj" : "77cRN4");
  const tile = useRef<HTMLButtonElement>(null);
  useVoiceShake(tile, speech != null);
  useConfettiWhen(tile, "callTile", focused, 4);
  const playing = !compact && !detachedTile;
  const { onContextMenu, "data-voice-user": voiceUser, ...menu } = participantMenuProps(channel, state, compact || detachedTile ? undefined : { focused, toggle: select });
  const menuButton = useRef<HTMLButtonElement>(null);
  return <div className="callTile" data-focused={focused} data-voice-user={voiceUser} onContextMenu={onContextMenu} {...speech}
    style={compact ? undefined : { backgroundColor: rgbHex(color) }}>
    <button ref={tile} type="button" className="callTileSelect wc-focus-ring" {...menu} aria-pressed={focused} aria-label={t("iC/x/Q", { username: user?.username ?? name })}
      title={`${name} (${action})`} onClick={select} />
    <Avatar src={avatar} size={80} aria-hidden />
    {state.self_video && !hidden && <CameraTile key={state.session_id} channelId={channel.id} userId={id} self={id === getCurrentUserId()} />}
    {targets && !hidden && <VoiceEffectTarget targets={targets} state={state} name={name} />}
    <div className="tileLabels">
      <span className="tileLabel body-md/normal">
        <TileStatus state={state} />
        {state.self_video && hidden && <CameraIndicator user={id} className="tileStatus" />}
        <span className="tileName">{name}</span>
        <WatchingIndicator state={state} className="tileStatus" />
        <VerifiedShield user={id} className="tileStatus" />
        {id === getCurrentUserId() && <BackgroundWarning state={state} />}
      </span>
      {playing && <TileGame userId={id} />}
    </div>
    {playing && <div className="tileActions">
      <TileGift userId={id} />
      {!focused && <TileButton ref={menuButton} label={t("+1H47t")} icon={MoreHorizontalIcon} aria-haspopup="menu" onClick={() => {
        if (menuButton.current) openParticipantMenuAt(menuButton.current);
      }} />}
    </div>}
  </div>;
}

function RingingTile({ channel, user }: { channel: Channel; user: User }) {
  const relationship = useRelationship(user.id);
  return <div className="callTile callRingingTile" role="group" aria-label={t("iC/x/Q", { username: user.username })}
    onContextMenu={(event) => openContextMenu(event, (close) => <UserContextMenu user={user} channelId={channel.id} onClose={close} />)}>
    <Avatar src={displayAvatarURL(user, undefined, null)} size={80} aria-hidden />
    <span className="tileLabel body-md/normal"><span className="tileName">{displayName(user, null, relationship)}</span></span>
  </div>;
}

function useRinging(channel: Channel, all: VoiceState[]): User[] {
  const ringing = useCall(channel.id)?.ringing;
  const users = useUserStore((s) => ringing?.length ? s.users : undefined);
  return useMemo(() => (ringing ?? []).flatMap((id) => all.some((state) => state.user_id === id) ? [] : users?.get(id) ?? []), [ringing, users, all]);
}

function useGrid(count: number) {
  const grid = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const node = grid.current;
    if (!node || !count) return;
    setWidth(callTileWidth(count, node.clientWidth, node.clientHeight));
    const observer = new (node.ownerDocument.defaultView ?? window).ResizeObserver(([{ contentRect }]) => {
      setWidth(callTileWidth(count, contentRect.width, contentRect.height));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [count]);
  return { grid, width };
}

export interface CallRosterState {
  states: VoiceState[];
  streams: VoiceState[];
  focus?: VoiceState;
  stream: boolean;
  hidden: boolean;
  targets: VoiceEffectTargets;
  effectSession?: string;
  allDetached: boolean;
  focusTile(state: VoiceState, stream: boolean, enabled: boolean): void;
  hide(hidden: boolean): void;
  toggleGrid(): void;
}

export function useCallRoster(channel: Channel, all: VoiceState[], inactive = false): CallRosterState {
  const windows = useDetached();
  const revision = useParticipantVideo((s) => s.v);
  const relationships = useRelationshipStore((s) => s.v);
  const connected = useLiveVoice((s) => s.call?.channelId === channel.id && s.call.phase === "connected");
  const sessionId = useVoiceSessionId();
  const sharing = useScreenShare(s => s.channelId === channel.id && !!s.share);
  const me = getCurrentUserId();
  const [targets] = useState<VoiceEffectTargets>(() => ({ users: new Map() }));
  const { states, streams, effectSession, allDetached } = useMemo(() => {
    const joined = connected && sessionId && all.some((v) => v.user_id === me && v.session_id === sessionId);
    const participants = videoParticipants(channel.id, all);
    const only = useParticipantVideo.getState().videosOnly.has(channel.id);
    const people = only ? participants.filter(v => v.self_video && !cameraHidden(v.user_id)) : participants;
    const live = joined ? participants.filter(v => v.user_id === me ? sharing && v.session_id === sessionId && v.self_stream :
      isStreamOwner(v) && (channel.guild_id || canJoinCall(channel, v.user_id))) : [];
    const states = windows.length ? people.filter(v => !detached(windows, channel.id, v)) : people;
    const streams = windows.length ? live.filter(v => !detached(windows, channel.id, v, true)) : live;
    return {
      effectSession: joined ? `${me}:${sessionId}` : undefined,
      allDetached: !states.length && !streams.length && !!(people.length || live.length),
      states, streams,
    };
  }, [all, channel, revision, relationships, connected, sessionId, me, windows, sharing]);
  const watching = useWatching(s => s.streams.findLast(w => w.channelId === channel.id &&
    streams.some(peer => peer.user_id === w.ownerId && peer.session_id === w.sessionId)));
  const [selected, select] = useState<PictureFocus | "auto" | "grid" | undefined>(() => connected ? useLiveVoice.getState().focus : undefined);
  const [hidden, hide] = useState(false);
  const automatic = selected === "auto" || (selected == null && channel.type === ChannelType.DM &&
    (streams.length > 0 || states.some((s) => s.self_video)));
  const target = automatic ? automaticFocus(states, streams, me, watching) : undefined;
  const manual = typeof selected === "object" ? selected : undefined;
  const stream = manual?.stream ?? target?.stream ?? false;
  const focus = manual ? (stream ? streams : states).find((v) =>
    v.user_id === manual.user_id && v.session_id === manual.session_id) : target?.state;
  if (manual && !focus) select("grid");
  useLayoutEffect(() => {
    if (connected && !inactive) useLiveVoice.setState({ focus: manual });
  }, [connected, inactive, manual]);
  function focusTile(state: VoiceState, stream: boolean, enabled: boolean) {
    select(enabled ? { user_id: state.user_id, session_id: state.session_id, stream } : "grid");
    hide(false);
  }
  function toggleGrid() {
    select(focus ? "grid" : "auto");
    hide(false);
  }
  return { states, streams, focus, stream, focusTile, hidden, hide, toggleGrid, targets, effectSession, allDetached };
}

interface RosterProps {
  channel: Channel;
  roster: CallRosterState;
  compact: boolean;
  extra?: (width: number) => ReactNode;
}

export function CallRoster({ channel, roster, compact, extra }: RosterProps) {
  const { states, streams, focus, stream, focusTile, hidden, hide } = roster;
  const header = useContext(CallHeaderContext);
  const ringing = useRinging(channel, states);
  const rooms = useChannelRooms(channel).get(channel.id) ?? noRooms;
  const count = states.length + streams.length;
  const mode = focus ? "focus" : compact ? "compact" : "grid";
  const { grid, width } = useGrid(mode === "grid" ? count + ringing.length + rooms.length + (extra ? 1 : 0) : 0);
  const showStrip = !!focus && count > 1;
  const label = t(hidden ? "vZiwmG" : "QJMRUB");
  if (roster.allDetached) return <div className="callRoster callRosterEmpty scroller-thin">
    <Heading variant="heading-lg/medium" color="none">{t("KIConm")}</Heading>
  </div>;
  if (!count && useParticipantVideo.getState().videosOnly.has(channel.id)) {
    const account = useParticipantVideo.getState().account;
    return <div className="callRoster callRosterEmpty scroller-thin">
      <VideoSlashIcon size="lg" />
      <Heading variant="heading-lg/medium" color="none">{t("ilLVLr")}</Heading>
      <Button variant="secondary" onClick={() => setVideosOnly(account, channel.id, false)}>{t("kLQySL")}</Button>
    </div>;
  }
  return <div className="callRoster" data-mode={mode} data-strip={showStrip && !hidden}>
    <div className="callTiles scroller-thin" role="group" aria-label={t("jNqDh/")} ref={grid}
      style={{ "--call-tile-width": `${width}px` } as CSSProperties}>
      {streams.map((state) => <StreamTile key={`${state.user_id}:${state.session_id}`} channel={channel} state={state}
        focused={stream && state === focus} select={(enabled) => focusTile(state, true, enabled)} />)}
      {states.map((state) => {
        const focused = !stream && state === focus;
        return <CallTile key={state.user_id} channel={channel} state={state} compact={mode === "compact"}
          targets={roster.effectSession && (!focus || !hidden || focused) ? roster.targets : undefined}
          focused={focused} select={() => focusTile(state, false, !focused)} />;
      })}
      {mode !== "focus" && ringing.map((user) => <RingingTile key={user.id} channel={channel} user={user} />)}
      {mode === "grid" && width > 0 && <>
        {rooms.map((room) => <ActivityTile key={room.app.id} channel={channel} room={room} width={width} />)}
        {extra?.(width)}
      </>}
    </div>
    {focus && count > 1 && <Tooltip text={label}>
      <button type="button" className="callMembers wc-focus-ring" aria-label={label} aria-expanded={!hidden} onClick={() => hide(!hidden)}>
        <ChevronSmallDownIcon size="md" /><GroupIcon size="md" />
      </button>
    </Tooltip>}
    {focus && !header && <div className="callFocusActions">
      {showStrip && hidden && <HeaderSpeakers channel={channel} />}
      {stream && <StreamGame userId={focus.user_id} />}
    </div>}
  </div>;
}
