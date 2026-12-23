import { useState } from "react";
import { Button, Checkbox, ConfirmModal, Text } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { feedbackMessage, savedSpamChoice, type SpamChoice } from "@/stores/actions/spamRequest";
import { useMessageStore } from "@/stores/message";
import { useRequestPreview } from "@/stores/requestPreviews";
import { useUserStore } from "@/stores/user";
import { useUserSetting } from "@/stores/userSettings";
import { ReportMessage } from "@/views/chat/message/ReportMessage";
import { openModal } from "@/views/menus/shared";

export function ReportSpam({ channel, disabled }: { channel: Channel; disabled: boolean }) {
  const preview = useRequestPreview(channel);
  const authSession = useUserStore((s) => s.authSession);
  const currentUserId = useUserStore((s) => s.currentUserId);
  if (!authSession || !preview || preview === "failed" || preview.author.id === currentUserId) return null;
  return <Button size="small" variant="danger" disabled={disabled} onClick={() => {
    openModal((close) => <ReportMessage message={preview} owner={authSession} onClose={close} firstDM />);
  }}>{t("HHZmDn")}</Button>;
}

interface Props {
  channel: Channel;
  disabled: boolean;
  onAccept(choice: SpamChoice): void;
}

export function NotSpam({ channel, disabled, onAccept }: Props) {
  const saved = useUserSetting(savedSpamChoice);
  const candidate = useMessageStore(() => feedbackMessage(channel.id));
  const login = useUserStore((s) => s.authSession);
  const [dialog, setDialog] = useState<{ login: object; channel: Channel; candidate: typeof candidate }>();
  const [forward, setForward] = useState(false);
  const [remember, setRemember] = useState(false);
  const open = () => {
    if (!login) return;
    if (saved != null) return onAccept({ saved, forward: saved ? candidate : undefined, remember: false });
    setForward(false);
    setRemember(false);
    setDialog({ login, channel, candidate });
  };
  return <div className="request-spam">
    <Text variant="body-sm/normal">{t("XVOKgj")}</Text>
    <Button size="small" variant="secondary" disabled={disabled || !login} onClick={open}>{t("koqL3Z")}</Button>
    {dialog && dialog.login === login && dialog.channel === channel && dialog.candidate === candidate && saved == null &&
      <ConfirmModal title={t("6rP+Bd")} cancelText={t("ETE/oC")} onClose={() => setDialog(undefined)}
        onConfirm={() => onAccept({ remember, forward: forward ? candidate : undefined })}>
        {t("1LuCnS")}
        <Checkbox checked={forward} disabled={!candidate} onChange={setForward}>{t("zLb+ux")}</Checkbox>
        <Checkbox checked={remember} labelType="secondary" onChange={setRemember}>{t("KX8WJm")}</Checkbox>
      </ConfirmModal>}
  </div>;
}
