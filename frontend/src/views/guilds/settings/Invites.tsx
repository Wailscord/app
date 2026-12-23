import { useEffect, useState } from "react";
import { Button, ConfirmModal, CopyButton, EmptyState, Heading, Spinner, Text } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import type { Guild } from "@/discord/types";
import { getLocale, t } from "@/i18n";
import { CircleErrorIcon } from "@/icons";
import { canWriteIncident, useIncident } from "@/stores/actions/guildIncidents";
import { fetchGuildInvites, inviteActive, inviteExpiration, inviteLink, revokeInvite, type GuildInvite } from "@/stores/actions/invites";
import { isVoiceChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { getGuild } from "@/stores/guild";
import { can } from "@/stores/permission";
import { displayName } from "@/utils";
import { formatDate } from "@/utils/dates";
import { Permissions } from "@/utils/permissions";
import { InviteModal } from "@/views/menus/InviteModal";
import { hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { openSecurityActions } from "../SecurityActions";

function channelLabel({ channel }: GuildInvite) {
  if (!channel) return t("XpUuoU");
  return `${isVoiceChannel(channel) ? "" : "#"}${channel.name ?? channel.id}`;
}

function InviteRow({ invite, hidden, revoke, disabled }: { invite: GuildInvite; hidden: boolean; revoke: () => void; disabled: boolean }) {
  const until = inviteExpiration(invite);
  const expired = !inviteActive(invite);
  useDeadline(expired || until == null ? Infinity : until);
  const locale = getLocale();
  const inviter = invite.inviter ? displayName(invite.inviter) : t("30mdIx");
  return <div className="guildSettingsRow">
    <div className="guildSettingsMember">
      <Text variant="body-md/medium">{hidden ? t("FDIKss") : invite.code}</Text>
      <Text variant="body-sm/normal" color="text-subtle">{channelLabel(invite)}</Text>
      <Text variant="body-sm/normal" color="text-subtle">{t("+3iypQ", { username: inviter })}</Text>
    </div>
    <div className="guildSettingsMember">
      <Text variant="body-sm/medium">{t("erWrmA")}: {invite.uses.toLocaleString(locale)} / {invite.max_uses ? invite.max_uses.toLocaleString(locale) : t("GiTC5a")}</Text>
      <Text variant="body-sm/normal" color="text-subtle">{expired ? t("isTJ7A") : until == null ? t("5u4A6V") : t("eZSTa5", { date: formatDate(until, "LLL") })}</Text>
      {invite.temporary && <Text variant="body-sm/normal" color="text-subtle">{t("dy1ico")}</Text>}
    </div>
    {!expired && <CopyButton text={inviteLink(invite.code)} />}
    <Button size="small" variant="secondary" disabled={disabled} onClick={revoke}>{t("v6Yazx")}</Button>
  </div>;
}

export function Invites({ guild }: { guild: Guild }) {
  const hidden = useStreamerMode(hideInstantInvites);
  const { invites: pausedUntil, permanent } = useIncident(guild);
  const manager = useAccess(() => canWriteIncident(guild.id));
  const canCreate = useAccess(() => can(Permissions.CREATE_INSTANT_INVITE, getGuild(guild.id)));
  const paused = manager && (permanent || pausedUntil > 0);
  const [invites, setInvites] = useState<GuildInvite[]>();
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [confirm, setConfirm] = useState<GuildInvite>();
  const [revoking, setRevoking] = useState(false);
  useEffect(() => {
    let current = true;
    setInvites(undefined);
    setError("");
    fetchGuildInvites(guild.id).then(
      (list) => { if (current) setInvites(list); },
      (e: unknown) => { if (current) setError(e instanceof Error ? e.message : t("4sILBU")); },
    );
    return () => { current = false; };
  }, [guild.id, revision]);

  const revoke = async (invite: GuildInvite) => {
    setError("");
    setRevoking(true);
    try {
      await revokeInvite(guild.id, invite.code);
      setInvites((rows) => rows?.filter((row) => row.code !== invite.code));
    } catch (e) {
      setError(e instanceof Error ? e.message : t("iLdiqY"));
    } finally { setRevoking(false); }
  };
  if (!invites && !error) return <Spinner type="spinningCircle" />;
  return <>
    <Heading variant="heading-lg/semibold">{t("9F90ic")}</Heading>
    {canCreate && <Text color="text-default" variant="body-md/medium">{t("gn3Poi")}</Text>}
    <div className="guildSettingsFilter guildInviteActions">
      <Text variant="body-md/medium" className="guildSettingsName">{t(invites && !invites.length ? "AmwmLg" : "DjWsya")}</Text>
      <Button variant="secondary" size="small" disabled={revoking} onClick={() => setRevision((n) => n + 1)}>{t(error ? "w3ND8L" : "wzzjk9")}</Button>
      {manager && <Button variant={paused ? "brand" : "critical-secondary"} size="small" aria-haspopup="dialog" onClick={() => openSecurityActions(guild.id)}>
        {t(paused ? "/dbw3H" : "Uwsjn6")}
      </Button>}
      {invites && <Button size="small" disabled={revoking} onClick={() => setCreating(true)}>{t("KmK3q4")}</Button>}
    </div>
    {paused && <div className="guildInvitePause" role="status">
      <CircleErrorIcon size="custom" width={20} height={20} color="var(--icon-feedback-warning)" />
      <Text variant="body-sm/normal">
        {permanent ? t("9GPbsV") : <>{t("2LLbj9")} {t("9OFjSe", { dateString: formatDate(pausedUntil, "LL"), timeString: formatDate(pausedUntil, "LT") })}</>}
      </Text>
    </div>}
    {error && <Text color="text-feedback-critical" role="alert" variant="body-sm/normal">{hidden ? t("4sILBU") : error}</Text>}
    {invites && <div className="guildSettingsList" data-invites-paused={paused}>
      {invites.map((invite) => <InviteRow key={invite.code} invite={invite} hidden={hidden} disabled={revoking} revoke={() => setConfirm(invite)} />)}
      {!invites.length && <EmptyState title={t("nU/Yt4")} />}
    </div>}
    {creating && <InviteModal guild={guild} onClose={() => setCreating(false)}
      onCreated={(invite) => setInvites((rows) => [invite, ...(rows?.filter((row) => row.code !== invite.code) ?? [])])} />}
    {confirm && <ConfirmModal title={t("iP40Az")} variant="danger" confirmText={t("v6Yazx")} cancelText={t("4gTnU0")}
      onClose={() => setConfirm(undefined)} onConfirm={() => revoke(confirm)}>
      Revoke {hidden ? "this invite" : inviteLink(confirm.code)} for {channelLabel(confirm)}? People won’t be able to join with this link.
    </ConfirmModal>}
  </>;
}
