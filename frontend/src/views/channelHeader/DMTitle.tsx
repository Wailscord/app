import { useEffect, useMemo, useRef, useState } from "react";
import { AnchoredLayer, Avatar, Clickable, Text, Tooltip, openContextMenu } from "@/components/common";
import type { Channel, User } from "@/discord/types";
import { t } from "@/i18n";
import { channelPath, navigate } from "@/router";
import { getDiscoverableVoiceState, getMember, isVoiceChannel, useActivities, useChannel, useGuildStore, useMemberStore, useOnlineDevice, useRelationship, useStatus, useVoiceStateStore } from "@/stores";
import { useChannelBarrier } from "@/stores/channelAccess";
import { memberOf } from "@/stores/member";
import { displayName, userAvatarURL, userTag } from "@/utils";
import { CallVerifiedShield } from "@/views/audio/VoiceVerification";
import { ActivityType, customStatusOf, displayActivities } from "@/views/members/activity";
import { ActivityStatus } from "@/views/members/ActivityStatus";
import { openUserProfileModal } from "@/views/profile";
import { useActivityGame } from "@/views/profile/activity/ActivityMenu";
import { UserContextMenu } from "@/views/profile";
import { ServerIcon } from "@/views/settings/ServerIcon";

interface Alias { nickname: string; guildIds: string[] }

function useAliases(user: User): Alias[] {
  const members = useMemberStore((s) => s.v), guilds = useGuildStore((s) => s.v);
  return useMemo(() => {
    const names = new Map<string, string[]>();
    for (const guildId of memberOf(user.id)) {
      const nickname = getMember(guildId, user.id)?.nick;
      if (nickname && nickname !== user.global_name) names.set(nickname, [...names.get(nickname) ?? [], guildId]);
    }
    return Array.from(names, ([nickname, guildIds]) => ({ nickname, guildIds }));
  }, [user, members, guilds]);
}

function Aliases({ user, aliases }: { user: User; aliases: Alias[] }) {
  return <div className="akaPopover">
    <div className="akaHeader">
      <Text variant="body-md/semibold" color="text-strong" lineClamp={1}>{userTag(user)}</Text>
      <Text variant="body-xs/semibold" color="text-muted">{t("l1QVfj")}</Text>
    </div>
    <div className="akaDivider" />
    <div className="akaNames">{aliases.map(({ nickname, guildIds }) => <div key={nickname} className="akaRow">
      <Text variant="body-sm/medium" lineClamp={1}>{nickname}</Text>
      <span className="akaGuilds">{guildIds.slice(0, 3).map((id) => <ServerIcon key={id} id={id} size={20} />)}</span>
    </div>)}</div>
  </div>;
}

function useHover() {
  const [shown, setShown] = useState(false);
  const timer = useRef<number>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const show = () => { clearTimeout(timer.current); setShown(true); };
  const hide = () => { clearTimeout(timer.current); timer.current = window.setTimeout(() => setShown(false), 250); };
  return { shown, hover: { onMouseEnter: show, onMouseLeave: hide }, focus: { onFocus: show, onBlur: hide } };
}

function DMHeaderActivity({ user }: { user: User }) {
  const activities = useActivities(user.id);
  const state = useVoiceStateStore(() => getDiscoverableVoiceState(user.id));
  const channel = useChannel(state?.channel_id);
  const barrier = useChannelBarrier(channel, channel?.guild_id ?? null);
  const room = channel?.guild_id && isVoiceChannel(channel) && !barrier ? channel : undefined;
  const custom = customStatusOf(activities);
  const shown = displayActivities(activities);
  const game = useActivityGame(shown.find((activity) => activity.type === ActivityType.PLAYING)?.application_id ?? undefined);
  const open = game ?? (room && (() => navigate(channelPath(room.guild_id ?? null, room.id))));
  if (!custom && !shown.length && !room) return null;
  const voice = room && { channel: room, streaming: false, grouped: false };
  const split = custom && open;
  const main = <ActivityStatus large activities={split ? shown : activities} userId={user.id} voice={voice} bot={user.bot} />;
  return <div className="dmHeaderActivity">
    {open ? <Clickable className="dmHeaderActivityLink" onClick={open}>{main}</Clickable> : main}
    {split && (shown.length > 0 || room) && <Text variant="body-sm/normal" color="text-muted" aria-hidden>•</Text>}
    {split && <ActivityStatus large activities={[custom]} userId={user.id} />}
  </div>;
}

export function DMTitle({ channel, user }: { channel: Channel; user: User }) {
  const status = useStatus(user.id);
  const device = useOnlineDevice(user.id);
  const name = displayName(user, undefined, useRelationship(user.id));
  const aliases = useAliases(user);
  const { shown, hover, focus } = useHover();
  const target = useRef<HTMLDivElement>(null);
  const system = user.system === true;
  const known = !system && aliases.length > 0;
  const open = () => openUserProfileModal(user.id);
  const menu = (event: React.MouseEvent) => openContextMenu(event, (close) => <UserContextMenu user={user} channelId={channel.id} onClose={close} />);
  const label = <span>{name}</span>;
  return <>
    {!system && <div ref={target} className="dmHeaderAvatar" onContextMenu={menu} {...known ? hover : undefined}>
      <Clickable tabIndex={-1} aria-hidden onClick={open}>
        <Avatar src={userAvatarURL(user, false, 20)} size={20} status={status === "invisible" ? "offline" : status} device={device} />
      </Clickable>
    </div>}
    {known && shown && <AnchoredLayer target={target} position="bottom" align="start" spacing={8}>
      {() => <div {...hover}><Aliases user={user} aliases={aliases} /></div>}
    </AnchoredLayer>}
    <div className="titleWrapper" {...known ? { ...hover, ...focus } : undefined}>
      <h1 className="title body-md/medium" onContextMenu={menu}>
        <Clickable onClick={open}>{known ? label : <Tooltip text={userTag(user)} position="bottom" labelChild={false}>{label}</Tooltip>}</Clickable>
        <CallVerifiedShield channelId={channel.id} />
      </h1>
    </div>
    <DMHeaderActivity user={user} />
  </>;
}
