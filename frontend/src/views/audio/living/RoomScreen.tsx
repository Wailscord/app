import { useContext, useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Text, Tooltip } from "@/components/common";
import { LayerDocument } from "@/components/common/layer/Layer";
import type { Channel, VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { ChevronSmallRightIcon, EyeIcon, ScreenStreamIcon, TvIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { getCurrentUserId, useRelationshipStore } from "@/stores";
import { isBlockedOrIgnored } from "@/stores/relationship";
import { defaultAvatarURL, displayAvatarURL } from "@/utils";
import { useStreamPreview } from "@/views/members/activity/ActivityRoom";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import type { useCallRoster } from "../CallRoster";
import { CallWindowContext } from "../detached/Controls";
import { useLiveVoice } from "../liveVoice";
import { screenShareSupported, selectScreen, useScreenShare } from "../shareScreen";
import { useTileIdentity } from "../StreamTile";
import { useWatching, watchStream } from "../watchStream";
import { joinRoom } from "./join";
import { roomGrid, type Room } from "./room";
import { WindowImage } from "@/components/common/WindowImage";
import { scenes } from "./scene";

export interface RoomProps {
  channel: Channel;
  room: Room;
  states: VoiceState[];
  roster?: ReturnType<typeof useCallRoster>;
}

function screenStyle(points: number[][]): CSSProperties {
  const x = points.map(p => p[0]);
  const y = points.map(p => p[1]);
  const left = Math.min(...x), top = Math.min(...y);
  const width = Math.max(...x) - left, height = Math.max(...y) - top;
  const path = points.map(([x, y]) => `${(x - left) * 100 / width}% ${(y - top) * 100 / height}%`);
  return { left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%`, clipPath: `polygon(${path.join(",")})` };
}
const screens = scenes.map(scene => screenStyle(scene.screen));

function EmptyScreen({ room }: { room: Room }) {
  const child = useContext(CallWindowContext);
  const share = useLiveVoice(s => s.call?.channelId === room.id && s.call.phase === "connected" && s.call.canShare);
  const idle = useScreenShare(s => s.phase === "idle");
  if (!room.joined || !share || !idle || !screenShareSupported()) return null;
  return <button type="button" className="livingShow wc-focus-ring" aria-label={t("fjBNo1")} title={t("fjBNo1")} onClick={() => {
    if (!room.current()) return;
    child?.surface.focus(true);
    selectScreen(room.id);
  }}><ScreenStreamIcon size="md" /></button>;
}

function SharingScreen({ name, image, wide }: { name: string; image?: string; wide?: boolean }) {
  return <span className="livingSharing">
    {image && <span className="livingSharingArt" data-wide={wide}><WindowImage src={image} alt="" /><span aria-hidden><EyeIcon size="sm" color="var(--white)" /></span></span>}
    <span><Text tag="span" variant="body-md/medium" lineClamp={1}>{name}</Text>
      <Text tag="span" variant="body-sm/normal" color="text-feedback-positive"><TvIcon size="xs" />{t("2Ll0vk")}</Text></span>
  </span>;
}

function ShowStream({ channel, room, state, show, live }: Pick<RoomProps, "channel" | "room"> & {
  state: VoiceState; live: boolean; show(): void;
}) {
  const { member, user, name } = useTileIdentity(channel, state);
  const target = state.user_id !== room.account ? { guildId: room.guild, channelId: room.id, streamUserId: state.user_id, channelType: channel.type } : undefined;
  const preview = useStreamPreview(target, state);
  const label = t(live ? "zW6Hyu" : "7Xq/nV");
  const avatar = proxied(user ? displayAvatarURL(user, member, room.guild, false, 96) : defaultAvatarURL(state.user_id));
  const image = preview ? proxied(preview) : avatar;
  return <Tooltip labelChild={false} text={<SharingScreen name={name} image={avatar} />}><button type="button" className="livingShow wc-focus-ring" aria-label={`${label}: ${name}`} onClick={show}>
    {image && <WindowImage className={preview ? "livingStreamArt" : "livingOwner"} src={image} alt="" draggable={false} />}
    <span className="body-xs/semibold">{label}</span>
  </button></Tooltip>;
}

function useScreenFocus() {
  const view = useContext(LayerDocument)?.defaultView ?? window;
  return useSyncExternalStore(notify => {
    view.addEventListener("focus", notify);
    view.addEventListener("blur", notify);
    return () => { view.removeEventListener("focus", notify); view.removeEventListener("blur", notify); };
  }, () => view.document.hasFocus());
}

export function showStream({ channel, room, roster }: Pick<RoomProps, "channel" | "room" | "roster">, owner: VoiceState, live: boolean) {
  if (!room.current() || !owner.session_id || hidePersonalInformation(useStreamerMode.getState())) return;
  if (!roster) return joinRoom(room, { watch: { user_id: owner.user_id, session_id: owner.session_id } });
  if (!live && watchStream(channel.id, owner) == null) return;
  roomGrid(room, true);
  roster.focusTile(owner, true, true);
}

export function WatchFromSeat({ channel, room, roster, state, name, avatar }: Pick<RoomProps, "channel" | "room" | "roster"> & {
  state: VoiceState; name: string; avatar?: string;
}) {
  const live = useWatching(s => s.streams.some(w => w.channelId === channel.id && w.ownerId === state.user_id && w.sessionId === state.session_id));
  const preview = useStreamPreview({ guildId: room.guild, channelId: room.id, streamUserId: state.user_id, channelType: channel.type }, state);
  return <button type="button" className="livingWatch wc-focus-ring" aria-label={t("hZobvN", { username: name })}
    onClick={() => showStream({ channel, room, roster }, state, live)}><SharingScreen name={name} image={proxied(preview) ?? avatar} wide={!!preview} /></button>;
}

export function RoomScreen({ channel, room, states, roster }: RoomProps) {
  const privateView = useStreamerMode(hidePersonalInformation);
  useRelationshipStore(s => s.v);
  const [index, setIndex] = useState(0);
  const [hold, pause] = useState(false);
  const [focus, focused] = useState(false);
  const streams = (roster?.streams ?? states).filter(state => state.self_stream && !isBlockedOrIgnored(state.user_id) &&
    (state.user_id !== room.account || !!roster)).sort((a, b) => Number(a.user_id === room.account) - Number(b.user_id === room.account));
  const owner = streams.length ? streams[index % streams.length] : undefined;
  const watching = useWatching(s => !!owner && s.streams.some(w => w.channelId === channel.id && w.ownerId === owner.user_id && w.sessionId === owner.session_id));
  const live = !!owner && (owner.user_id === getCurrentUserId() || watching);
  const count = streams.length;
  const active = useScreenFocus();
  useEffect(() => {
    if (!active || privateView || count < 2 || hold || focus || live) return;
    const timer = setTimeout(() => setIndex(i => (i + 1) % count), 10_000);
    return () => clearTimeout(timer);
  }, [count, owner?.session_id, focus, hold, live, privateView, active]);
  if (!room.data || privateView) return null;
  return <div className="livingTV" style={screens[room.data.background]} onMouseEnter={() => pause(true)} onMouseLeave={() => pause(false)}
    onFocus={() => focused(true)} onBlur={() => focused(false)}>
    {owner ? <ShowStream channel={channel} state={owner} room={room} live={live} show={() => showStream({ channel, room, roster }, owner, live)} /> : <EmptyScreen room={room} />}
    {count > 1 && <button className="livingNext wc-focus-ring" type="button" aria-label={t("t+GPi4")} title={t("t+GPi4")}
      onClick={() => setIndex((index + 1) % count)}><ChevronSmallRightIcon size="xs" /></button>}
  </div>;
}
