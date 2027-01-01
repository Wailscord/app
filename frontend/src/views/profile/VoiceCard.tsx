import { useState, type ReactNode } from "react";
import { OverflowCount, Avatar, Button, Text, Tooltip, cx } from "@/components/common";
import { streamGame } from "@/discord/streamRequest";
import { ChannelType, type Channel, type User, type VoiceState } from "@/discord/types";
import { ChevronSmallRightIcon, CircleInformationIcon, PencilIcon } from "@/icons";
import { t } from "@/i18n";
import { Markdown, parseVoiceChannelStatus } from "@/markdown";
import { proxied } from "@/platform/native";
import { channelPath, navigate, navigateToGuild } from "@/router";
import { useStatusGames } from "@/stores/actions/statusGames";
import { useVoiceStatusAction, useVoiceStatusChannel } from "@/stores/actions/voiceStatus";
import { getChannel, isPrivateChannel, isVoiceChannel } from "@/stores/channel";
import { ageGate, useAccess } from "@/stores/channelAccess";
import { useDataConsents } from "@/stores/actions/consent";
import { getGuild, useGuild } from "@/stores/guild";
import { useMember } from "@/stores/member";
import { can } from "@/stores/permission";
import { getActivities, usePresenceStore, useStatus } from "@/stores/presence";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { getCurrentUserId, getUser } from "@/stores/user";
import { useUserAffinities } from "@/stores/userAffinities";
import { getDiscoverableVoiceState, getVoiceState, useVoiceStatesForChannel, useVoiceStateStore } from "@/stores/voiceState";
import { useVoiceInviteState } from "@/stores/voiceInvites";
import { displayAvatarURL, guildIconURL } from "@/utils/cdn";
import { displayName } from "@/utils/names";
import { Permissions } from "@/utils/permissions";
import { joinVoiceShortcut } from "@/views/audio/GuildVoiceJoin";
import { useCallName } from "@/views/audio/ScreenShare";
import { useStreamWatch } from "@/views/audio/useStreamWatch";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";
import { spaceGatePolicy, spacesGated } from "@/views/authentication/spaceGate";
import { CallModal } from "@/views/channelHeader/CallActions";
import { channelTypeIcon } from "@/views/guilds/ChannelIcon";
import { guildAcronym } from "@/views/guilds/ordering";
import { openVoiceStatus } from "@/views/guilds/VoiceStatus";
import { useStreamPreview } from "@/views/members/activity/ActivityRoom";
import { openModal } from "@/views/menus/shared";
import { hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { CardShell, type CardSurface } from "./activity/CardShell";
import { EMBEDDED } from "./gameJoin";
import "./voiceCard.css";

const clusters = {
  popout: [
    [[25, 25, 47]],
    [[12, 12, 33], [42, 42, 43]],
    [[8, 17, 30], [25, 52, 37], [48, 8, 40]],
    [[8, 8, 37], [12, 55, 30], [55, 12, 30], [52, 52, 37]],
  ],
  modal: [
    [[23, 23, 52]],
    [[13, 13, 32], [41, 41, 44]],
    [[9, 14, 31], [27, 53, 34], [52, 11, 36]],
    [[10, 10, 36], [10, 57, 31], [57, 10, 31], [52, 52, 36]],
  ],
} as const;

function useChannelPeople(channel: Channel) {
  const states = useVoiceStatesForChannel(channel.id);
  const personal = useDataConsents((s) => !!s.values?.personalization);
  const affinities = useUserAffinities((s) => s.users);
  const people = states.flatMap(({ user_id: id, member }) => getUser(id) ?? member?.user ?? []);
  if (!personal) return people;
  const near = new Map(affinities.map((row) => [row.other_user_id, row.vc_probability ?? 0]));
  return people.sort((a, b) => (near.get(b.id) ?? 0) - (near.get(a.id) ?? 0));
}

function Person({ user, channel }: { user: User; channel: Channel }) {
  const member = useMember(channel.guild_id ?? "", user.id);
  return <Tooltip text={displayName(user, member)} labelChild={false}><img src={displayAvatarURL(user, member, channel.guild_id, false, 80)} alt="" /></Tooltip>;
}

function Cluster({ channel, surface }: { channel: Channel; surface: CardSurface }) {
  const people = useChannelPeople(channel);
  const extra = people.length - 4;
  const slots = people.length ? clusters[surface === "modal" ? "modal" : "popout"][Math.min(people.length, 4) - 1] : [];
  const counter = extra >= 9 ? 3 : 1;
  return <div className="vc-cluster">{slots.map(([top, left, size], i) =>
    <div key={people[i].id} style={{ top: `${top}%`, insetInlineStart: `${left}%`, width: `${size}%`, height: `${size}%` }}>
      {extra > 0 && i === counter ? <Text tag="span" variant="body-xs/semibold">{extra + 1 > 99 ? ">99" : `+${extra + 1}`}</Text> :
        <Person user={people[i]} channel={channel} />}
    </div>)}</div>;
}

export const inVoiceChannel = (channel: Channel) => {
  const me = getCurrentUserId();
  return !!me && getVoiceState(channel.guild_id, me)?.channel_id === channel.id;
};

export function openVoice(channel: Channel, onClose?: () => void) {
  const joined = inVoiceChannel(channel), request = joined ? undefined : voiceJoinRequest(channel.id);
  onClose?.();
  navigate(channelPath(channel.guild_id ?? null, channel.id));
  if (joined) return;
  if (request) joinVoiceShortcut(request);
  else if (isPrivateChannel(channel)) openModal((close) => <CallModal channel={channel} mode="voice" onClose={close} />);
}

const canConnect = (channel: Channel) => isPrivateChannel(channel) || can(Permissions.CONNECT, channel);

interface CardProps { channel: Channel; surface: CardSurface; onClose?: () => void }

function JoinVoice({ channel, surface, onClose }: CardProps) {
  const allowed = useAccess(() => canConnect(channel) && !(spacesGated(spaceGatePolicy()) && ageGate(channel)));
  const joined = useVoiceStateStore(() => inVoiceChannel(channel));
  if (!allowed) return null;
  const stage = channel.type === ChannelType.GUILD_STAGE_VOICE, call = isPrivateChannel(channel);
  const label = joined ? surface === "modal" ? "3xjX0U" : call ? "7hwn2A" : stage ? "Acqcot" : "BXxdl7"
    : surface === "modal" ? "VJlc0S" : call ? "ozoE2A" : stage ? "7vb2cc" : "96ANUN";
  return <Button size="small" variant="secondary" fullWidth={surface !== "modal"} onClick={(event) => {
    event.stopPropagation();
    openVoice(channel, onClose);
  }}>{t(label)}</Button>;
}

function ChannelLine({ channel, onClose }: Omit<CardProps, "surface">) {
  const guild = useGuild(channel.guild_id);
  const call = useCallName(channel);
  const name = guild ? channel.name : call;
  const allowed = useAccess(() => canConnect(channel));
  const Icon = channelTypeIcon(channel, guild);
  return <div>
    <Text tag="div" variant="heading-xs/semibold" className="vc-channel"><Icon size="xxs" />
      {allowed ? <button type="button" className="vc-link wc-focus-ring" onClick={(event) => { event.stopPropagation(); openVoice(channel, onClose); }}>{name}</button> : name}
    </Text>
    {guild && <Text tag="div" variant="body-xs/normal" lineClamp={1}><button type="button" className="vc-link wc-focus-ring" onClick={(event) => {
      event.stopPropagation();
      onClose?.();
      navigateToGuild(guild.id);
    }}>{t("hq/Qze", { guildName: guild.name })}</button></Text>}
  </div>;
}

function ChannelStatus({ channel: { id, guild_id: guildId }, onClose }: Omit<CardProps, "surface">) {
  const channel = useVoiceStatusChannel(id);
  const editable = useVoiceStatusAction(id) === "set";
  const status = useStatusGames(channel?.status ?? "");
  const redact = useStreamerMode(hideInstantInvites);
  const nodes = status ? parseVoiceChannelStatus(redact ? redactInvites(status) : status) : undefined;
  const text = nodes && <Markdown nodes={nodes} channelId={id} guildId={guildId} />;
  if (!editable) return text ? <Text tag="div" variant="body-xs/normal" color="text-subtle" lineClamp={1}>{text}</Text> : null;
  return <button type="button" className={cx("vc-status body-xs/normal wc-focus-ring", !!text && "set")} onClick={(event) => {
    event.stopPropagation();
    onClose?.();
    openVoiceStatus(id);
  }}><span>{text ?? t("Mgpxiw")}</span><PencilIcon size="xxs" aria-label={t("bt75uw")} /></button>;
}

interface UserCardProps extends CardProps { userId: string; menu?: ReactNode }

export function VoiceCard({ userId, channel, surface, menu, onClose }: UserCardProps) {
  const name = useCallName(channel);
  const call = isPrivateChannel(channel);
  const own = userId === getCurrentUserId() && <Tooltip text={t(call ? "+DsWbX" : "xOVEjc")}>
    <span className="vc-hint"><CircleInformationIcon size="xxs" /></span></Tooltip>;
  const action = <JoinVoice channel={channel} surface={surface} onClose={onClose} />;
  return <CardShell userId={userId} surface={surface} heading={t(call ? "9FaEzi" : channel.type === ChannelType.GUILD_STAGE_VOICE ? "QygGCN" : "msxteM")} tags={own} name={name ?? undefined} menu={menu} onClose={onClose}>
    <div className="up-activityContent">
      <Cluster channel={channel} surface={surface} />
      <div className="vc-details">
        <ChannelLine channel={channel} onClose={onClose} />
        {channel.type === ChannelType.GUILD_VOICE && <ChannelStatus channel={channel} onClose={onClose} />}
        {surface === "modal" && action}
      </div>
    </div>
    {surface !== "modal" && action}
  </CardShell>;
}

function ChannelPeople({ channel }: { channel: Channel }) {
  const people = useChannelPeople(channel);
  return <div className="vc-people" role="group" aria-label={t("jNqDh/")}>
    {people.slice(0, 3).map((user) => <Tooltip key={user.id} text={displayName(user)}><span><Avatar src={displayAvatarURL(user, undefined, channel.guild_id)} size={16} /></span></Tooltip>)}
    {people.length > 3 && <Text tag="span" variant="body-xs/medium" color="text-muted"><OverflowCount count={people.length - 3} /></Text>}
  </div>;
}

export function VoiceLine({ channel, onClose }: Omit<CardProps, "surface">) {
  const guild = useGuild(channel.guild_id);
  const allowed = useAccess(() => canConnect(channel));
  const Icon = channelTypeIcon(channel, guild);
  if (!guild) return null;
  const icon = guildIconURL(guild, 32, false);
  const name = <Text tag="span" variant="body-xs/normal" color="text-subtle" lineClamp={1}>{channel.name}</Text>;
  return <><div className="vc-divider" /><div className="vc-line">
    <Tooltip text={guild.name}><button type="button" className="vc-guild wc-focus-ring" aria-label={guild.name} onClick={() => { onClose?.(); navigateToGuild(guild.id); }}>
      {icon ? <img src={icon} alt="" /> : guildAcronym(guild.name)}</button></Tooltip>
    <ChevronSmallRightIcon size="xxs" color="var(--text-subtle)" />
    <div className="vc-lineChannel"><Icon size="xxs" color="var(--text-subtle)" />
      {allowed ? <button type="button" className="vc-link wc-focus-ring" onClick={() => openVoice(channel, onClose)}>{name}</button> : name}</div>
    <ChannelPeople channel={channel} />
  </div></>;
}

const streamArt = "https://cdn.discordapp.com/assets/content/aae89003d59a1869c482689e003df70cfe75daa25051f38cd884b9c93d44ac63.svg";

export function StreamCard({ userId, channel, stream, surface, menu, onClose }: UserCardProps & { stream: VoiceState }) {
  const target = { guildId: channel.guild_id ?? "", channelId: channel.id, channelType: channel.type, streamUserId: userId };
  const { connected, watching } = useVoiceInviteState(target);
  const name = useCallName(channel);
  const game = usePresenceStore(() => getActivities(userId).find(streamGame));
  const preview = useStreamPreview(target, stream);
  const [failed, setFailed] = useState<string>();
  const { label, description, available, watch } = useStreamWatch({
    target, stream, connected, watching, close: onClose, current: () => !isBlockedOrIgnored(userId),
  });
  const action = userId !== getCurrentUserId() && <JoinVoice channel={channel} surface={surface} onClose={onClose} />;
  const image = <button type="button" className="vc-stream wc-focus-ring" aria-label={description} disabled={!available} onClick={(event) => {
    event.stopPropagation();
    watch(event.shiftKey);
  }}>
    {preview && failed !== preview ? <img src={proxied(preview)} alt="" draggable={false} onError={() => setFailed(preview)} /> :
      <span className="body-sm/medium"><img src={proxied(streamArt)} alt="" draggable={false} />{surface !== "modal" && t(canConnect(channel) ? "uQZTBV" : "pgUTZC")}</span>}
    {surface !== "modal" && <strong className="body-sm/medium">{label}</strong>}
  </button>;
  return <CardShell userId={userId} surface={surface} heading={game ? t("4CQq9Q", { name: game.name }) : t("Jpkr/q")} name={name ?? undefined} menu={menu} onClose={onClose}
    tags={<span className="guilds-live">{t("dI3q4h")}</span>}>
    {surface === "modal" ? <div className="up-activityContent">{image}<div className="vc-details">
      <ChannelLine channel={channel} onClose={onClose} /><ChannelPeople channel={channel} />{action}</div></div> :
      <>{image}<VoiceLine channel={channel} onClose={onClose} />{action}</>}
  </CardShell>;
}

function visibleVoice(userId: string, guildId?: string | null) {
  const voice = guildId ? getVoiceState(guildId, userId) : getDiscoverableVoiceState(userId);
  const channel = voice?.discoverable !== false && getChannel(voice?.channel_id);
  if (!voice || !channel || !isPrivateChannel(channel) && !(isVoiceChannel(channel) && can(Permissions.VIEW_CHANNEL, channel))) return;
  return channel;
}

export function useVoicePresence(userId: string, guildId?: string | null) {
  const select = () => visibleVoice(userId, guildId);
  useVoiceStateStore(select);
  const channel = useAccess(select);
  const voice = useVoiceStateStore(() => guildId ? getVoiceState(guildId, userId) : getDiscoverableVoiceState(userId));
  const hidden = useRelationshipStore(() => isBlockedOrIgnored(userId));
  const offline = ["offline", "invisible"].includes(useStatus(userId));
  const playing = usePresenceStore(() => getActivities(userId).some((a) => ((a.flags ?? 0) & EMBEDDED) !== 0 && a.session_id === voice?.session_id));
  if (!channel || !voice || hidden || offline) return {};
  const guild = getGuild(channel.guild_id);
  if (voice.self_stream && guild) return { stream: { channel, voice } };
  return playing ? {} : { voice: channel };
}
