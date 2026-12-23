import { useEffect, useState } from "react";
import { Button, Modal, Text } from "@/components/common";
import { t } from "@/i18n";
import { ClockXIcon } from "@/icons";
import { useCurrentUser } from "@/stores";
import { endPollEarly } from "@/stores/actions";
import { openModal } from "@/views/menus/shared";
import { useLivePoll, usePollClock } from "./pollState";

function useCanEndPoll(channelId: string, messageId?: string) {
  const me = useCurrentUser();
  const live = useLivePoll(channelId, messageId);
  const { closed } = usePollClock(live?.poll);
  return live != null && !closed && live.message.author.id === me?.id;
}

function EndPoll({ channelId, messageId, onClose }: { channelId: string; messageId: string; onClose(): void }) {
  const allowed = useCanEndPoll(channelId, messageId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => { if (!allowed) onClose(); }, [allowed, onClose]);
  if (!allowed) return null;
  const confirm = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await endPollEarly(channelId, messageId);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("eAn6z2"));
      setBusy(false);
    }
  };
  return <Modal title={t("+rfkTK")} subtitle={t("H2I1gL")} size="small" onClose={onClose} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={onClose}>{t("ETE/oC")}</Button>
    <Button submitting={busy} disabled={busy} onClick={() => void confirm()}>{t("BddRzS")}</Button>
  </>}>
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
  </Modal>;
}

export function useEndPollAction(channelId: string, messageId?: string) {
  const allowed = useCanEndPoll(channelId, messageId);
  if (!allowed || !messageId) return null;
  return {
    label: t("grdwwt"), icon: ClockXIcon,
    action: () => openModal((close) => <EndPoll channelId={channelId} messageId={messageId} onClose={close} />),
  };
}
