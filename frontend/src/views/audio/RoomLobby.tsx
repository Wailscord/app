import { useMemo, type ReactNode } from "react";
import { Avatar, Button, Heading, Text, type AvatarSize } from "@/components/common";
import type { Channel, VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { getUser, useCan, useMemberStore, useUserStore } from "@/stores";
import { getMember } from "@/stores/member";
import { defaultAvatarURL, displayName, userAvatarURL } from "@/utils";
import { Permissions } from "@/utils/permissions";
import { LocalMuteIcon, openParticipantMenuAt, participantMenuProps } from "./ParticipantMenu";
import { useSpeakingProps } from "./speaking";
import "./roomLobby.css";

export function roomName(channel: Channel, state: VoiceState) {
  const member = getMember(channel.guild_id, state.user_id) ?? state.member;
  const name = displayName(getUser(state.user_id) ?? state.member?.user, member) || state.user_id;
  return ((member?.flags ?? 0) & 16) !== 0 ? `${name} ${t("pFO/Ph")}` : name;
}

export function useRoomNames(channel: Channel, states: readonly VoiceState[]) {
  const users = useUserStore((s) => s.v), members = useMemberStore((s) => s.v);
  return useMemo(() => [...new Map(states.map((state) => [state.user_id, roomName(channel, state)])).values()], [channel, states, users, members]);
}

function RoomAvatar({ channel, state, size }: { channel: Channel; state: VoiceState; size: AvatarSize }) {
  const user = getUser(state.user_id) ?? state.member?.user;
  const name = roomName(channel, state);
  const speech = useSpeakingProps(state.user_id, channel.id);
  return <button className="voice-participant wc-focus-ring" aria-label={t("iC/x/Q", { username: user?.username ?? name })} title={name} {...speech}
    {...participantMenuProps(channel, state)} onClick={(event) => openParticipantMenuAt(event.currentTarget)}>
    <Avatar src={user ? userAvatarURL(user, false, size * 2) : defaultAvatarURL(state.user_id)} size={size} aria-hidden />
    <LocalMuteIcon userId={state.user_id} name={name} />
  </button>;
}

export function RoomAvatars({ channel, states, size = 48 }: { channel: Channel; states: readonly VoiceState[]; size?: AvatarSize }) {
  return <div className="voice-participants scroller-thin" style={size === 48 ? { maxWidth: 56 * (states.length === 4 ? 2 : 3) } : undefined}>
    {states.map((state) => <RoomAvatar key={state.user_id} channel={channel} state={state} size={size} />)}
  </div>;
}

export function RoomLobby({ channel, states, summary, button, notice, children }: {
  channel: Channel; states: readonly VoiceState[]; summary: string; button: ReactNode; notice?: string; children?: ReactNode;
}) {
  const connect = useCan(Permissions.CONNECT, channel);
  return <div className="voice-empty">
    <div className="voice-orbit" aria-hidden />
    {states.length > 0 && <RoomAvatars channel={channel} states={states.slice(0, 5)} />}
    <div className="voice-room-info">
      <Heading variant="heading-xxl/semibold">{channel.name}</Heading>
      <Text className="voice-room-summary" variant="body-sm/normal">{summary}</Text>
      {notice && <Text variant="body-sm/normal" role="status">{notice}</Text>}
    </div>
    <div className="voice-room-actions">
      {connect ? button : <Button variant="overlay-primary" disabled>{t("TVBCKZ")}</Button>}
      {children}
    </div>
  </div>;
}
