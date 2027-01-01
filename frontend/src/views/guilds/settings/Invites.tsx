import { useEffect, useMemo, useState } from "react";
import { Button, ConfirmModal, Heading, Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t } from "@/i18n";
import { canWriteIncident, useIncident } from "@/stores/actions/guildIncidents";
import { fetchGuildInvites, inviteLink, revokeInvite, type GuildInvite } from "@/stores/actions/invites";
import { isVoiceChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { getGuild } from "@/stores/guild";
import { useGuildChannels } from "@/stores";
import { can } from "@/stores/permission";
import { Permissions } from "@/utils/permissions";
import { InviteModal } from "@/views/menus/InviteModal";
import { hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { ChannelInviteRows } from "../ChannelInviteRows";
import { openSecurityActions } from "../SecurityActions";

function channelLabel({ channel }: GuildInvite) {
  if (!channel) return t("XpUuoU");
  return `${isVoiceChannel(channel) ? "" : "#"}${channel.name ?? channel.id}`;
}

export function Invites({ guild }: { guild: Guild }) {
  const hidden = useStreamerMode(hideInstantInvites);
  const { invites: pausedUntil, permanent } = useIncident(guild);
  const manager = useAccess(() => canWriteIncident(guild.id));
  const canCreate = useAccess(() => can(Permissions.CREATE_INSTANT_INVITE, getGuild(guild.id)));
  const paused = permanent || pausedUntil > 0;
  const channels = useGuildChannels(guild.id);
  const linked = useMemo(() => channels.filter((channel) => channel.linked_lobby?.application_id), [channels]);
  const [invites, setInvites] = useState<GuildInvite[]>();
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [confirm, setConfirm] = useState<GuildInvite>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    setInvites(undefined);
    setError("");
    fetchGuildInvites(guild.id).then(
      (list) => { if (current) setInvites(list); },
      (reason: unknown) => { if (current) setError(reason instanceof Error ? reason.message : t("4sILBU")); },
    );
    return () => { current = false; };
  }, [guild.id, revision]);

  async function revoke(invite: GuildInvite) {
    setError("");
    setBusy(true);
    try {
      await revokeInvite(guild.id, invite.code);
      setInvites((rows) => rows?.filter((row) => row.code !== invite.code));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("iLdiqY"));
    } finally { setBusy(false); }
  }
  return <section className="guildInvites">
    <Heading variant="heading-lg/semibold">{t("9F90ic")}</Heading>
    <Text variant="body-md/medium" className="guildInvitesIntro">{t("gn3Poi")}</Text>
    <div className="guildInviteActions">
      <Heading level={3} variant="heading-sm/medium" color="text-muted">{t(invites?.length ? "DjWsya" : "AmwmLg")}</Heading>
      <div>
        <Button variant={paused ? "brand" : "critical-secondary"} disabled={!manager} aria-haspopup="dialog" onClick={() => openSecurityActions(guild.id)}>
          {t(paused ? "/dbw3H" : "Uwsjn6")}
        </Button>
        {canCreate && <Button disabled={busy} onClick={() => setCreating(true)}>{t("KmK3q4")}</Button>}
      </div>
    </div>
    {error && <div className="guildSettingsFilter">
      <Text className="guildSettingsName" color="text-feedback-critical" role="alert" variant="body-sm/normal">{hidden ? t("4sILBU") : error}</Text>
      <Button variant="secondary" size="small" disabled={busy} onClick={() => setRevision((count) => count + 1)}>{t("w3ND8L")}</Button>
    </div>}
    <ChannelInviteRows guildId={guild.id} linked={linked} showChannel invites={invites} loading={!invites && !error} paused={paused} busy={busy} onBusy={setBusy} revoke={setConfirm} />
    {creating && <InviteModal guild={guild} onClose={() => setCreating(false)}
      onCreated={(invite) => setInvites((rows) => [invite, ...(rows?.filter((row) => row.code !== invite.code) ?? [])])} />}
    {confirm && <ConfirmModal title={t("iP40Az")} variant="danger" confirmText={t("v6Yazx")} cancelText={t("4gTnU0")}
      onClose={() => setConfirm(undefined)} onConfirm={() => revoke(confirm)}>
      Revoke {hidden ? "this invite" : inviteLink(confirm.code)} for {channelLabel(confirm)}? People won’t be able to join with this link.
    </ConfirmModal>}
  </section>;
}
