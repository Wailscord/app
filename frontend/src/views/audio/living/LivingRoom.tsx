import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { AvatarSize } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { useVoiceStatesForChannel } from "@/stores/voiceState";
import { useGuildVoiceJoin } from "../GuildVoiceJoin";
import { watchStream } from "../watchStream";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { joinRoom } from "./join";
import { useRoomTreatment, useRoomView } from "./layout";
import { roomGrid, seatOpen, updateRoom, useLivingRoom, visitRoom, type Room } from "./room";
import { RoomArt } from "./RoomArt";
import { RoomObjects } from "./RoomObjects";
import { useNoteTargets } from "./Placement";
import { RoomPeople } from "./RoomPeople";
import { RoomScreen, type RoomProps } from "./RoomScreen";
import { avatarSize, blurred, sceneName, scenes, seatLabel } from "./scene";
import "./living.css";

function Seats({ room }: { room: Room }) {
  const place = useNoteTargets();
  const data = room.data;
  if (!data) return null;
  const { background } = data;
  return <div role="list" aria-label={t(place ? "F9DcvR" : "sV/+Cu")}>
    {scenes[background].seats.map(({ x, y }, index) => {
      const seat = index + 1;
      if (!seatOpen(data, seat)) return null;
      const label = seatLabel(seat);
      return <div key={seat} role="listitem" className="livingSeat" style={{ left: `${x}%`, top: `${y}%` }}>
        <button type="button" className="wc-focus-ring" aria-label={label} title={room.joined ? label : t("96ANUN")} disabled={!place && room.saving}
          onClick={event => {
            if (!event.isTrusted) return;
            if (room.joined) void updateRoom(room, { seat });
            else joinRoom(room, { seat, background });
          }} {...place?.({ x, y }, t("NYm6Cb", { seatLabel: label }))} />
      </div>;
    })}
  </div>;
}

function Scene(props: RoomProps) {
  const { room } = props;
  const scene = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<AvatarSize>(32);
  useLayoutEffect(() => {
    const el = scene.current;
    if (!el) return;
    const observer = new (el.ownerDocument.defaultView ?? window).ResizeObserver(([entry]) => setSize(avatarSize(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  if (!room.data) return null;
  const { background, users } = room.data;
  const layout = scenes[background];
  return <div className="livingScene" ref={scene} style={{ "--figure": `${size}px`, "--ratio": 4384 / layout.height } as CSSProperties}>
    <RoomArt art={layout.art} className="livingBackground" />
    <div className="hiddenVisually">{t("/l5Wn+", { seatedCount: users.size, openSeatCount: Math.max(0, layout.seats.length - users.size), objectCount: 3 + room.data.notes.size })}</div>
    <RoomScreen {...props} />
    <RoomObjects key={room.id} room={room} channel={props.channel}>
      <RoomPeople {...props} size={size} />
      <Seats room={room} />
    </RoomObjects>
  </div>;
}

export function LivingRoom({ children, ...props }: RoomProps & { children?: ReactNode }) {
  const { room, roster } = props;
  const grid = useRoomView(s => s.grid) && !!roster;
  const { watch, data } = room;
  useEffect(() => {
    if (!roster || !watch || !data || !roster.effectSession || !room.current()) return;
    room.watch = undefined;
    const target = roster.streams.find(state => state.user_id === watch.user_id && state.session_id === watch.session_id);
    if (target && !hidePersonalInformation(useStreamerMode.getState()) && watchStream(room.id, target) != null) roster.focusTile(target, true, true);
  }, [watch, room, data, roster]);
  if (!data) return children;
  return <div className="livingRoom" role="region" aria-label={sceneName(data.background)} data-grid={grid}
    onClick={grid ? event => {
      const node = event.target as HTMLElement;
      if (node.closest(".callTile,button,a,[role=menu],input,[role=dialog]")) return;
      if (event.currentTarget.contains(node)) roomGrid(room, false);
    } : undefined}>
    {grid ? <><RoomArt art={blurred} className="livingBackground" />{children}</> : <Scene {...props} />}
  </div>;
}

export function RoomPreview({ channel, children }: { channel: Channel; children: ReactNode }) {
  const bucket = useRoomTreatment(channel);
  const states = useVoiceStatesForChannel(channel.id);
  const room = useLivingRoom(channel.id, false);
  const { button } = useGuildVoiceJoin(channel);
  useEffect(() => { if (bucket) return visitRoom(channel); }, [channel.id, channel.guild_id, bucket]);
  if (!bucket || !room?.data) return children;
  return <div className="livingVisit">
    <LivingRoom channel={channel} room={room} states={states} />
    <div className="voice-room-actions">{button}</div>
  </div>;
}
