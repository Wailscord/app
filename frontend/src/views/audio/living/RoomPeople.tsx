import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Avatar, Button, Popout, cx, type AvatarSize } from "@/components/common";
import type { VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { BookIcon, ClockIcon, EmojiRelievedFaceIcon, GameControllerIcon, HeadphonesSlashIcon, LaptopIcon, MaximizeIcon, MicrophoneSlashIcon, TvIcon, XSmallIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { useParticipantVideo, cameraHidden } from "@/stores/participantVideo";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { getUser } from "@/stores/user";
import { defaultAvatarURL, displayAvatarURL, displayName } from "@/utils";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { CameraTile } from "../CallCamera";
import { useSessionMuted } from "../liveVoice";
import { LocalMuteIcon, openParticipantMenuAt, participantMenuProps } from "../ParticipantMenu";
import { useSpeakingProps } from "../speaking";
import { useTileIdentity } from "../StreamTile";
import { VoiceEffectTarget } from "../VoiceEffectLayer";
import { roomGrid, updateRoom, type Room, type RoomMember } from "./room";
import { RoomArt } from "./RoomArt";
import { useNoteTargets } from "./Placement";
import { WatchFromSeat, type RoomProps } from "./RoomScreen";
import { postures, scenes, seatAt, seatLabel, type Background } from "./scene";

const icons = { 1: EmojiRelievedFaceIcon, 2: BookIcon, 3: ClockIcon, 4: GameControllerIcon, 5: LaptopIcon };

function PostureMenu({ room, status, side, close }: { room: Room; status?: number; side: "left" | "right"; close(): void }) {
  const choose = (next: number) => { void updateRoom(room, { status: next }); close(); };
  return <div className="livingPostures" role="group" aria-label={t("LTAf2V")} data-side={side}>
    {postures.map((posture, index) => {
      const selected = status === posture.id;
      return <div key={posture.id} style={{ "--step": index } as CSSProperties}>
        <Button variant={selected ? "overlay-primary" : "overlay-secondary"} icon={icons[posture.id]} disabled={room.saving} aria-pressed={selected}
          onClick={() => choose(selected ? 0 : posture.id)}>{t(posture.name)}</Button>
        {selected && <Button variant="overlay-primary" icon={XSmallIcon} disabled={room.saving} aria-label={t("VkKicb")} onClick={() => choose(0)} />}
      </div>;
    })}
  </div>;
}

interface SeatProps extends Pick<RoomProps, "channel" | "room" | "roster"> {
  size: AvatarSize;
  state: VoiceState;
  person: RoomMember;
  background: Background;
}

function Occupant({ room, channel, roster, size, state, person, background }: SeatProps) {
  const id = person.user_id;
  const self = id === room.account;
  const { user, name, member } = useTileIdentity(channel, state);
  const speech = useSpeakingProps(id, channel.id);
  const hidden = useParticipantVideo(() => cameraHidden(id));
  const muted = useSessionMuted(state) || state.mute || state.suppress;
  const deaf = state.deaf || state.self_deaf;
  const seat = seatAt(background, person);
  const scene = scenes[background];
  const { x, y } = scene.seats[seat - 1] ?? person.position;
  const disabled = isBlockedOrIgnored(id);
  const posture = room.bucket === 4 ? undefined : postures.find(p => p.id === person.status_id);
  const label = seat ? t(posture?.label ?? "4bL+KW", { username: name, seatLabel: seatLabel(seat) }) : name;
  const video = state.self_video && !hidden && !!roster?.states.includes(state);
  const place = useNoteTargets();
  const [pointed, point] = useState(false);
  const showMenu = !place && self && room.joined && room.bucket !== 4;
  const side = x > 50 ? "left" : "right";
  const Icon = deaf ? HeadphonesSlashIcon : muted ? MicrophoneSlashIcon : undefined;
  const avatar = user && !disabled ? displayAvatarURL(user, member, room.guild, !!speech, 96) : defaultAvatarURL(id);
  const button = <button type="button" className="livingPerson wc-focus-ring" {...!place && participantMenuProps(channel, state)} {...speech}
    aria-label={deaf || muted ? t(deaf ? "9hDjai" : "Hd1oVG", { username: label }) : label} title={label}
    onClick={showMenu ? undefined : event => {
      if (video && roster) { roomGrid(room, true); roster.focusTile(state, false, true); }
      else openParticipantMenuAt(event.currentTarget);
    }} {...place?.({ x, y }, label)}>
    <span className="livingFace">
      <Avatar src={avatar} size={size} aria-hidden />
      {video && <><CameraTile key={state.session_id} channelId={room.id} userId={id} self={self} />
        {!showMenu && <span className="livingExpand" aria-hidden><MaximizeIcon size="md" /></span>}</>}
    </span>
    {posture && !disabled && <RoomArt art={posture.art} className={cx("livingPosture", posture.id === 3 && "afk")} />}
    {state.self_stream && !disabled && <span className="livingStreaming"><TvIcon size="custom" width={size / 4} height={size / 4} color="var(--white)" /></span>}
    {Icon && <span className="livingBadge"><Icon size="custom" width={size / 4} height={size / 4} /></span>}
    <LocalMuteIcon userId={id} name={name} />
    {roster?.effectSession && !hidden && <VoiceEffectTarget targets={roster.targets} state={state} name={name} />}
  </button>;
  const streaming = !!state.self_stream && !self && !disabled && !place;
  return <div className="livingOccupant" role="listitem" onMouseEnter={() => point(true)} onMouseLeave={() => point(false)}
    onFocus={() => point(true)} onBlur={() => point(false)} data-dim={scene.dim.includes(seat)} data-action={showMenu || video} style={{
    left: `${x}%`, top: `${y}%`, zIndex: Math.round(1000 * y),
  }}>
    {showMenu ? <Popout position={side} spacing={-16} animation="none" renderPopout={({ closePopout }) =>
      <PostureMenu room={room} side={side} status={person.status_id} close={closePopout} />}>
      {button}
    </Popout> : button}
    {streaming && pointed && <WatchFromSeat channel={channel} room={room} roster={roster} state={state} name={name} avatar={proxied(avatar)} />}
  </div>;
}

function useMovements(room: Room) {
  const previous = useRef<Map<string, RoomMember>>(undefined);
  const [notice, announce] = useState("");
  useLayoutEffect(() => {
    const data = room.data;
    if (!data) return;
    const last = previous.current;
    previous.current = new Map(data.users);
    if (!last) return;
    const text = [];
    for (const [id, person] of data.users) {
      const before = last.get(id);
      if (before === person || isBlockedOrIgnored(id)) continue;
      const userName = displayName(getUser(id));
      if (!userName) continue;
      if (!before) text.push(t("qMj+2W", { userName }));
      const seat = seatAt(data.background, person);
      if (seat && (!before || seat !== seatAt(data.background, before))) text.push(t("nPRAZX", { userName, seatLabel: seatLabel(seat) }));
      if (room.bucket !== 4 && before && before.status_id !== person.status_id) {
        const posture = postures.find(p => p.id === person.status_id);
        text.push(posture ? t("gzrysL", { userName, postureLabel: t(posture.name) }) : t("vNuh/e", { userName }));
      }
    }
    for (const id of last.keys()) {
      if (data.users.has(id) || isBlockedOrIgnored(id)) continue;
      const userName = displayName(getUser(id));
      if (userName) text.push(t("u7LUkR", { userName }));
    }
    if (text.length) announce(text.join(". "));
  }, [room, room.data, room.saving, room.data?.users.size]);
  return notice;
}

export function RoomPeople({ channel, room, states, roster, size }: RoomProps & { size: AvatarSize }) {
  const notice = useMovements(room);
  const privateView = useStreamerMode(hidePersonalInformation);
  useRelationshipStore(s => s.v);
  if (!room.data) return null;
  const { background, users } = room.data;
  return <>
    {!privateView && <div className="hiddenVisually" role="status">{notice}</div>}
    <div role="list" aria-label={t("xn1EI9")}>
      {states.map(state => {
        const person = users.get(state.user_id);
        return person && <Occupant key={state.session_id} channel={channel} state={state} room={room}
          person={person} background={background} roster={roster} size={size} />;
      })}
    </div>
  </>;
}
