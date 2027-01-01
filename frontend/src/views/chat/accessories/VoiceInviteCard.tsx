import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Button, Popout, Scroller, Text, Tooltip } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { Channel, Guild, User } from "@/discord/types";
import { ChevronSmallRightIcon, EyeSlashIcon, StageIcon, VoiceNormalIcon } from "@/icons";
import { t } from "@/i18n";
import { useMember } from "@/stores/member";
import { displayAvatarURL } from "@/utils/cdn";
import { displayName } from "@/utils/names";
import { UserPopout } from "@/views/profile";
import "./voiceInviteCard.css";

export interface VoiceInviteCardProps {
  channel: Channel;
  guild: Pick<Guild, "id" | "name">;
  users: User[];
  authorId: string;
  own: boolean;
  connected: boolean;
  disabled: boolean;
  joining?: boolean;
  onJoin(): void;
  onVisit(): void;
}

function VoiceMember({ user, guildId, channelId, size, row = false }: { user: User; guildId: string; channelId: string; size: number; row?: boolean }) {
  const member = useMember(guildId, user.id);
  const name = displayName(user, member);
  const button = <button type="button" className={row ? "voiceInviteMember" : "voiceInviteFace"} aria-label={name} onClick={(event) => event.stopPropagation()}>
    <img width={size} height={size} src={displayAvatarURL(user, member, guildId, false, size)} alt="" draggable={false} />
    {row && <Text variant="body-sm/medium" tag="span" lineClamp={1}>{name}</Text>}
  </button>;
  const profile = <Popout position={row ? "left" : "right"} align={row ? "center" : "top"} renderPopout={({ closePopout }) => <UserPopout userId={user.id} guildId={guildId} channelId={channelId} onClose={closePopout} />}>{button}</Popout>;
  return row ? profile : <Tooltip text={name}><span className="voiceInviteFaceTooltip">{profile}</span></Tooltip>;
}

function VoiceOverflow({ users, guildId, channelId }: { users: User[]; guildId: string; channelId: string }) {
  const [shown, setShown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  function open() { clearTimeout(timer.current); setShown(true); }
  function closeSoon() { clearTimeout(timer.current); timer.current = setTimeout(() => setShown(false), 300); }
  const count = users.length - 3;
  return <Popout position="right" shouldShow={shown} onRequestOpen={open} onRequestClose={() => { clearTimeout(timer.current); setShown(false); }} renderPopout={() => <div className="voiceInvitePopover" onMouseEnter={open} onMouseLeave={closeSoon} onFocus={open} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) closeSoon(); }}>
    <Scroller className="voiceInviteUserList" fade role="list" aria-label={t("9Oq93m")}>
      {users.map((user) => <div key={user.id} role="listitem"><VoiceMember user={user} guildId={guildId} channelId={channelId} size={24} row /></div>)}
    </Scroller>
  </div>}>
    <button type="button" className="voiceInviteOverflow body-sm/semibold" aria-label={t("zRl6XR", { count: users.length })} onMouseEnter={open} onMouseLeave={closeSoon} onFocus={open} onBlur={closeSoon} onClick={(event) => event.stopPropagation()}>{count > 99 ? ">99" : `+${count}`}</button>
  </Popout>;
}

export function VoiceInviteCard({ channel, guild, users, authorId, own, connected, disabled, joining = false, onJoin, onVisit }: VoiceInviteCardProps) {
  const reducedMotion = useReducedMotion();
  const cloud = useRef<HTMLDivElement>(null);
  const [motion, setMotion] = useState({ x: 0, y: 0, scale: 1 });
  const authorPresent = users.some((user) => user.id === authorId);
  const othersCount = users.length - Number(authorPresent);
  const label = users.length === 0
    ? t(own ? "DVDvCD" : "TY77rq")
    : own ? t(authorPresent ? "2RWMFV" : "IWXzHV", { othersCount })
      : t(authorPresent ? "Da7tZx" : "3VbQvv", { othersCount });
  const overflow = users.length > 4;
  const count = Math.min(users.length, 4);
  const visible = overflow ? users.slice(0, 3) : users;
  const ChannelIcon = channel.type === 13 ? StageIcon : VoiceNormalIcon;
  function move(event: MouseEvent<HTMLDivElement>) {
    if (reducedMotion) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const face = cloud.current?.getBoundingClientRect();
    if (!rect.width || !rect.height || !face) return;
    const distance = Math.hypot(event.clientX - face.left - face.width / 2, event.clientY - face.top - face.height / 2);
    setMotion({ x: ((event.clientX - rect.left) / rect.width * 2 - 1) * 6, y: ((event.clientY - rect.top) / rect.height * 2 - 1) * 6, scale: 1 + Math.exp(-distance / (0.2 * Math.hypot(rect.width, rect.height))) * 0.08 });
  }
  return <div className="voiceInviteContainer">
    <div className="voiceInviteCard" onMouseMove={move} onMouseLeave={() => setMotion({ x: 0, y: 0, scale: 1 })}>
      <div className="voiceInviteGlow" aria-hidden /><div className="voiceInviteDots" aria-hidden />
      <div className="voiceInviteBody">
        <div className={`voiceInviteContent${users.length === 0 ? " voiceInviteContentFull" : ""}`}>
          <Tooltip text={`${guild.name} / ${channel.name}`}>
            <button type="button" className="voiceInviteBreadcrumb body-xs/medium" onClick={(event) => { event.stopPropagation(); onVisit(); }}>
              <ChannelIcon size="custom" width={12} height={12} /><span>{guild.name} / {channel.name}</span><ChevronSmallRightIcon size="custom" width={12} height={12} />
            </button>
          </Tooltip>
          <div className="voiceInviteLabels"><Text variant="body-md/medium" lineClamp={3}>{label}</Text>{users.length === 0 && <Text variant="body-sm/normal" color="text-muted">{t("wM2WTM")}</Text>}</div>
        </div>
        {users.length > 0 && <div className="voiceInviteCloudSlot"><div ref={cloud} className="voiceInviteCloud" data-count={count} data-reduced-motion={reducedMotion || undefined} style={{ transform: reducedMotion ? "none" : `translate3d(${motion.x}px, ${motion.y}px, 0) scale(${motion.scale})` }}>
          {visible.map((user, index) => <div className="voiceInviteCloudAvatar" key={user.id}><VoiceMember user={user} guildId={guild.id} channelId={channel.id} size={count === 1 ? 80 : index === 0 ? 60 : count > 2 && index === 1 ? 48 : 40} /></div>)}
          {overflow && <VoiceOverflow users={users} guildId={guild.id} channelId={channel.id} />}
        </div></div>}
      </div>
      <div className="voiceInviteChin"><Button fullWidth variant={connected ? "secondary" : "success"} disabled={disabled || joining} submitting={joining} onClick={(event) => { event.stopPropagation(); onJoin(); }}>{t(connected ? "3xjX0U" : "gpqgah")}</Button></div>
    </div>
    <div className="voiceInviteFooter"><EyeSlashIcon size="custom" width={14} height={14} /><Text variant="body-sm/medium" color="text-muted" lineClamp={1}>{t("fkg9mQ")}</Text></div>
  </div>;
}
