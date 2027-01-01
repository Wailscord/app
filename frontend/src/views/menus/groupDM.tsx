import { useEffect, useState } from "react";
import { Button, Checkbox, Modal, Text } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t, tx } from "@/i18n";
import { getUser, useChannel } from "@/stores";
import { closePrivateChannel } from "@/stores/actions";
import { privateChannelName } from "@/utils";
import { openModal } from "./shared";

export function groupDMName(channel: Channel): string {
  if (channel.name) return channel.name;
  const recipients = channel.recipients?.map((user) => getUser(user.id) ?? user) ?? [];
  return privateChannelName(channel, recipients);
}

function LeaveGroupModal({ channel, initialSilent, onClose }: { channel: Channel; initialSilent: boolean; onClose: () => void }) {
  const [silent, setSilent] = useState(initialSilent);
  const managed = channel.application_id != null;
  const name = groupDMName(channel);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function leave() {
    setBusy(true);
    setError("");
    try {
      await closePrivateChannel(channel.id, silent);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("AKajgt"));
      setBusy(false);
    }
  }

  return <Modal title={t(managed ? "hVGjEW" : "hJ5Ap4", { name })} onClose={onClose} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={onClose} autoFocus>{t("4gTnU0")}</Button>
    <Button variant="danger" submitting={busy} onClick={() => void leave()}>{t("26C4oi")}</Button>
  </>}>
    <Text variant="body-md/normal" style={{ marginBottom: "var(--space-16)" }}>{tx(managed ? "IK1Qvs" : "SSIVOu", { name })}</Text>
    <Checkbox labelType="secondary" checked={silent} onChange={setSilent} disabled={busy}>{t("bq3JXs")}</Checkbox>
    {error && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{error}</Text>}
  </Modal>;
}

function GroupDMModal({ channelId, silent, onClose }: { channelId: string; silent: boolean; onClose: () => void }) {
  const channel = useChannel(channelId);
  const group = channel?.type === ChannelType.GROUP_DM;
  useEffect(() => {
    if (!group) onClose();
  }, [group, onClose]);
  return group ? <LeaveGroupModal channel={channel} initialSilent={silent} onClose={onClose} /> : null;
}

export function openLeaveGroup(channelId: string, silent = false): void {
  openModal((close) => <GroupDMModal channelId={channelId} silent={silent} onClose={close} />);
}
