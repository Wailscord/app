import { useEffect, useState } from "react";
import { Avatar, Button, EmptyState, Modal, Spinner, Text, Tooltip } from "@/components/common";
import { ChannelType } from "@/discord/types";
import { t } from "@/i18n";
import { XSmallIcon } from "@/icons";
import { useChannel } from "@/stores";
import { fetchGroupInvites, inviteActive, inviteExpiration, revokeGroupInvite, type GuildInvite } from "@/stores/actions/invites";
import { useCurrentUser } from "@/stores/user";
import { formatDate, userAvatarURL, userTag } from "@/utils";
import { hideInstantInvites, hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { openModal } from "./shared";
import "@/views/guilds/channelInvites.css";

function useGroupInvites(channelId: string) {
  const [rows, setRows] = useState<GuildInvite[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const failed = (reason: unknown) => setError(reason instanceof Error ? reason.message : t("4sILBU"));
  useEffect(() => {
    let active = true;
    void fetchGroupInvites(channelId).then((invites) => {
      if (active) setRows(invites.filter((invite) => inviteActive(invite)).sort((a, b) =>
        (a.inviter?.username ?? "").localeCompare(b.inviter?.username ?? "")));
    }, (reason) => { if (active) failed(reason); });
    return () => { active = false; };
  }, [channelId]);
  async function revoke(invite: GuildInvite) {
    setBusy(true);
    setError("");
    try {
      await revokeGroupInvite(channelId, invite.code);
      setRows((current) => current?.filter((row) => row !== invite));
    } catch (reason) { failed(reason); }
    finally { setBusy(false); }
  }
  return { rows, error, busy, revoke };
}

function GroupInvites({ channelId, onClose }: { channelId: string; onClose(): void }) {
  const channel = useChannel(channelId), me = useCurrentUser();
  const owner = channel?.type === ChannelType.GROUP_DM && channel.owner_id === me?.id;
  const { rows, error, busy, revoke } = useGroupInvites(channelId);
  const hideCodes = useStreamerMode(hideInstantInvites), hideTags = useStreamerMode(hidePersonalInformation);
  useEffect(() => { if (!owner) onClose(); }, [owner, onClose]);
  if (!owner) return null;
  return <Modal title={t("9F90ic")} onClose={onClose}>
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    {!rows ? !error && <Spinner type="spinningCircle" aria-label={t("pfChQr")} /> : !rows.length ? <EmptyState title={t("03/rlQ")} /> :
      <table className="channelInviteTable groupInviteTable">
        <thead><tr><th>{t("EgHyKy")}</th><th>{t("LBlFEN")}</th><th>{t("1aM27d")}</th><th aria-label={t("v6Yazx")} /></tr></thead>
        <tbody>{rows.map((invite) => {
          const until = inviteExpiration(invite), { inviter } = invite;
          return <tr key={invite.code}>
            <td>{inviter && <div className="channelInviter"><Avatar size={24} src={userAvatarURL(inviter, false, 24)} aria-hidden />
              <Text lineClamp={1}>{hideTags ? inviter.username : userTag(inviter)}</Text></div>}</td>
            <td><Text selectable={!hideCodes}>{hideCodes ? "..." : invite.code}</Text></td>
            <td><Text>{until == null ? t("PqEzn8") : formatDate(until, "LLL")}</Text></td>
            <td><Tooltip text={t("v6Yazx")}><Button variant="icon-only" size="tiny" icon={XSmallIcon} aria-label={t("v6Yazx")}
              disabled={busy} onClick={() => void revoke(invite)} /></Tooltip></td>
          </tr>;
        })}</tbody>
      </table>}
  </Modal>;
}

export function openGroupInvites(channelId: string) {
  openModal((close) => <GroupInvites channelId={channelId} onClose={close} />);
}
