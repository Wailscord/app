import { useEffect, useRef, useState } from "react";
import { OverflowCount, Avatar, Popout, Tooltip } from "@/components/common";
import type { Channel, VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { EyeIcon } from "@/icons";
import { getMember, getRelationship, getUser, getVoiceState, useMemberStore, useRelationshipStore, useUserStore, useVoiceStateStore } from "@/stores";
import { displayAvatarURL, displayName } from "@/utils";
import { UserPopout } from "@/views/profile/UserPopout";
import { participantMenuProps } from "./ParticipantMenu";
import { useScreenShare } from "./shareScreen";
import "./streamViewers.css";

export function WatchingIndicator({ state, className }: { state: VoiceState; className: string }) {
  const watching = useScreenShare((s) => s.phase === "connected" && s.channelId === state.channel_id &&
    !!state.session_id && s.viewers?.get(state.user_id) === state.session_id);
  if (!watching) return null;
  const label = t("JH1SJ+");
  return <Tooltip text={label}><span role="img" aria-label={label} className={className}><EyeIcon size="xs" /></span></Tooltip>;
}

interface Props {
  channel: Channel;
  viewers: ReadonlyMap<string, string>;
  compact: boolean;
}

function spectators(channel: Channel, viewers: Props["viewers"]) {
  const users = [];
  const guild = channel.guild_id;
  for (const [id, session] of viewers) {
    const state = getVoiceState(guild, id);
    if (state?.channel_id !== channel.id || state.session_id !== session) continue;
    const member = getMember(guild, id) ?? state.member;
    const user = getUser(id) ?? member?.user ?? channel.recipients?.find((u) => u.id === id);
    if (!user || user.id !== id) continue;
    users.push({ id, state, name: displayName(user, member, guild ? null : getRelationship(id)),
      avatar: displayAvatarURL(user, member, guild) });
  }
  return users;
}

export function StreamViewers({ channel, viewers, compact }: Props) {
  useVoiceStateStore((s) => s.v);
  useMemberStore((s) => s.v);
  useUserStore((s) => s.v);
  useRelationshipStore((s) => s.v);
  const users = spectators(channel, viewers);
  if (!users.length) return null;
  const label = t("BR7Tno", { numViewers: users.length });
  if (!compact) return <ViewerStack channel={channel} users={users} label={label} />;
  const names = users.length < 3 ? t("A+bT9O", { users: users.length, user1: users[0].name, user2: users[1]?.name }) : label;
  return <Tooltip text={names}><span className="streamViewerCount body-sm/medium" role="img" aria-label={label}>
    <EyeIcon size="xs" />{users.length}
  </span></Tooltip>;
}

function ViewerStack({ channel, users, label }: { channel: Channel; users: ReturnType<typeof spectators>; label: string }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  function show() {
    clearTimeout(timer.current);
    setOpen(true);
  }
  function hide() {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(false), 150);
  }
  function enterList() {
    show();
    requestAnimationFrame(() => list.current?.querySelector("button")?.focus());
  }
  function close() {
    clearTimeout(timer.current);
    if (list.current?.contains(document.activeElement)) trigger.current?.focus();
    setOpen(false);
  }
  const visible = users.length > 5 ? 4 : users.length;
  return <Popout position="top" spacing={10} shouldShow={open} onRequestOpen={enterList} onRequestClose={close}
    renderPopout={() => <div ref={list} className="streamSpectators scroller-thin" role="group" aria-label={label}
      onMouseEnter={show} onMouseLeave={hide}>
      <h3 className="body-sm/medium">{label}</h3>
      {users.map(({ id, state, name, avatar }) => <Popout key={id} position="right" renderPopout={({ closePopout }) =>
        <UserPopout userId={id} guildId={channel.guild_id} channelId={channel.id} onClose={closePopout} />}>
        <button type="button" className="streamSpectator body-md/medium wc-focus-ring" {...participantMenuProps(channel, state)}>
          <Avatar size={24} src={avatar} aria-hidden /><span>{name}</span>
        </button>
      </Popout>)}
    </div>}>
    <button ref={trigger} type="button" className="streamViewerStack wc-focus-ring" aria-label={label}
      onMouseEnter={show} onMouseLeave={hide} onKeyDown={(event) => {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          enterList();
        }
      }}>
      {users.slice(0, visible).map(({ id, avatar }) => <Avatar key={id} size={24} src={avatar} aria-hidden />)}
      {visible < users.length && <span><OverflowCount count={users.length - visible} /></span>}
    </button>
  </Popout>;
}
