import { useContext, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { Button, ContextMenu, Slider, Spinner, Tooltip, openContextMenu, type MenuEntry } from "@/components/common";
import type { Channel, VoiceState } from "@/discord/types";
import { S, t } from "@/i18n";
import { EyePlusIcon, MoreHorizontalIcon, PauseIcon, ScreenIcon, VoiceNormalIcon, VoiceXIcon, WindowLaunchIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { getCurrentUserId, isBlockedOrIgnored, useMember, useRelationship, useUser } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { useRolePreview } from "@/stores/rolePreview";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { displayName } from "@/utils";
import { useStreamPreview } from "@/views/members/activity/ActivityRoom";
import { voiceEntryAllowed } from "./calls";
import { attachStream, setStreamVolume, stopWatching, toggleStreamMute, useStreamAudio, useWatching, watchStream } from "./watchStream";
import { clearStreamFailure, useStreamFeedback } from "./streamFeedback";
import { setShareHidden, stopSharing, useScreenShare } from "./shareScreen";
import { SharePreview } from "./SharePreview";
import { TileButton } from "./TileButton";
import { useShareItems } from "./VideoMenu";
import { StreamLive } from "./StreamLive";
import { StreamFailure } from "./StreamNotice";
import { StreamViewers } from "./StreamViewers";
import { StreamMenu } from "./StreamAudioSettings";
import { StreamInfo } from "./StreamInfo";
import { StreamZoom } from "./StreamZoom";
import { WatchDrawing } from "./drawing/Overlay";
import { useStreamView } from "./streamView";
import { useStreamPrivacyItem, VerifiedShield } from "./VoiceVerification";
import type { StreamDetail } from "./callVideo";
import { CallHeaderContext, HeaderTool } from "./CallHeaderSlots";
import { CallWindowContext } from "./detached/Controls";
import { detached } from "./detached/target";
import { detachCall, tileTarget, useDetached, useWindowAccess } from "./detached/windows";
import "./streamTile.css";

export function isStreamOwner(state: VoiceState) {
  return state.self_stream && state.user_id !== getCurrentUserId() && !isBlockedOrIgnored(state.user_id);
}

export function useTileIdentity(channel: Channel, state: VoiceState) {
  const id = state.user_id;
  const member = useMember(channel.guild_id, id) ?? state.member;
  const user = useUser(id) ?? member?.user ?? channel.recipients?.find((u) => u.id === id);
  const relationship = useRelationship(id);
  const name = displayName(user, member, channel.guild_id ? null : relationship) || t(S.UNKNOWN_USER);
  return { member, user, name };
}

export function StreamPlayback({ watch, owner, paused, connected, focus }: {
  watch: number; owner: string; paused: boolean; connected: boolean; focus?: RefObject<HTMLButtonElement | null>;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [visible, show] = useState(false);
  const [detail] = useState<StreamDetail>(() => ({}));
  useLayoutEffect(() => {
    if (ref.current && connected && !paused) return attachStream(watch, ref.current, show, detail);
  }, [watch, connected, paused, detail]);
  const { zoom, cover } = useStreamView(owner);
  const altered = cover || zoom !== 100;
  const ready = connected && visible && !paused;
  const status = t(paused ? "5q17w5" : connected ? "pfChQr" : "MzW9sN");
  return <>
    <canvas className="tileCamera" ref={ref} data-visible={ready} style={{ objectFit: cover ? "cover" : undefined, scale: zoom === 100 ? undefined : zoom / 100 }} aria-hidden />
    {ready && <StreamInfo surface={ref} />}
    {ready && (focus ? <StreamZoom canvas={ref} surface={focus} detail={detail} watch={watch} altered={altered} /> : <WatchDrawing watch={watch} surface={ref} zoomed={altered} />)}
    {!ready && <div className="streamStatus body-sm/medium" role="status" aria-label={status}>
      {paused ? <PauseIcon size="refresh_sm" /> : <Spinner type="pulsingEllipsis" aria-hidden />}
      <span>{status}</span>
    </div>}
  </>;
}

function StreamAudio({ owner, watch }: { owner: string; watch: number }) {
  const { muted, volume } = useStreamAudio(owner);
  const Icon = muted ? VoiceXIcon : VoiceNormalIcon;
  return <>
    <Tooltip text={t(muted ? "l3z++I" : "ftIK2A")}>
      <button type="button" className="wc-focus-ring" onClick={() => toggleStreamMute(watch)}><Icon size="refresh_sm" /></button>
    </Tooltip>
    <Slider mini value={volume} max={200} aria-label={t("pEAl4b")} onChange={percent => setStreamVolume(watch, percent)} />
    <span className="streamVolume body-xs/medium">{volume}%</span>
  </>;
}

function StreamMute({ owner, watch }: { owner: string; watch: number }) {
  const { muted } = useStreamAudio(owner);
  return <TileButton label={t(muted ? "YqAjXy" : "w4m945")} icon={muted ? VoiceXIcon : VoiceNormalIcon} aria-pressed={muted} onClick={() => toggleStreamMute(watch)} />;
}

function OptionsButton({ open }: { open(event: MouseEvent): void }) {
  return <TileButton label={t("+1H47t")} icon={MoreHorizontalIcon} aria-haspopup="menu" onClick={open} />;
}

function StreamCover({ channel, state }: { channel: Channel; state: VoiceState }) {
  const target = channel.guild_id ? { guildId: channel.guild_id, channelId: channel.id, streamUserId: state.user_id, channelType: channel.type } : undefined;
  const preview = proxied(useStreamPreview(target, state));
  return preview && <img className="streamCover" src={preview} alt="" draggable={false} />;
}

interface StreamTileProps {
  channel: Channel;
  state: VoiceState;
  focused: boolean;
  select(focus: boolean): void;
}

export function StreamTile(props: StreamTileProps) {
  return props.state.user_id === getCurrentUserId() ? <OwnStreamTile {...props} /> : <RemoteStreamTile {...props} />;
}

function OwnStreamMenu({ state, channel, share, pop, close }: Pick<StreamTileProps, "channel" | "state"> & {
  share: number; pop?: () => void; close(): void;
}) {
  const options = useShareItems(state.user_id, channel.id, close, true);
  const watched = useScreenShare(s => !!s.viewers?.size);
  const stale = useScreenShare(s => s.share !== share);
  useEffect(() => { if (stale) close(); }, [close, stale]);
  if (stale) return null;
  const actions: MenuEntry[] = [{ type: "item", id: "watch", label: t("S5anIc"),
    action: () => { if (useScreenShare.getState().share === share) stopSharing(); } }];
  const privacy = useStreamPrivacyItem(channel, state.user_id, watched);
  if (privacy) options.unshift(privacy);
  if (pop) actions.push({ type: "item", id: "call-tile-popout", icon: WindowLaunchIcon, label: t("Cm4aDQ"), action: pop });
  return <ContextMenu aria-label={t("Gl3Q30")} onClose={close} items={[
    { type: "group", items: actions }, { type: "group", items: options },
  ]} />;
}

function StreamBadges({ raised, live, viewers }: { raised: boolean; live: ReactNode; viewers: ReactNode }) {
  if (!raised) return <>{live}{viewers}</>;
  return <>
    {viewers && <HeaderTool place="viewers">{viewers}</HeaderTool>}
    <HeaderTool place="live">{live}</HeaderTool>
  </>;
}

function OwnStreamTile({ state, channel, focused, select }: StreamTileProps) {
  const raised = useContext(CallHeaderContext) != null && focused;
  const { name, user } = useTileIdentity(channel, state);
  const screen = useScreenShare();
  const { share, hidden, paused, reconnecting, viewers, profile, problem } = screen;
  const access = useWindowAccess(channel.id);
  const popped = useDetached(items => detached(items, channel.id, state, true));
  const privateView = useStreamerMode(hidePersonalInformation);
  const role = useRolePreview(channel.guild_id);
  if (!share || screen.channelId !== channel.id) return null;
  const label = t("/DC1y9", { username: name });
  const focusLabel = `${label} (${t(focused ? "3jrUBj" : "np22FZ")})`;
  const pop = access && !popped ? () => {
    if (useScreenShare.getState().share === share) detachCall(tileTarget(channel.id, state, true));
  } : undefined;
  const withheld = privateView || role;
  const status = hidden || withheld ? t("epU4Ec") : reconnecting ? t("pdFFK+") : paused ? t("5q17w5") :
    screen.phase !== "connected" ? t("MzW9sN") : undefined;
  const restore = () => setShareHidden(share, false);
  const openMenu = (event: MouseEvent) => openContextMenu(event, close => <OwnStreamMenu channel={channel} state={state} share={share} pop={pop} close={close} />);
  return <div className="callTile streamTile ownStreamTile" role="group" aria-label={t("gHPz3Q", { streamerName: user?.username ?? name })} data-focused={focused} data-watching={!hidden}
    onContextMenu={openMenu}>
    {!status && <SharePreview key={share} share={share} focused={focused} />}
    <button type="button" className="streamFocus wc-focus-ring" aria-pressed={focused} aria-label={focusLabel} title={focusLabel}
      onClick={() => hidden && !withheld ? restore() : select(!focused)} />
    <StreamBadges raised={raised} live={<StreamLive own problem={problem} quality={profile && { height: profile.resolution, fps: profile.fps }} />}
      viewers={viewers && !withheld && <StreamViewers viewers={viewers} channel={channel} compact={!focused} />} />
    <span className="tileLabel body-md/normal"><ScreenIcon size="xs" /><span className="tileName">{name}</span></span>
    {status && <div className="callPictureMessage" role="status">{status}
      {!hidden && !withheld && (reconnecting || paused) && <small>{t(reconnecting ? "+PuO2N" : "LV1NSN")}</small>}
      {hidden && !withheld && <Button variant="overlay-secondary" size="small" onClick={restore}>{t("7Xq/nV")}</Button>}
    </div>}
    {!focused && <div className="tileActions"><OptionsButton open={openMenu} /></div>}
  </div>;
}

function RemoteStreamTile({ channel, state, focused, select }: StreamTileProps) {
  const raised = useContext(CallHeaderContext) != null && focused;
  const { name, user } = useTileIdentity(channel, state);
  const stream = useWatching(s => s.streams.find(w => w.channelId === channel.id && w.ownerId === state.user_id && w.sessionId === state.session_id));
  const notice = useStreamFeedback(({ tiles }) => {
    const tile = tiles.get(state.user_id);
    return tile?.channelId === channel.id && tile.sessionId === state.session_id ? tile.kind : undefined;
  });
  const access = useWindowAccess(channel.id);
  const detachedTile = !!useContext(CallWindowContext)?.tile;
  const popped = useDetached(items => detached(items, channel.id, state, true));
  const another = useWatching(s => s.streams.some(w => w.channelId === channel.id && w.ownerId !== state.user_id));
  const sharing = useScreenShare(s => s.channelId === channel.id && s.phase === "connected");
  const admitted = useAccess(() => !channel.guild_id || voiceEntryAllowed(channel.guild_id));
  const available = admitted && !!state.session_id && typeof VideoDecoder !== "undefined";
  const canPop = access && !popped && available;
  const pop = () => detachCall(tileTarget(channel.id, state, true));
  const focus = useRef<HTMLButtonElement>(null);
  function close() {
    clearStreamFailure(state.user_id);
    if (focused && !popped) select(false);
    focus.current?.focus({ preventScroll: true });
  }
  const label = t("/DC1y9", { username: name });
  const focusLabel = `${label} (${t(focused ? "3jrUBj" : "np22FZ")})`;
  function toggle(add = false) {
    if (stream) {
      if (!useWatching.getState().streams.some(s => s.watch === stream.watch)) return;
      stopWatching(stream.watch);
      if (focused && !popped) select(false);
    } else if (watchStream(channel.id, state, add || popped)) select(true);
  }
  const openMenu = (event: MouseEvent) => openContextMenu(event, close => <StreamMenu channel={channel} state={state} watch={stream?.watch}
    available={available} toggle={toggle} pop={canPop ? pop : undefined} close={close} />);
  return <div className="callTile streamTile" role="group" aria-label={t("gHPz3Q", { streamerName: user?.username ?? name })} data-focused={focused} data-watching={!!stream}
    onContextMenu={openMenu}>
    {!stream && !notice && <StreamCover channel={channel} state={state} />}
    {stream && !stream.reconnecting && <StreamPlayback key={stream.watch} watch={stream.watch} owner={stream.ownerId} focus={focused ? focus : undefined}
      paused={stream.paused} connected={stream.phase === "connected"} />}
    <button ref={focus} type="button" className="streamFocus wc-focus-ring" aria-pressed={focused} aria-label={focusLabel}
      title={focusLabel} onClick={event => {
        if (stream || notice) select(!focused);
        else toggle(event.shiftKey);
      }} />
    {!(raised && notice) && <StreamBadges raised={raised} live={<StreamLive problem={stream?.problem} quality={stream?.source} />}
      viewers={stream?.phase === "connected" && stream.viewers && <StreamViewers viewers={stream.viewers} channel={channel} compact={!focused} />} />}
    <span className="tileLabel body-md/normal"><ScreenIcon size="xs" /><span className="tileName">{name}</span><VerifiedShield user={state.user_id} className="tileStatus" /></span>
    {stream?.reconnecting && <div className="streamNotice body-md/semibold" role="status">
      {t("pdFFK+")}
      <span className="streamErrorCode body-sm/semibold">{t("ejOT95", { errorCode: "2007" })}</span>
      <span className="streamHelp body-sm/medium">{t("+PuO2N")}</span>
    </div>}
    {notice ? <StreamFailure kind={notice} focused={!!focused} close={close} /> : !stream && <div className="streamControls">
      <Button variant="overlay-secondary" aria-label={t("7Xq/nV")} disabled={!available} onClick={event => toggle(event.shiftKey)}>
        <span className="watchLong">{t("7Xq/nV")}</span><span className="watchShort">{t("I6JG46")}</span>
      </Button>
      {admitted && !popped && (another || sharing) && <Tooltip text={t("wCrzut")}>
        <Button variant="overlay-secondary" icon={EyePlusIcon} aria-label={t("wCrzut")} disabled={!available} onClick={() => toggle(true)} />
      </Tooltip>}
    </div>}
    {stream && detachedTile && <div className="streamControls">
      <StreamAudio watch={stream.watch} owner={stream.ownerId} />
    </div>}
    {!focused && <div className="tileActions">
      <OptionsButton open={openMenu} />
      {stream && <StreamMute watch={stream.watch} owner={stream.ownerId} />}
    </div>}
  </div>;
}
