import { useEffect, useMemo, useState } from "react";
import { Avatar, Button, EmptyState, Modal, Popout, Spinner, Text, Tooltip } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import type { Channel, Role, User } from "@/discord/types";
import { getLocale, t } from "@/i18n";
import { CircleInformationIcon, XSmallIcon } from "@/icons";
import { bypassApplications, guestInvite } from "@/stores/actions/channelInvitePolicy";
import { canUnlink } from "@/stores/actions/guildIntegrations";
import { inviteActive, inviteExpiration, type GuildInvite } from "@/stores/actions/invites";
import { useAccess } from "@/stores/channelAccess";
import { getRole } from "@/stores/guild";
import { useUser } from "@/stores/user";
import { userAvatarURL } from "@/utils/cdn";
import { intToHex } from "@/utils/colors";
import { formatDate } from "@/utils/dates";
import { snowflake } from "@/utils/snowflake";
import { AppIcon } from "@/views/discoverApps/AppCard";
import { hideInstantInvites, hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { ChannelLinkEditor, useLinkedApp } from "./settings/IntegrationLinks";

interface InviteRowsProps {
  guildId: string;
  channel: Channel;
  invites?: GuildInvite[];
  loading: boolean;
  paused: boolean;
  busy: boolean;
  onBusy(busy: boolean): void;
  revoke(invite: GuildInvite): void;
}

function Inviter({ user }: { user?: User }) {
  const hidden = useStreamerMode(hidePersonalInformation);
  return <div className="channelInviter">
    {user && snowflake(user.id) && <Avatar size={24} src={userAvatarURL(user, false, 32)} aria-hidden />}
    <Text variant="body-sm/medium" lineClamp={1}><bdi>{user?.username ?? t("30mdIx")}</bdi>
      {!hidden && user?.discriminator && user.discriminator !== "0" && <Text tag="span" variant="body-sm/normal" color="text-muted">#{user.discriminator}</Text>}
    </Text>
  </div>;
}

function RoleBadge({ role }: { role: Role }) {
  return <span className="channelInviteRole" title={role.name}>
    <span style={{ backgroundColor: intToHex(role.color) ?? "var(--primary-300)" }} />
    <Text tag="bdi" variant="body-xs/medium" lineClamp={1}>{role.name}</Text>
  </span>;
}

function AssignedRoles({ guildId, roles }: Pick<InviteRowsProps, "guildId"> & Pick<GuildInvite, "roles">) {
  if (!roles?.length) return null;
  const current = roles.map((role) => getRole(guildId, role.id)).filter((role) => role != null);
  if (!current.length) return null;
  return <div className="channelInviteAssigned">
    <RoleBadge role={current[0]} />
    {current.length > 1 && <Popout renderPopout={() => <div className="channelInviteRoles">
      {current.map((role) => <RoleBadge key={role.id} role={role} />)}
    </div>}>
      <button type="button" className="wc-focus-ring" title={t("DY6n4q")} aria-label={t("DY6n4q")}>+{(current.length - 1).toLocaleString(getLocale())}</button>
    </Popout>}
  </div>;
}

function inviteCountdown(milliseconds: number) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const days = Math.floor(seconds / 86400);
  const clock = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60];
  if (days) clock.unshift(days);
  return clock.map((unit) => String(unit).padStart(2, "0")).join(":");
}

function Expiry({ until }: { until: number | null }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (until == null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until]);
  if (until == null) return <span aria-label={t("PqEzn8")} title={t("PqEzn8")}>&infin;</span>;
  return <Text variant="body-sm/normal" tabularNumbers title={t("eZSTa5", { date: formatDate(until, "LLL") })}>
    {inviteCountdown(until - now)}
  </Text>;
}

function InviteSource({ invite }: { invite: GuildInvite }) {
  const hidden = useStreamerMode(hideInstantInvites);
  const flags = invite.flags ?? 0;
  return <>
    <Text selectable={!hidden} variant="body-sm/normal" lineClamp={1}>{hidden ? "..." : invite.code}</Text>
    {invite.temporary && <Text variant="body-xs/normal" color="text-muted">{t("dy1ico")}</Text>}
    {!hidden && (flags & guestInvite) !== 0 && <Text variant="body-xs/normal" color="text-muted">{t("siexRS")}</Text>}
    {!hidden && (flags & bypassApplications) !== 0 && <Text variant="body-xs/normal" color="text-muted">
      {t("1i1bUl")} <Tooltip text={t("jvd/LF")}><span tabIndex={0}><CircleInformationIcon size="xxs" /></span></Tooltip>
    </Text>}
  </>;
}

