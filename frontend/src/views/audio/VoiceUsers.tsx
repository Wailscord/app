import { useLayoutEffect, useRef, useState } from "react";
import { Avatar, Button, Tooltip } from "@/components/common";
import type { Channel, VoiceState } from "@/discord/types";
import { t } from "@/i18n";
import { MinusIcon, PlusSmallIcon } from "@/icons";
import { useVoiceStatesForChannel } from "@/stores";
import { useParticipantAudio } from "@/stores/participantAudio";
import { stageRole } from "@/stores/stage";
import { getCurrentUserId } from "@/stores/user";
import { setting, useUserSetting } from "@/stores/userSettings";
import { displayAvatarURL } from "@/utils";
import { useVoiceShake } from "@/views/party/triggers";
import { openUserProfileModal } from "@/views/profile";
import { participantMenuProps } from "./ParticipantMenu";
import { useSpeakingProps } from "./speaking";
import { useTileIdentity } from "./StreamTile";
import { voiceStatusOf } from "./voiceStatusOf";
import "./voiceUsers.css";

const GAP = 10;

function VoiceUser({ channel, state }: { channel: Channel; state: VoiceState }) {
  const { member, user, name } = useTileIdentity(channel, state);
  const speech = useSpeakingProps(state.user_id, channel.id);
  const status = voiceStatusOf(state, useParticipantAudio((s) => s.users.get(state.user_id)?.muted === true));
  const label = status ? t("1+MVBP", { userName: name, status: t(status.label) }) : name;
  const Icon = status?.icon;
  const button = useRef<HTMLButtonElement>(null);
  useVoiceShake(button, speech != null);
  return <Tooltip text={label}>
    <button ref={button} type="button" className="voiceUser wc-focus-ring" {...participantMenuProps(channel, state)} {...speech} aria-label={label}
      onClick={() => openUserProfileModal(state.user_id, channel.guild_id ?? undefined)}>
      <Avatar size={24} src={user && displayAvatarURL(user, member, channel.guild_id)} />
      {Icon && <span className="voiceUserStatus" data-server={status?.server}><Icon size="xs" color="currentColor" /></span>}
    </button>
  </Tooltip>;
}

export function VoiceUsers({ channel }: { channel: Channel }) {
  const states = useVoiceStatesForChannel(channel.id);
  const enabled = useUserSetting(() => setting("debug", "rtcPanelShowVoiceStates") === true);
  const [open, setOpen] = useState(false);
  const [room, setRoom] = useState(7);
  const list = useRef<HTMLDivElement>(null);
  const account = getCurrentUserId();
  const others = states.filter((state) => state.user_id !== account && (channel.type !== 13 || stageRole(state) === "speaker"));
  const count = others.length;
  useLayoutEffect(() => {
    const node = list.current;
    if (!node) return;
    const sidebar = node.closest<HTMLElement>(".lay_sidebar");
    const measure = () => {
      sidebar?.style.setProperty("--voice-users-height", `${node.offsetHeight + GAP}px`);
      const fit = Math.floor((node.offsetWidth + 4) / 28);
      setRoom(Math.max(1, count > fit ? fit - 1 : fit));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();
    return () => {
      observer.disconnect();
      sidebar?.style.removeProperty("--voice-users-height");
    };
  }, [count, enabled]);
  if (!enabled || !count) return null;
  const label = t(open ? "Z/Tya5" : "XR5BAc");
  return <div ref={list} className="voiceUsers" data-open={open} role="group" aria-label={t("/ZgaVU")}>
    {(open ? others : others.slice(0, room)).map((state) => <VoiceUser key={state.user_id} channel={channel} state={state} />)}
    {count > room && <Tooltip text={label}><Button variant="icon-only" size="small" icon={open ? MinusIcon : PlusSmallIcon} aria-label={label} onClick={() => setOpen(!open)} /></Tooltip>}
  </div>;
}
