import { useState } from "react";
import { Modal, Text } from "@/components/common";
import type { User } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { ChevronSmallRightIcon } from "@/icons";
import { useUserStore } from "@/stores";
import { ReportApp, ReportProfile } from "@/views/chat/message/ReportMessage";
import type { ReportedApp } from "@/views/chat/message/ReportAppDetails";
import { openModal } from "@/views/menus/shared";

type Subject = "profile" | "behavior";
const subjects: [Subject, MessageKey, MessageKey][] = [["profile", "eyEkG1", "ptItsj"], ["behavior", "atP0yX", "UGg603"]];
interface Props { user: User; app: ReportedApp; guildId?: string }

function ReportBot({ user, app, guildId, owner, onClose }: Props & { owner: object; onClose(): void }) {
  const [subject, setSubject] = useState<Subject>();
  const [sent, setSent] = useState(false);
  const form = { owner, onSubmitted: () => setSent(true), onClose: () => sent ? onClose() : setSubject(undefined) };
  return <>
    {!sent && <Modal title={t("Bd10bR")} size="small" onClose={onClose}>
      <div className="messageReportOptions">{subjects.map(([id, title, description]) =>
        <button key={id} type="button" onClick={() => setSubject(id)}>
          <span>
            <Text variant="body-md/semibold">{t(title)}</Text>
            <Text variant="body-sm/normal" color="text-subtle">{t(description)}</Text>
          </span>
          <ChevronSmallRightIcon size="md" />
        </button>)}</div>
    </Modal>}
    {subject === "profile" && <ReportProfile userId={user.id} guildId={guildId} {...form} />}
    {subject === "behavior" && <ReportApp app={app} source={{ entrypoint: "user_profile", guildId }} {...form} />}
  </>;
}

export function openReportUser(userId: string, guildId?: string) {
  const owner = useUserStore.getState().authSession;
  if (owner) openModal((close) => <ReportProfile userId={userId} guildId={guildId} owner={owner} onClose={close} />);
}

export function openReportBot(props: Props) {
  const owner = useUserStore.getState().authSession;
  if (owner) openModal((close) => <ReportBot {...props} owner={owner} onClose={close} />);
}
