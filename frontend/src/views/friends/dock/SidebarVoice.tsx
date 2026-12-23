import { useState, type MouseEvent, type ReactNode } from "react";
import { Button, Text, Tooltip, cx } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { DoorEnterIcon, PhoneIcon, StageIcon, VoiceNormalIcon } from "@/icons";
import { channelPath, getRoute, navigate } from "@/router";
import { getLocalVoiceState, useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { getFriendNickname, isBlockedOrIgnored } from "@/stores/relationship";
import { useStageStore } from "@/stores/stage";
import { getUser } from "@/stores/user";
import { getVoiceState, getVoiceStatesForChannel, useVoiceStateStore } from "@/stores/voiceState";
import { privateChannelName } from "@/utils/names";
import { canJoinCall } from "@/views/audio/calls";
import { joinVoiceShortcut } from "@/views/audio/GuildVoiceJoin";
import { leaveVoice, streamConnection, useLiveVoice } from "@/views/audio/liveVoice";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";
import { CallModal } from "@/views/channelHeader/CallActions";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { sameRoom, type SidebarOwner } from "./sidebarData";
import type { SidebarFriend, VoiceGroup } from "./sidebarModel";

function canShowPrivateCall(owner: SidebarOwner, channel: Channel) {
  if (owner.hideNames || channel.name && owner.safe(channel.name) !== channel.name) return false;
  for (const id of dmRecipientIds(channel)) {
    if (isBlockedOrIgnored(id)) return false;
    const user = getUser(id);
    if (!user || owner.hideInvites && [user.global_name, user.username, getFriendNickname(id)]
      .some(value => value && owner.safe(value) !== value)) return false;
  }
  return true;
}

function roomName(owner: SidebarOwner, channel: Channel) {
  if (channel.guild_id) return channel.name && owner.safe(channel.name);
  if (owner.hideNames) return t("9FaEzi");
  const recipients = [];
  for (const id of dmRecipientIds(channel)) {
    if (isBlockedOrIgnored(id)) return t("9FaEzi");
    const user = getUser(id);
    if (user) recipients.push(user);
  }
  return owner.safe(privateChannelName(channel, recipients, getFriendNickname));
}

export function VoiceIcon({ channel, small }: { channel: Channel; small?: boolean }) {
  const Icon = !channel.guild_id ? PhoneIcon : channel.type === ChannelType.GUILD_STAGE_VOICE ? StageIcon : VoiceNormalIcon;
  return <Icon size={small ? "xxs" : "xs"} color="var(--icon-voice-connected)" aria-label={small ? t("8ALChp") : undefined} />;
}

interface VoiceProps { owner: SidebarOwner; row: SidebarFriend; channel: Channel; group?: VoiceGroup }

export function VoiceButton({ owner, row, channel, group }: VoiceProps) {
  const { id, guild_id: guildId } = channel;
  const linked = useLiveVoice(s => s.call?.channelId === id && s.call.phase === "connected");
  const [dialog, setDialog] = useState<{ channel: Channel; message?: string | null; session: string }>();
  const session = useVoiceSessionId();
  useStageStore(s => s.v);
  const call = useVoiceStateStore(s => s.calls.get(id));
  const here = getVoiceState(guildId, owner.account)?.channel_id === id;
  const leave = linked && here && getLocalVoiceState(guildId)?.channel_id === id;
  const connection = leave ? streamConnection(id) : undefined;
  const valid = () => group ? group.rows.every(friend => sameRoom(owner, friend)) : sameRoom(owner, row);
  const request = guildId && !here ? voiceJoinRequest(id) : undefined;
  const privateJoin = !guildId && !here && call && !call.unavailable && canShowPrivateCall(owner, channel) && canJoinCall(channel, row.user.id);
  if (!session || (here ? !group || !leave || !connection : !request && !privateJoin)) return null;
  const name = roomName(owner, channel);
  const label = leave ? t("Hi1/aQ") : name ? t("gOIq4P", { channel: name }) : t("96ANUN");
  function activate(event: MouseEvent) {
    if (!event.isTrusted || document.hidden || !document.hasFocus() || !session || !valid()) return;
    if (connection) {
      if (!connection.signal.aborted && streamConnection(id)?.id === connection.id && getLocalVoiceState(guildId)?.channel_id === id) leaveVoice();
    } else if (request) {
      const route = getRoute();
      joinVoiceShortcut(() => getRoute() === route && valid() ? request() : undefined);
    } else if (privateJoin && call && call === useVoiceStateStore.getState().calls.get(id) &&
        canShowPrivateCall(owner, channel) && canJoinCall(channel, row.user.id)) {
      setDialog({ channel, message: call.message_id, session });
    }
  }
  return <>{group ? <Button variant={leave ? "critical-secondary" : "success"} size="small" aria-label={label}
    className={cx("fsb-join", leave && "fsb-leave")} onClick={activate}>{t(leave ? "Hi1/aQ" : "VJlc0S")}</Button> :
    <Tooltip text={label}><Button size="small" variant="success" aria-label={label} icon={DoorEnterIcon} onClick={activate} /></Tooltip>}
    {dialog && privateJoin && call && dialog.channel === channel && dialog.message === call.message_id && dialog.session === session && valid() &&
      <CallModal channel={channel} mode="voice" onClose={() => setDialog(undefined)} />}
  </>;
}

export function VoiceSection({ owner, group, collapsed, children }: {
  owner: SidebarOwner; group: VoiceGroup; collapsed: boolean; children: ReactNode;
}) {
  const { channel, rows } = group;
  const name = roomName(owner, channel) || t("/YzI63");
  let others = -rows.length;
  for (const voice of getVoiceStatesForChannel(channel.id)) {
    if (voice.user_id !== owner.account && !isBlockedOrIgnored(voice.user_id)) others++;
  }
  function open() {
    if (rows.every(row => sameRoom(owner, row))) navigate(channelPath(channel.guild_id ?? null, channel.id));
  }
  return <div className="fsb-voiceGroup" role="group" aria-label={name}>
    <div className="fsb-eyebrow"><span className="fsb-leading"><VoiceIcon channel={channel} /></span>
      {!collapsed && <><button className="fsb-channelName wc-focus-ring" onClick={open}>
        <Text tag="span" variant="body-sm/medium" lineClamp={1}>{name}</Text>
      </button><VoiceButton owner={owner} channel={channel} group={group} row={rows[0]} /></>}
    </div>
    {children}
    {others > 0 && <Text variant="body-xs/medium" color="text-muted" className="fsb-others">
      {!collapsed && <i />}{t(collapsed ? "SWPwHW" : "d90MfZ", { count: others })}
    </Text>}
  </div>;
}
