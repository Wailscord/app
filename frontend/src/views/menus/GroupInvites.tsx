import { Expiry } from "@/views/guilds/ChannelInviteRows";
import { useEffect, useState } from "react";
import { Avatar, Button, EmptyState, Modal, Spinner, Text } from "@/components/common";
import { ChannelType } from "@/discord/types";
import { t } from "@/i18n";
import { TrashIcon } from "@/icons";
import { useChannel } from "@/stores";
import { fetchGroupInvites, inviteActive, inviteExpiration, revokeGroupInvite, type GuildInvite } from "@/stores/actions/invites";
import { useCurrentUser } from "@/stores/user";
import { userAvatarURL, userTag } from "@/utils";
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
  return <Modal title={t("9F90ic")} subtitle={t("WDw38H")} onClose={onClose} footer={<Button onClick={onClose}>{t("i4jeWR")}</Button>}>
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    {!rows ? !error && <Spinner type="spinningCircle" aria-label={t("pfChQr")} /> : !rows.length ? <EmptyState title={t("03/rlQ")} /> :
      <table className="groupInviteTable">
        <thead><tr><th>{t("EgHyKy")}</th><th>{t("LBlFEN")}</th><th>{t("1aM27d")}</th></tr></thead>
        <tbody>{rows.map((invite) => {
          const until = inviteExpiration(invite), { inviter } = invite;
          return <tr key={invite.code}>
            <td>{inviter && <div className="channelInviter"><Avatar size={24} src={userAvatarURL(inviter, false, 24)} aria-hidden />
              <Text variant="body-md/medium" lineClamp={1}>{hideTags ? inviter.username : userTag(inviter)}</Text></div>}</td>
            <td><Text variant="body-sm/normal" className="groupInviteCode" selectable={!hideCodes}>{hideCodes ? "..." : invite.code}</Text></td>
            <td><div><Expiry until={until} days={false} />
              <Button variant="critical-secondary" size="small" icon={TrashIcon} aria-label={t("N86XcP")} disabled={busy} onClick={() => void revoke(invite)} /></div></td>
          </tr>;
        })}</tbody>
      </table>}
  </Modal>;
}

export function openGroupInvites(channelId: string) {
  openModal((close) => <GroupInvites channelId={channelId} onClose={close} />);
}
