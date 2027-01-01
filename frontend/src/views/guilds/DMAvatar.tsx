import { useMemo } from "react";
import { Avatar, Tooltip, cx, statusLabel, type AvatarStatus } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { ChannelType, type Channel, type User } from "@/discord/types";
import { t } from "@/i18n";
import { StatusIndicator, type OnlineDevice } from "@/icons";
import {
  getActivities, getCurrentUserId, getStatus, gifAutoPlay, isBlockedOrIgnored, isSystemDM, isTyping,
  useOnlineDevice, usePresenceStore, useRelationshipStore, useTypingStore, useTypingUsers, useUser, useUserSetting,
} from "@/stores";
import { avatarDecorationURL, channelIconURL, defaultAvatarURL, userAvatarURL } from "@/utils";
import { isStreaming } from "@/views/members/activity";
import { presenceToAvatarStatus } from "@/views/profile/useProfileData";
import { dmRecipientIds } from "./dmRecipients";
import "./dmAvatar.css";

function TypingDots({ status }: { status: AvatarStatus }) {
  return <span className="dmAvatar_typing" data-status={status} aria-hidden><span /><span /><span /></span>;
}

function GroupFaces({ channel, first, second, online, typing }: {
  channel: Channel; first: string; second: string; online: boolean; typing: boolean;
}) {
  const back = useUser(first) ?? channel.recipients?.find((u) => u.id === first);
  const front = useUser(second) ?? channel.recipients?.find((u) => u.id === second);
  const mask = typing ? "svg-mask-diagonal-facepile-typing-32" : online ? "svg-mask-diagonal-facepile-status-32" : "svg-mask-diagonal-facepile-32";
  const size = 32 / 1.5;
  return <svg width={32} height={32} aria-hidden>
    <g mask={`url(#${mask})`}>
      <foreignObject width={32} height={32} mask="url(#svg-mask-diagonal-facepile-back-32)">
        <img src={back ? userAvatarURL(back, false, 32) : defaultAvatarURL(first)} alt="" className="dmAvatar_back" />
      </foreignObject>
      <g transform={`translate(${size / 2} ${size / 2})`}>
        <image width={size} height={size} href={front ? userAvatarURL(front, false, 32) : defaultAvatarURL(second)}
          mask="url(#svg-mask-avatar-default)" />
      </g>
    </g>
    {online && !typing && <g transform="translate(22 22)"><StatusIndicator size={10} status="online" /></g>}
  </svg>;
}

function GroupAvatar({ channel }: { channel: Channel }) {
  const recipients = useMemo(() => dmRecipientIds(channel), [channel]);
  const [first, second] = recipients;
  const online = usePresenceStore(() => {
    for (const id of recipients) if (getStatus(id) === "online") return true;
    return false;
  });
  const typists = useTypingUsers(channel.id);
  const typing = useRelationshipStore(() => typists.some((id) => recipients.has(id) && !isBlockedOrIgnored(id)));
  return <div className="dmAvatar" role="img" aria-hidden={!typing} aria-label={typing ? t("NcD0yW") : undefined}>
    {channel.icon == null && second != null
      ? <GroupFaces channel={channel} first={first} second={second} online={online} typing={typing} />
      : <Avatar size={32} src={channelIconURL(channel, 32)} status={online && !typing ? "online" : null} className={typing ? "dmAvatar_cutout" : undefined} aria-hidden />}
    {typing && <TypingDots status="online" />}
  </div>;
}

function RecipientAvatar({ channel, user, active }: { channel: Channel; user: User; active: boolean }) {
  const system = user.system || isSystemDM(channel);
  const hidden = useRelationshipStore(() => isBlockedOrIgnored(user.id));
  const status = usePresenceStore(() => system ? null : presenceToAvatarStatus(getStatus(user.id), !hidden && isStreaming(getActivities(user.id))));
  const online = useOnlineDevice(user.id);
  const device = status === "offline" ? undefined : online;
  const typing = useTypingStore(() => !system && !hidden && user.id !== getCurrentUserId() && isTyping(channel.id, user.id));
  const autoPlay = useUserSetting(gifAutoPlay);
  const animate = active && autoPlay && !hidden;
  const decoration = user.avatar_decoration_data;
  const expires = decoration?.expires_at == null ? Infinity : decoration.expires_at * 1000;
  const visible = decoration != null && expires > Date.now();
  useDeadline(visible ? expires : Infinity);
  return <StatusAvatar name={user.username} src={userAvatarURL(user, animate, 32)} status={status} device={device} typing={typing}
    decoration={visible ? avatarDecorationURL(decoration.asset, 32 * 1.2, animate) : undefined} />;
}

interface StatusAvatarProps {
  name: string;
  src: string;
  status: AvatarStatus | null;
  device?: OnlineDevice;
  typing: boolean;
  decoration?: string;
}

export function StatusAvatar({ name, src, status, device, typing, decoration }: StatusAvatarProps) {
  const label = status == null ? name : t("/6mw10", { label: name, status: typing ? t("tYGJRO") : statusLabel(status, device) });
  return <div className="dmAvatar" role="img" aria-label={label}>
    <Avatar size={32} src={src} status={typing ? null : status} device={device} className={typing ? "dmAvatar_cutout" : undefined} aria-hidden decoration={decoration} />
    {status && <Tooltip text={statusLabel(status)} spacing={9.5} labelChild={false}>
      <span className={cx("dmAvatar_status", typing ? "dmAvatar_wide" : device && `dmAvatar_${device}`)} aria-hidden>
        {typing && <TypingDots status={status} />}
      </span>
    </Tooltip>}
  </div>;
}

export function DMAvatar({ channel, user, active }: { channel: Channel; user?: User; active: boolean }) {
  if (channel.type === ChannelType.GROUP_DM) return <GroupAvatar channel={channel} />;
  const recipient = user ?? channel.recipients?.[0];
  return recipient ? <RecipientAvatar channel={channel} user={recipient} active={active} />
    : <Avatar size={32} src={defaultAvatarURL(channel.recipient_ids?.[0])} aria-hidden />;
}
