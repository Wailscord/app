import { useMemo, type MouseEvent } from "react";
import { Button, Text } from "@/components/common";
import { gameIsRestricted } from "@/discord/games";
import { ChannelType, type Channel } from "@/discord/types";
import { t, tx, type MessageKey } from "@/i18n";
import { EnvelopeIcon } from "@/icons";
import { InvitePreview } from "@/markdown/InvitePreview";
import { channelPath, navigate, navigateToGuild, navigateToInviteChannel, openAppDirectory } from "@/router";
import { getChannel, getCurrentUserId, isAgeRestrictedChannel, isThread, isVoiceChannel, renderEmbeds, useChannel, useCurrentUser, useGuild, useMember, useUserSetting } from "@/stores";
import { canOpenInvitedGroup, inviteActivity, inviteProfile, usableInvite, type Invite, type InviteActivity } from "@/stores/actions/guilds";
import { useScreeningStore } from "@/stores/actions/memberScreening";
import { getApplication } from "@/stores/applications";
import { useChannelBarrier } from "@/stores/channelAccess";
import { useChannelActivity } from "@/stores/channelActivity";
import { friendInviteDM, useFriendInvite } from "@/stores/friendInvites";
import { inviteVoiceTarget } from "@/stores/voiceInvites";
import { isJoinedGuild } from "@/stores/guild";
import { isCurrentMessageInvite, useMessageInvite, useMessageInviteError } from "@/stores/messageInvites";
import type { DiscordAPIError } from "@/stores/actions/messages";
import { getCurrentUser, useUserStore } from "@/stores/user";
import { StudentHubModal } from "@/views/guilds/StudentHubModal";
import { guildAcronym } from "@/views/guilds/ordering";
import type { InviteReference } from "@/discord/inviteLinks";
import { profileAction } from "@/stores/resolvedInvites";
import { guildIconURL, userAvatarURL } from "@/utils/cdn";
import { userTag } from "@/utils/names";
import { channelTypeIcon } from "@/views/guilds/ChannelIcon";
import { openModal } from "@/views/menus/shared";
import { hideInstantInvites, hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { ActivityPlayers } from "./ActivityPlayers";
import { AppEmbed, PendingCard, RestrictedApp, useMessageApplication } from "./AppDirectoryEmbeds";
import { GroupInviteCard } from "./GroupInviteCard";
import { InviteExpiry } from "./InviteExpiry";
import { GuildInviteCard } from "./GuildInviteCard";
import { VoiceInvitation } from "./VoiceInvitation";
import { EventInvitation } from "./EventInvitation";
import { ObscuredMedia } from "./attachments";

function preview(invite: Invite, account: string) {
  if (account !== getCurrentUserId() || !isCurrentMessageInvite(invite) || !usableInvite(invite)) return;
  openModal((close) => <InvitePreview code={invite.code} account={account} expectedInvite={invite} fromMessage close={close} />);
}

function MemberCounts({ invite }: { invite: Invite }) {
  const { approximate_member_count: members, approximate_presence_count: online } = invite;
  return <Text tag="span" variant="body-xs/normal" className="appInviteCounts" color="none">
    {online != null && online > 0 && <span className="online">{t("LC+S+m", { membersOnline: online })}</span>}
    {members != null && <span>{t("zRl6XR", { count: members })}</span>}
  </Text>;
}

interface ActivityProps { invite: Invite; expected: InviteActivity; channel: Channel }

function ApplicationInvite({ invite, expected, channel }: ActivityProps) {
  const user = useCurrentUser();
  const guild = useGuild(expected.guildId);
  const member = !!guild && isJoinedGuild(guild.id);
  const app = useMessageApplication(expected.applicationId);
  const { target, instance, joined } = useChannelActivity(app, channel.id);
  if (!user || !app?.embedded_surfaces?.includes(0) || !guild) return null;
  if ((user.nsfw_allowed !== true || !isAgeRestrictedChannel(channel)) && gameIsRestricted(app, false)) {
    return <RestrictedApp invitation adult={user.nsfw_allowed === true} />;
  }
  const current = () => isCurrentMessageInvite(invite) && getApplication(app.id) === app;
  const view = app.is_discoverable ? (event: MouseEvent) => {
    event.stopPropagation();
    if (current()) openAppDirectory(null, app.id);
  } : undefined;
  const disabled = member && (!target || joined);
  const label = !member ? "2BP08E" : joined ? "DPfdsq" : instance ? "sqe0hj" : "RscU7I";
  const button = <Button fullWidth variant="overlay-primary" disabled={disabled} title={member && !target ? t("hHGrWz") : undefined}
    onClick={(event) => {
      event.stopPropagation();
      if (!current() || disabled) return;
      preview(invite, user.id);
    }}>{t(label)}</Button>;
  const Icon = channelTypeIcon(channel, guild);
  return <AppEmbed className="appActivityInvite" app={app} header={app.name} title={t("7vb6nw")} action={view} button={button}>
    <span className={instance ? "appInviteDestination" : "appInviteDestination ended"}><Icon size="xs" />
      <Text tag="span" variant="body-xs/normal" lineClamp={1} color="none">
        {tx("dc+LW4", { channelName: channel.name ?? "", serverName: guild.name })}
      </Text>
    </span>
    {member ? instance && <ActivityPlayers instance={instance} summary /> : <MemberCounts invite={invite} />}
  </AppEmbed>;
}

function ActivityDestination({ invite, expected }: Omit<ActivityProps, "channel">) {
  const channel = useChannel(expected.channelId);
  const barrier = useChannelBarrier(channel, expected.guildId);
  if (!channel || barrier || channel.guild_id !== expected.guildId || channel.type !== expected.channelType) return null;
  return <ApplicationInvite invite={invite} expected={expected} channel={channel} />;
}

function ServerInvite({ invite, account }: { invite: Invite; account: string }) {
  const profile = useMemo(() => inviteProfile(invite), [invite]);
  const guild = useGuild(profile?.id);
  const member = useMember(profile?.id, account);
  const request = useScreeningStore((s) => profile && s.requests.get(profile.id));
  if (!profile || !usableInvite(invite)) return null;
  const joined = !!guild && isJoinedGuild(profile.id);
  const grant = joined && invite.roles?.some((role) => !member?.roles.includes(role.id));
  const action = grant ? "roles" : profileAction(profile, joined, false, !!request, { bypass: ((invite.flags ?? 0) & 8) !== 0 });
  const label = action === "roles" ? "MMlhsr" : action === "visit" ? "IRoQXr" : action === "application" ? "4yfIDk" :
    action === "apply" ? "7XdMW2" : "VJlc0S";
  const current = () => account === getCurrentUserId() && isCurrentMessageInvite(invite);
  function activate() {
    if (!profile || !current()) return;
    if (action === "application") {
      if (request === useScreeningStore.getState().requests.get(profile.id)) navigate(`/member-verification/${profile.id}`);
      return;
    }
    if (action !== "visit") return preview(invite, account);
    if (isJoinedGuild(profile.id)) navigateToInviteChannel(profile.id, invite.channel);
  }
  const visit = joined ? () => { if (current() && isJoinedGuild(profile.id)) navigateToGuild(profile.id); } : undefined;
  return <><GuildInviteCard profile={profile} roles={invite.roles} label={t(label)} activate={activate} visit={visit} /><InviteExpiry invite={invite} /></>;
}

function FriendInvite({ invite, account }: { invite: Invite; account: string }) {
  const { inviter, blocked, friend, dm } = useFriendInvite(invite);
  const hidden = useStreamerMode(hidePersonalInformation);
  if (!inviter || blocked || hidden || !usableInvite(invite)) return null;
  const own = inviter.id === account;
  const open = () => {
    if (dm && getCurrentUserId() === account && isCurrentMessageInvite(invite) && friendInviteDM(inviter.id) === dm) {
      navigate(channelPath(null, dm));
    }
  };
  const identity = <>
    <img width={56} height={56} src={userAvatarURL(inviter, false, 112)} alt="" draggable={false} />
    <span>
      <Text variant="heading-sm/semibold" color="text-strong" lineClamp={1}><bdi>{inviter.username}</bdi></Text>
      <Text variant="body-sm/normal" color="text-subtle" lineClamp={1}><bdi>{userTag(inviter)}</bdi></Text>
    </span>
  </>;
  return <div className="appEmbedPending friendInviteCard">
    <Text variant="heading-sm/semibold" color="interactive-text-default" lineClamp={1}>{t(own ? "eQyu1F" : "PYJHW6")}</Text>
    <div className="friendInviteBody">
      {dm ? <button type="button" className="friendInviteIdentity wc-focus-ring" onClick={open}>{identity}</button>
        : <div className="friendInviteIdentity">{identity}</div>}
      <Button variant={friend || own ? "secondary" : "success"} disabled={own || (friend && !dm)}
        onClick={friend ? open : () => preview(invite, account)}>{t(friend ? "xhxnPn" : "ib7Ng1")}</Button>
    </div>
  </div>;
}

function PlainInvite({ invite, account, own }: { invite: Invite; account: string; own: boolean }) {
  const { guild } = invite;
  const joined = !!guild && isJoinedGuild(guild.id);
  useGuild(guild?.id);
  if (!guild || !usableInvite(invite)) return null;
  const icon = guildIconURL(guild, 96), hub = guild.features?.includes("HUB");
  return <div className="appEmbedPending streamInviteCard">
    <Text variant="heading-sm/semibold" color="interactive-text-default">{t(hub ? own ? "UxmnHx" : "sigPEf" : own ? "oU/lsl" : "BoQUFf")}</Text>
    <div className="streamInviteRow">
      <span className="streamInviteGuildIcon" aria-hidden>{icon ? <img width={48} height={48} src={icon} alt="" /> : guildAcronym(guild.name)}</span>
      <div className="streamInviteInfo"><Text variant="heading-sm/medium" color="text-strong" lineClamp={1}><bdi>{guild.name}</bdi></Text><MemberCounts invite={invite} /></div>
      <Button variant="success" onClick={() => {
        if (account !== getCurrentUserId() || !isCurrentMessageInvite(invite)) return;
        if (isJoinedGuild(guild.id)) navigateToInviteChannel(guild.id, invite.channel);
        else preview(invite, account);
      }}>{t(joined ? "cEnaWx" : "XpeFYr")}</Button>
    </div>
    {hub && <Text variant="body-sm/normal">{tx("/o1IfA", { onClick: "", $link: (children, key) =>
      <button key={key} type="button" className="chatGiftLink" onClick={() => openModal((close) => <StudentHubModal onClose={close} />)}>{children}</button> })}</Text>}
  </div>;
}

const errorTitles: Record<number, [MessageKey, MessageKey]> = {
  30001: ["ttJ/hj", "iLyuDO"], 30019: ["ZZlox4", "ZUEGFn"], 400002: ["kJwpBW", "ZUEGFn"], 20024: ["2yTd7D", "vRw5lm"], 20086: ["TCXgZL", "8Ow7Xi"],
};

function FailedInvite({ error, own }: { error: DiscordAPIError; own: boolean }) {
  const premium = useUserStore(() => getCurrentUser()?.premium_type === 2);
  const known = error.code == null ? undefined : errorTitles[error.code];
  return <div className="appEmbedPending inviteInvalid">
    <Text variant="body-sm/medium" color="text-muted">{t(own ? "C89OLE" : "YVub5y")}</Text>
    <div className="appEmbedInvalid"><span><EnvelopeIcon size="custom" width={26} height={26} /></span>
      <div><Text variant="heading-sm/medium" color="text-feedback-critical">{known ? t(known[0], { quantity: premium ? 200 : 100 }) : t("Jhx/ud")}</Text>
        <Text variant="body-sm/normal" color="interactive-text-default">{known ? t(known[1]) : error.message}</Text></div>
    </div>
  </div>;
}

function InviteCard({ code, eventId, authorId }: InviteReference & { authorId?: string }) {
  const invite = useMessageInvite(code, eventId);
  const error = useMessageInviteError(code, eventId);
  const user = useCurrentUser();
  if (user && !invite && error) return <FailedInvite error={error} own={authorId === user.id} />;
  if (!user || !invite) return null;
  const own = authorId === user.id;
  if (typeof invite === "string") return <PendingCard invalid={invite !== "pending"} invite={invite} own={own} />;
  if (invite.code !== code) return null;
  if (invite.target_type === 2) {
    const expected = inviteActivity(invite, code);
    return expected && usableInvite(invite) ? <ActivityDestination invite={invite} expected={expected} /> : null;
  }
  if (invite.guild_scheduled_event) return <EventInvitation invite={invite} account={user.id} />;
  const voice = inviteVoiceTarget(invite);
  if (voice) return <VoiceInvitation invite={invite} target={voice} account={user.id} authorId={authorId} />;
  if (invite.target_type != null || invite.target_application || invite.guild_scheduled_event) return null;
  const { channel, guild } = invite;
  if (!guild && (!channel || channel.type === ChannelType.DM)) return <FriendInvite invite={invite} account={user.id} />;
  if (!guild && channel?.type === ChannelType.GROUP_DM && (invite.type == null || invite.type === 1) &&
    invite.guild_id == null && !invite.roles?.length && !invite.profile) {
    return <GroupInviteCard invite={invite} own={own} activate={() => {
      if (!isCurrentMessageInvite(invite) || getCurrentUserId() !== user.id) return;
      const local = getChannel(channel.id);
      if (!local) preview(invite, user.id);
      else if (canOpenInvitedGroup(local)) navigate(channelPath(null, channel.id));
    }} />;
  }
  if (!guild) return null;
  if (guild.features?.includes("HUB") || (channel && (isThread(channel) || isVoiceChannel(channel))) || !inviteProfile(invite)) {
    return <PlainInvite invite={invite} account={user.id} own={own} />;
  }
  return <ServerInvite invite={invite} account={user.id} />;
}

interface Props { links: InviteReference[]; authorId?: string; spoiler: boolean; edited: string | null }

export function InviteEmbeds({ links, authorId, spoiler, edited }: Props) {
  const visible = useUserSetting(renderEmbeds);
  const hidden = useStreamerMode(hideInstantInvites);
  if (!visible || hidden) return null;
  return links.map((link) => spoiler
    ? <ObscuredMedia key={`${link.code}:${link.eventId ?? ""}:${edited}`} spoiler><InviteCard {...link} authorId={authorId} /></ObscuredMedia>
    : <InviteCard key={`${link.code}:${link.eventId ?? ""}`} {...link} authorId={authorId} />);
}
