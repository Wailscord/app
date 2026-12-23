import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Avatar, ContextMenu, MenuItem, Popout, Tooltip } from "@/components/common";
import { useModalOpen } from "@/components/common/Modal";
import { ChannelType, type Channel, type VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { ArrowSmallLeftIcon, MoreVerticalIcon, PauseIcon, PhoneHangUpIcon, PlayIcon, ScreenXIcon, VoiceNormalIcon, VoiceXIcon } from "@/icons";
import { useMainActivityStore } from "@/stores/actions/mainActivity";
import { stageAgeRestricted } from "@/stores/actions/stage";
import { useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { useChannel } from "@/stores/channel";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { cameraHidden, useParticipantVideo } from "@/stores/participantVideo";
import { useRelationshipStore } from "@/stores/relationship";
import { useRolePreview } from "@/stores/rolePreview";
import { useSelectedChannelId } from "@/stores/selected";
import { stageRole, stageSession, useStageStore } from "@/stores/stage";
import { useUserStore } from "@/stores/user";
import { useVoiceStatesForChannel } from "@/stores/voiceState";
import { defaultAvatarURL, displayAvatarURL } from "@/utils";
import { useSettingsModal } from "@/views/settings/store";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { CameraTile } from "./CallCamera";
import { detached } from "./detached/target";
import { useDetached } from "./detached/windows";
import { canJoinCall, useCallURL } from "./calls";
import { runCallShortcut } from "./callShortcuts";
import { pictureConnection, useLiveVoice, type LiveCall } from "./liveVoice";
import { usePicturePosition } from "./picturePosition";
import { pictureSource, useCameraSpeaker, type PictureSource } from "./pictureSource";
import { useCallName } from "./ScreenShare";
import { stopSharing, toggleShareControl, useScreenShare } from "./shareScreen";
import { SharePreview } from "./SharePreview";
import { isStreamOwner, StreamPlayback, useTileIdentity } from "./StreamTile";
import { StreamViewers } from "./StreamViewers";
import { stopWatching, useWatching } from "./watchStream";
import "./callPicture.css";

function PictureButton({ label, run, children }: { label: string; run(): void; children: ReactNode }) {
  return <Tooltip text={label}><button type="button" className="wc-focus-ring" aria-label={label} onClick={event => {
    if (event.isTrusted) run();
  }}>{children}</button></Tooltip>;
}

function StreamButtons({ channel, own, state }: { channel: Channel; own: boolean; state: VoiceState }) {
  const screen = useScreenShare();
  const watch = useWatching(s => s.streams.find(w => w.ownerId === state.user_id && w.sessionId === state.session_id));
  const stream = own ? screen : watch;
  if (!stream || stream.channelId !== channel.id) return null;
  const Icon = stream.paused ? PlayIcon : PauseIcon;
  const SoundIcon = screen.sound === "on" ? VoiceNormalIcon : VoiceXIcon;
  const current = () => own ? screen === useScreenShare.getState() : !!watch && useWatching.getState().streams.includes(watch);
  return <>
    {stream.viewers && <StreamViewers channel={channel} viewers={stream.viewers} compact />}
    {own && stream.phase === "connected" && screen.sound && <PictureButton
      label={`${t("GnQui9")}: ${t(screen.sound === "on" ? "HITUcR" : "l3z++I")}`}
      run={() => { if (current()) toggleShareControl("sound"); }}><SoundIcon size="refresh_sm" /></PictureButton>}
    {own && stream.phase === "connected" && <PictureButton label={t(stream.paused ? "YGm6SZ" : "TVAd5J")}
      run={() => { if (current()) toggleShareControl("pause"); }}><Icon size="refresh_sm" /></PictureButton>}
    <PictureButton label={t(own ? "S5anIc" : "q3O3J8")} run={() => {
      if (current()) { if (own) stopSharing(); else if (watch) stopWatching(watch.watch); }
    }}><ScreenXIcon size="refresh_sm" /></PictureButton>
  </>;
}

function StreamPicture({ channel, own, name, state }: { channel: Channel; own: boolean; name: string; state: VoiceState }) {
  const screen = useScreenShare();
  const watch = useWatching(s => s.streams.find(w => w.ownerId === state.user_id && w.sessionId === state.session_id));
  const stream = own ? screen : watch;
  if (!stream || stream.channelId !== channel.id) return null;
  if (stream.reconnecting || stream.paused) return <div className="callPictureMessage" role="status">
    {t(stream.reconnecting ? "pdFFK+" : "5q17w5")}
    <small>{stream.reconnecting ? t("+PuO2N") : own ? t("LV1NSN") : t("meVVlb", { username: name })}</small>
  </div>;
  if (stream.phase !== "connected") return <div className="callPictureMessage" role="status">{t("MzW9sN")}</div>;
  if (own) return screen.share && !screen.hidden && <SharePreview key={screen.share} share={screen.share} />;
  return watch && <StreamPlayback key={watch.watch} watch={watch.watch} owner={watch.ownerId} connected paused={false} />;
}

function SwitchItem({ channel, state, close }: { channel: Channel; state: VoiceState; close(): void }) {
  const { name } = useTileIdentity(channel, state);
  return <MenuItem id={`${state.user_id}:${state.session_id}`} label={t("sqmFRg", { username: name })} action={() => {
    useLiveVoice.setState({ focus: { user_id: state.user_id, session_id: state.session_id, stream: true } });
    close();
  }} />;
}

function SwitchStream({ channel, watched, shown }: { channel: Channel; watched: VoiceState[]; shown?: VoiceState }) {
  if (watched.length < 2) return null;
  return <Popout position="bottom" renderPopout={({ closePopout }) => <ContextMenu inline aria-label={t("+1H47t")} onClose={closePopout}>
    {watched.map((state) => state !== shown && <SwitchItem key={state.user_id} channel={channel} state={state} close={closePopout} />)}
  </ContextMenu>}>
    <button type="button" className="wc-focus-ring" aria-label={t("+1H47t")} aria-haspopup="menu"><MoreVerticalIcon size="refresh_sm" /></button>
  </Popout>;
}

interface PictureProps {
  channel: Channel;
  source: PictureSource;
  connection: string;
  self: VoiceState;
  watched: VoiceState[];
}

function Picture({ channel, source, connection, self, watched }: PictureProps) {
  const { state, kind } = source;
  const { member, user, name } = useTileIdentity(channel, state);
  const title = useCallName(channel);
  const { position, handle } = usePicturePosition();
  const [idle, hide] = useState(true);
  const timer = useRef<number>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  function wake() {
    hide(false);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => hide(true), 1800);
  }
  function expand(event: MouseEvent) {
    if (!event.isTrusted || pictureConnection(channel.id) !== connection) return;
    if (kind === "watch") useLiveVoice.setState({ focus: { user_id: state.user_id, session_id: state.session_id, stream: true } });
    runCallShortcut("returnToVoice");
  }
  return <div className="callPicturePlane"><div {...position} className="callPicture" role="group" aria-label={t("7AWk50")}
    onDoubleClick={e => { if (!(e.target as Element).closest("button, [data-resize]")) expand(e); }}>
    <div className="callPictureContent" data-idle={idle} onMouseMove={wake} onMouseLeave={() => hide(true)}>
      {kind === "camera" ? <>
        <Avatar src={user ? displayAvatarURL(user, member, channel.guild_id) : defaultAvatarURL(state.user_id)} size={80} aria-hidden />
        <CameraTile key={state.session_id} channelId={channel.id} userId={state.user_id} self={state === self} />
      </> : <StreamPicture channel={channel} state={state} own={kind === "share"} name={name} />}
      <div className="callPictureControls">
        <button type="button" className="callPictureTitle heading-sm/medium wc-focus-ring" onClick={expand} aria-label={t("mSfLs0")}>
          <ArrowSmallLeftIcon size="custom" width={20} height={20} color="currentColor" /><span>{title}</span>
        </button>
        <div className="callPictureActions">
          {channel.type !== ChannelType.DM && <span className="callPictureName body-md/normal">{name}</span>}
          {kind === "camera" ? <PictureButton label={t("6vrfgt")} run={() => {
            if (pictureConnection(channel.id) === connection) runCallShortcut("disconnectVoice");
          }}><PhoneHangUpIcon size="refresh_sm" /></PictureButton> : <StreamButtons channel={channel} state={state} own={kind === "share"} />}
          <SwitchStream channel={channel} watched={watched} shown={kind === "watch" ? state : undefined} />
        </div>
      </div>
    </div>
    <div data-resize="" className="callPictureResize wc-focus-ring" tabIndex={0} role="separator" aria-label={t("7AWk50")}
      aria-orientation="vertical" {...handle} />
  </div></div>;
}

function Participant({ channel, call, connection }: { channel: Channel; call: LiveCall; connection: string }) {
  const all = useVoiceStatesForChannel(channel.id);
  const windows = useDetached();
  const session = useVoiceSessionId();
  const account = useUserStore(s => s.currentUserId);
  const local = all.find(s => s.user_id === account && !!session && s.session_id === session);
  const revision = useParticipantVideo(s => s.v);
  const relationships = useRelationshipStore(s => s.v);
  const streams = useWatching(s => s.streams);
  const sharing = useScreenShare(s => s.channelId === channel.id && !!s.share && s.phase === "connected" && !s.hidden);
  const enabled = useLiveVoice(s => s.camera === "on");
  const focus = useLiveVoice(s => s.focus);
  const stageId = useStageStore(() => stageSession(channel.id));
  const restricted = useDataRestrictions(stageAgeRestricted);
  const allowed = !!local && (!call.stageId || !restricted && stageId === call.stageId);
  const cameras = useMemo(() => !allowed || typeof VideoDecoder === "undefined" ? [] : all.filter(s =>
    s.self_video && s.user_id !== account && !!s.session_id && !cameraHidden(s.user_id) && !detached(windows, channel.id, s) &&
    (!call.stageId || stageRole(s) === "speaker") && (channel.guild_id || canJoinCall(channel, s.user_id))),
  [account, all, allowed, call.stageId, channel, relationships, revision, windows]);
  const recent = useCameraSpeaker(channel.id, cameras);
  if (!allowed || !local) return null;
  let watchState: VoiceState | undefined;
  const watched: VoiceState[] = [];
  for (let i = streams.length - 1; i >= 0; i--) {
    const watch = streams[i];
    if (watch.channelId !== channel.id || watch.account !== account) continue;
    const peer = all.find(s => s.user_id === watch.ownerId && s.session_id === watch.sessionId);
    if (!peer || !isStreamOwner(peer) || detached(windows, channel.id, peer, true) ||
      call.stageId && stageRole(peer) !== "speaker" || !canJoinCall(channel, peer.user_id)) continue;
    watched.push(peer);
    watchState ??= peer;
    if (focus?.stream && focus.user_id === peer.user_id && focus.session_id === peer.session_id) watchState = peer;
  }
  const canShowSelf = !call.stageId || stageRole(local) === "speaker";
  const share = canShowSelf && sharing && local.self_stream && !detached(windows, channel.id, local, true) ? local : undefined;
  const source = pictureSource(cameras, watchState, share,
    canShowSelf && enabled && local.self_video && !cameraHidden(local.user_id) && !detached(windows, channel.id, local) ? local : undefined, focus, recent);
  return source && <Picture channel={channel} connection={connection} source={source} self={local} watched={watched} />;
}

function ConnectedPicture({ call }: { call: LiveCall }) {
  const channel = useChannel(call.channelId);
  const selected = useSelectedChannelId();
  const allowed = useCallURL(channel);
  const preview = useRolePreview(channel?.guild_id);
  const covered = useModalOpen();
  const settings = useSettingsModal(s => s.open);
  const guest = useMainActivityStore(s => !!s.launch);
  const hidden = useStreamerMode(hidePersonalInformation);
  const auth = useUserStore(s => s.authSession);
  const connection = auth && pictureConnection(call.channelId);
  const popped = useDetached(items => detached(items, call.channelId));
  if (!channel || !connection || !allowed || channel.id === selected || popped || hidden || preview || covered || settings || guest) return null;
  return <Participant key={connection} channel={channel} call={call} connection={connection} />;
}

export function CallPicture() {
  const call = useLiveVoice(s => !s.peerWarning && s.call?.phase === "connected" ? s.call : null);
  return call && <ConnectedPicture call={call} />;
}