function LinkedRow({ channel, appId, busy, onBusy }: Pick<InviteRowsProps, "channel" | "busy" | "onBusy"> & { appId: string }) {
  const { app, fallback } = useLinkedApp(appId);
  const [editing, setEditing] = useState(false);
  const user = useUser(channel.linked_lobby?.linked_by);
  const allowed = useAccess(() => canUnlink(channel));
  const close = () => setEditing(false);
  return <tr>
    <td><Inviter user={user} /></td>
    <td>{app ? <div className="channelInviter"><AppIcon app={app} size={20} /><Text variant="body-sm/normal" lineClamp={1}>{app.name}</Text></div>
      : fallback}</td>
    <td>{t("jHpxwo")}</td><td>{t("PqEzn8")}</td><td />
    <td>
      <Button variant="icon-only" size="tiny" icon={XSmallIcon} disabled={busy} aria-label={t("JmUENg")} onClick={() => setEditing(true)} />
      {editing && (allowed && app && canUnlink(channel) ? <ChannelLinkEditor channel={channel} app={app} onClose={close} onBusy={onBusy} />
        : <Modal title={t("JmUENg")} size="small" onClose={close}><Text>{t("SrvsML")}</Text></Modal>)}
    </td>
  </tr>;
}

export function ChannelInviteRows({ guildId, channel, invites, loading, paused, busy, onBusy, revoke }: InviteRowsProps) {
  const sorted = useMemo(() => invites?.toSorted((a, b) => {
    const left = a.inviter?.username.toLowerCase() ?? "";
    const right = b.inviter?.username.toLowerCase() ?? "";
    return left === right ? 0 : left < right ? -1 : 1;
  }), [invites]);
  const now = Date.now();
  const active = sorted?.filter((invite) => inviteActive(invite, now));
  const link = channel.linked_lobby;
  const appId = link?.application_id;
  const linked = snowflake(appId);
  let nearest = Infinity;
  if (active) for (const row of active) nearest = Math.min(nearest, inviteExpiration(row) ?? Infinity);
  useDeadline(nearest);
  if (!loading && !active?.length && !linked) return <EmptyState title={t("nU/Yt4")} />;
  return <div className="channelInviteScroll">
    <table className="channelInviteTable" aria-busy={loading} data-paused={paused}>
      <thead><tr>
        <th>{t("EgHyKy")}</th><th>{t(linked ? "l7VISQ" : "LBlFEN")}</th><th>{t("erWrmA")}</th>
        <th>{t("1aM27d")}</th><th>{t("LPJmL/")}</th><th aria-label={t("v6Yazx")} />
      </tr></thead>
      <tbody>{loading ? <tr><td colSpan={6}><Spinner type="spinningCircle" aria-label={t("pfChQr")} /></td></tr> : <>
        {active?.map((row) => <tr key={row.code}>
          <td><Inviter user={row.inviter} /></td><td><InviteSource invite={row} /></td>
          <td>{row.uses.toLocaleString(getLocale())}{row.max_uses > 0 && `/${row.max_uses.toLocaleString(getLocale())}`}</td>
          <td><Expiry until={inviteExpiration(row)} /></td>
          <td><AssignedRoles guildId={guildId} roles={row.roles} /></td>
          <td><Tooltip text={t("v6Yazx")}><Button variant="icon-only" icon={XSmallIcon} size="tiny" aria-label={t("v6Yazx")}
            disabled={busy} onClick={() => revoke(row)} /></Tooltip></td>
        </tr>)}
        {linked && <LinkedRow key={`${appId}:${link?.linked_at}:${link?.linked_by}`} appId={appId} channel={channel} busy={busy} onBusy={onBusy} />}
      </>}</tbody>
    </table>
  </div>;
}
